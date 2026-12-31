import { describe, expect, it, vi } from 'vitest';

import {
  AiProviderError,
  AnthropicAdapter,
  GeminiAdapter,
  OpenAiAdapter,
  defaultAiAdapters,
} from '../src/ai/providers.js';

const KEY = 'sk-provider-secret-value';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function firstInit(mock: ReturnType<typeof vi.fn>): RequestInit {
  return mock.mock.calls[0]![1] as RequestInit;
}

describe('AI provider adapters', () => {
  it('maps the three provider names to concrete adapters', () => {
    const adapters = defaultAiAdapters();
    expect(adapters.chatgpt.defaultModel).toBe('gpt-4o-mini');
    expect(adapters.gemini.defaultModel).toBe('gemini-2.5-flash');
    expect(adapters.claude.defaultModel).toBe('claude-sonnet-4-5');
  });

  it('OpenAI: sends a bearer key and parses the first choice', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      jsonResponse({
        model: 'gpt-test',
        choices: [{ message: { role: 'assistant', content: 'hello from openai' } }],
        usage: { prompt_tokens: 12, completion_tokens: 4 },
      }),
    );
    const adapter = new OpenAiAdapter(fetchMock as unknown as typeof fetch);

    const result = await adapter.chat(KEY, {
      model: 'gpt-test',
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hi' },
      ],
      maxOutputTokens: 128,
    });

    expect(result).toEqual({
      content: 'hello from openai',
      model: 'gpt-test',
      usage: { inputTokens: 12, outputTokens: 4 },
    });
    const [url, init] = [fetchMock.mock.calls[0]![0], firstInit(fetchMock)];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body['model']).toBe('gpt-test');
    expect(body['max_tokens']).toBe(128);
    expect(body['messages']).toHaveLength(2);
  });

  it('refuses retired gateway keys before any network request', async () => {
    const fetchMock = vi.fn();
    await expect(new OpenAiAdapter(fetchMock).chat('sk-milepost-test', {
      messages: [{ role: 'user', content: 'Hello' }], model: 'gpt-test', maxOutputTokens: 128,
    })).rejects.toThrow('retired');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Anthropic: lifts system messages out and concatenates text blocks', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      jsonResponse({
        model: 'claude-test',
        content: [
          { type: 'text', text: 'hello ' },
          { type: 'text', text: 'from anthropic' },
        ],
        usage: { input_tokens: 7, output_tokens: 3 },
      }),
    );
    const adapter = new AnthropicAdapter(fetchMock as unknown as typeof fetch);

    const result = await adapter.chat(KEY, {
      model: 'claude-test',
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hi' },
      ],
      maxOutputTokens: 96,
    });

    expect(result.content).toBe('hello from anthropic');
    expect(result.usage).toEqual({ inputTokens: 7, outputTokens: 3 });
    const init = firstInit(fetchMock);
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe(KEY);
    expect(headers['anthropic-version']).toBe('2023-06-01');
    // The key must not become part of the body or URL.
    expect(String(init.body)).not.toContain(KEY);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body['system']).toBe('be brief');
    expect(body['messages']).toEqual([{ role: 'user', content: 'hi' }]);
  });

  it('Gemini: sends the key in a header and maps assistant to model role', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      jsonResponse({
        candidates: [{ content: { parts: [{ text: 'hello from gemini' }] } }],
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
      }),
    );
    const adapter = new GeminiAdapter(fetchMock as unknown as typeof fetch);

    const result = await adapter.chat(KEY, {
      model: 'gemini-test',
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello' },
        { role: 'user', content: 'again' },
      ],
      maxOutputTokens: 64,
    });

    expect(result.content).toBe('hello from gemini');
    expect(result.usage).toEqual({ inputTokens: 5, outputTokens: 2 });
    const [url, init] = [fetchMock.mock.calls[0]![0], firstInit(fetchMock)];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent',
    );
    expect(String(url)).not.toContain(KEY);
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body['systemInstruction']).toEqual({ parts: [{ text: 'be brief' }] });
    expect(body['contents']).toEqual([
      { role: 'user', parts: [{ text: 'hi' }] },
      { role: 'model', parts: [{ text: 'hello' }] },
      { role: 'user', parts: [{ text: 'again' }] },
    ]);
  });

  it('maps an upstream rejection to a key-free provider error', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({ error: { message: 'invalid key' } }, 401));
    const adapter = new OpenAiAdapter(fetchMock as unknown as typeof fetch);

    await expect(
      adapter.chat(KEY, {
        model: 'gpt-test',
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 16,
      }),
    ).rejects.toMatchObject({ provider: 'chatgpt', upstreamStatus: 401 });
    const error = await adapter
      .chat(KEY, {
        model: 'gpt-test',
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 16,
      })
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AiProviderError);
    expect((error as Error).message).not.toContain(KEY);
  });

  it('rejects a provider response with no usable text', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({ choices: [] }));
    const adapter = new OpenAiAdapter(fetchMock as unknown as typeof fetch);

    await expect(
      adapter.chat(KEY, {
        model: 'gpt-test',
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 16,
      }),
    ).rejects.toBeInstanceOf(AiProviderError);
  });
});
