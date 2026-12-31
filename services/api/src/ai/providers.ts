/**
 * AI provider adapters for the DisFAP-native AI page.
 *
 * The owner's API key is passed in per call and is NEVER persisted here, logged,
 * or returned. Each adapter speaks the provider's own HTTP API with a bounded
 * timeout and maps an upstream failure to a single `AiProviderError` (the route
 * turns that into a generic 502 so upstream detail never reaches a renter).
 *
 * No SDK: a small `fetch` surface keeps the dependency footprint at zero and
 * makes the request shape directly testable.
 */

import type { AiProvider } from '../marketplace/license-store.js';

export type AiChatRole = 'system' | 'user' | 'assistant';

export interface AiChatMessage {
  role: AiChatRole;
  content: string;
}

export interface AiChatRequest {
  model: string;
  messages: AiChatMessage[];
  maxOutputTokens: number;
}

export interface AiChatUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface AiChatResult {
  content: string;
  model: string;
  usage?: AiChatUsage;
}

export interface AiProviderAdapter {
  readonly id: AiProvider;
  readonly defaultModel: string;
  alternatives?(apiKey: string): Promise<string[]>;
  chat(apiKey: string, request: AiChatRequest): Promise<AiChatResult>;
}

/** Upstream provider failure. Never carries the key or the response body. */
export class AiProviderError extends Error {
  constructor(
    readonly provider: AiProvider,
    readonly upstreamStatus: number | null,
    message = 'AI provider request failed',
    readonly unavailableModel = false,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

const REQUEST_TIMEOUT_MS = 60_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function buildUsage(inputTokens: unknown, outputTokens: unknown): AiChatUsage | undefined {
  const usage: AiChatUsage = {};
  const input = asNumber(inputTokens);
  const output = asNumber(outputTokens);
  if (input !== undefined) usage.inputTokens = input;
  if (output !== undefined) usage.outputTokens = output;
  return usage.inputTokens === undefined && usage.outputTokens === undefined ? undefined : usage;
}

function splitSystem(messages: AiChatMessage[]): {
  system: string;
  conversation: Array<{ role: 'user' | 'assistant'; content: string }>;
} {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const conversation = messages
    .filter((m): m is AiChatMessage & { role: 'user' | 'assistant' } => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }));
  return { system, conversation };
}

async function postJson(
  fetchImpl: typeof fetch,
  provider: AiProvider,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ data: Record<string, unknown>; status: number }> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new AiProviderError(provider, null);
  }
  if (!res.ok) {
    if (![400, 403, 404].includes(res.status)) throw new AiProviderError(provider, res.status);
    const issue = asRecord(asRecord(await readJson(res))?.['error']);
    const message = asString(issue?.['message']) ?? '';
    const unavailable = issue?.['code'] === 'model_not_found' ||
      (/\bmodels?\b/i.test(message) && /not found|not available|not have access|not supported|does not exist|deprecated/i.test(message));
    throw new AiProviderError(provider, res.status, undefined, unavailable);
  }
  const data = asRecord(await readJson(res));
  if (!data) throw new AiProviderError(provider, res.status, 'AI provider returned an unexpected response');
  return { data, status: res.status };
}

/** OpenAI (listed as the `chatgpt` provider). */
export class OpenAiAdapter implements AiProviderAdapter {
  readonly id = 'chatgpt' as const;
  readonly defaultModel = 'gpt-4o-mini';

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  alternatives(key: string): Promise<string[]> {
    return alternatives(this.id, key, this.fetchImpl);
  }

  async chat(apiKey: string, request: AiChatRequest): Promise<AiChatResult> {
    if (apiKey.startsWith('sk-milepost-'))
      throw new AiProviderError(this.id, null, 'Replace the retired gateway key with an OpenAI API key.');
    const endpoint = 'https://api.openai.com/v1/chat/completions';
    const model = request.model;
    const messages = request.messages.map(({ role, content }) => ({ role, content }));
    const { data } = await postJson(
      this.fetchImpl,
      this.id,
      endpoint,
      { authorization: `Bearer ${apiKey}` },
      {
        model,
        messages,
        ...(/^gpt-[5-9]/.test(model)
          ? { max_completion_tokens: request.maxOutputTokens }
          : { max_tokens: request.maxOutputTokens }),
      },
    );
    const choices = data['choices'];
    const first = Array.isArray(choices) ? asRecord(choices[0]) : null;
    const message = first ? asRecord(first['message']) : null;
    const content = message ? asString(message['content']) : null;
    if (content === null) {
      throw new AiProviderError(this.id, null, 'AI provider returned an unexpected response');
    }
    const usageData = asRecord(data['usage']);
    const usage = buildUsage(usageData?.['prompt_tokens'], usageData?.['completion_tokens']);
    return {
      content,
      model: asString(data['model']) ?? request.model,
      ...(usage ? { usage } : {}),
    };
  }
}

/** Anthropic (listed as the `claude` provider). */
export class AnthropicAdapter implements AiProviderAdapter {
  readonly id = 'claude' as const;
  readonly defaultModel = 'claude-sonnet-4-5';

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  alternatives(key: string): Promise<string[]> {
    return alternatives(this.id, key, this.fetchImpl);
  }

  async chat(apiKey: string, request: AiChatRequest): Promise<AiChatResult> {
    const { system, conversation } = splitSystem(request.messages);
    const { data } = await postJson(
      this.fetchImpl,
      this.id,
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      {
        model: request.model,
        max_tokens: request.maxOutputTokens,
        ...(system ? { system } : {}),
        messages: conversation,
      },
    );
    const blocks = data['content'];
    const parts = Array.isArray(blocks)
      ? blocks
          .map((block) => asRecord(block))
          .filter((block): block is Record<string, unknown> => block !== null)
          .filter((block) => block['type'] === 'text')
          .map((block) => asString(block['text']))
          .filter((text): text is string => text !== null)
      : [];
    if (parts.length === 0) {
      throw new AiProviderError(this.id, null, 'AI provider returned an unexpected response');
    }
    const usageData = asRecord(data['usage']);
    const usage = buildUsage(usageData?.['input_tokens'], usageData?.['output_tokens']);
    return {
      content: parts.join(''),
      model: asString(data['model']) ?? request.model,
      ...(usage ? { usage } : {}),
    };
  }
}

/** Google Gemini (listed as the `gemini` provider). */
export class GeminiAdapter implements AiProviderAdapter {
  readonly id = 'gemini' as const;
  readonly defaultModel = 'gemini-2.5-flash';

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  alternatives(key: string): Promise<string[]> {
    return alternatives(this.id, key, this.fetchImpl);
  }

  async chat(apiKey: string, request: AiChatRequest): Promise<AiChatResult> {
    const { system, conversation } = splitSystem(request.messages);
    const { data } = await postJson(
      this.fetchImpl,
      this.id,
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
      { 'x-goog-api-key': apiKey },
      {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: conversation.map((message) => ({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }],
        })),
        generationConfig: { maxOutputTokens: request.maxOutputTokens },
      },
    );
    const candidates = data['candidates'];
    const first = Array.isArray(candidates) ? asRecord(candidates[0]) : null;
    const contentBlock = first ? asRecord(first['content']) : null;
    const parts = contentBlock?.['parts'];
    const text = Array.isArray(parts)
      ? parts
          .map((part) => asRecord(part))
          .filter((part): part is Record<string, unknown> => part !== null)
          .map((part) => asString(part['text']))
          .filter((value): value is string => value !== null)
          .join('')
      : '';
    if (text === '') {
      throw new AiProviderError(this.id, null, 'AI provider returned an unexpected response');
    }
    const usageData = asRecord(data['usageMetadata']);
    const usage = buildUsage(usageData?.['promptTokenCount'], usageData?.['candidatesTokenCount']);
    return {
      content: text,
      model: request.model,
      ...(usage ? { usage } : {}),
    };
  }
}

// Consult only the selected provider when it rejects the default model.
async function alternatives(provider: AiProvider, key: string, send: typeof fetch): Promise<string[]> {
  const google = provider === 'gemini';
  const anthropic = provider === 'claude';
  const url = google ? 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000'
    : anthropic ? 'https://api.anthropic.com/v1/models?limit=100' : 'https://api.openai.com/v1/models';
  const headers: Record<string, string> = google ? { 'x-goog-api-key': key }
    : anthropic ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : { authorization: 'Bearer ' + key };
  try {
    const response = await send(url, { headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return [];
    const rows = asRecord(await readJson(response))?.[google ? 'models' : 'data'];
    if (!Array.isArray(rows)) return [];
    const family = google ? /^gemini-/ : anthropic ? /^claude-/ : /^gpt-[4-9]/;
    const names = new Set<string>();
    for (const row of rows) {
      const item = asRecord(row);
      const methods = item?.['supportedGenerationMethods'];
      if (google && (!Array.isArray(methods) || !methods.includes('generateContent'))) continue;
      const id = asString(item?.[google ? 'name' : 'id'])?.replace(/^models\//, '');
      if (!id || !family.test(id) || !/^[\w.-]{1,128}$/.test(id) || id.includes(key)) continue;
      if (/audio|image|video|embed|realtime|transcribe|tts|search|codex|robotics|computer-use|instruct|live|^gpt-.*-pro/.test(id)) continue;
      names.add(id);
    }
    const light = (id: string) => Number(/mini|flash|haiku/.test(id));
    return [...names].sort((a, b) => light(b) - light(a));
  } catch {
    return [];
  }
}

/** The three adapters the native AI page supports. */
export function defaultAiAdapters(fetchImpl: typeof fetch = fetch): Record<AiProvider, AiProviderAdapter> {
  return {
    chatgpt: new OpenAiAdapter(fetchImpl),
    gemini: new GeminiAdapter(fetchImpl),
    claude: new AnthropicAdapter(fetchImpl),
  };
}
