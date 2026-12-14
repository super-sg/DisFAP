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
  chat(apiKey: string, request: AiChatRequest): Promise<AiChatResult>;
}

/** Upstream provider failure. Never carries the key or the response body. */
export class AiProviderError extends Error {
  constructor(
    readonly provider: AiProvider,
    readonly upstreamStatus: number | null,
    message = 'AI provider request failed',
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
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new AiProviderError(provider, null);
  }
  if (!res.ok) throw new AiProviderError(provider, res.status);
  const data = asRecord(await readJson(res));
  if (!data) throw new AiProviderError(provider, res.status, 'AI provider returned an unexpected response');
  return { data, status: res.status };
}

/** OpenAI (listed as the `chatgpt` provider). */
export class OpenAiAdapter implements AiProviderAdapter {
  readonly id = 'chatgpt' as const;
  readonly defaultModel = 'gpt-4o-mini';

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async chat(apiKey: string, request: AiChatRequest): Promise<AiChatResult> {
    // Mile-Post issues OpenAI-compatible keys backed by a ChatGPT sign-in.
    // Keep its gateway selection server-side; never accept an arbitrary URL
    // from the owner UI (which could turn the API into an SSRF proxy).
    const milePost = apiKey.startsWith('sk-milepost-');
    const endpoint = milePost
      ? 'https://api.bettergpt.dev/v1/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';
    const { data } = await postJson(
      this.fetchImpl,
      this.id,
      endpoint,
      { authorization: `Bearer ${apiKey}` },
      {
        model: milePost && request.model === this.defaultModel ? 'gpt-5.5' : request.model,
        messages: request.messages.map(({ role, content }) => ({ role, content })),
        max_tokens: request.maxOutputTokens,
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

/** The three adapters the native AI page supports. */
export function defaultAiAdapters(fetchImpl: typeof fetch = fetch): Record<AiProvider, AiProviderAdapter> {
  return {
    chatgpt: new OpenAiAdapter(fetchImpl),
    gemini: new GeminiAdapter(fetchImpl),
    claude: new AnthropicAdapter(fetchImpl),
  };
}
