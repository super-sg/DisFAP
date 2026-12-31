import { describe, expect, it } from 'vitest';

import { ApiClient, isConnectable, isTerminal } from '../src/api/client.js';

function fakeFetch(): { calls: Array<[string, RequestInit]>; impl: typeof fetch } {
  const calls: Array<[string, RequestInit]> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push([String(input), init ?? {}]);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify([]),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { calls, impl };
}

function headerValue(init: RequestInit, name: string): string | undefined {
  const headers = (init.headers ?? {}) as Record<string, string>;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

describe('session lifecycle predicates', () => {
  it('treats a disconnected session inside its grace window as connectable', () => {
    expect(isConnectable('disconnected')).toBe(true);
    expect(isConnectable('ready')).toBe(true);
    expect(isConnectable('connected')).toBe(true);
    expect(isConnectable('idle')).toBe(true);
    expect(isConnectable('ended')).toBe(false);
    expect(isConnectable('failed')).toBe(false);
    expect(isConnectable('terminating')).toBe(false);
  });

  it('recognises terminal server states (no reconnect UI)', () => {
    for (const s of ['ended', 'failed', 'terminating'] as const) expect(isTerminal(s)).toBe(true);
    for (const s of ['ready', 'connected', 'idle', 'disconnected'] as const) expect(isTerminal(s)).toBe(false);
  });
});

describe('ApiClient — base URL composition', () => {
  it('does not duplicate the /api prefix for same-origin deployments', async () => {
    const { calls, impl } = fakeFetch();
    await new ApiClient({ baseUrl: '/api', fetch: impl }).listLicenses();
    expect(calls[0]![0]).toBe('/api/marketplace/licenses');
  });

  it('strips /api from an absolute base URL before appending method paths', async () => {
    const { calls, impl } = fakeFetch();
    await new ApiClient({ baseUrl: 'https://app.example/api', fetch: impl }).listLicenses();
    expect(calls[0]![0]).toBe('https://app.example/api/marketplace/licenses');
  });

  it('keeps a bare origin and appends the method path', async () => {
    const { calls, impl } = fakeFetch();
    await new ApiClient({ baseUrl: 'https://api.example', fetch: impl }).listLicenses();
    expect(calls[0]![0]).toBe('https://api.example/api/marketplace/licenses');
  });
});

describe('ApiClient — bearer token', () => {
  it('sends Authorization: Bearer when a getAccessToken provider is supplied', async () => {
    const { calls, impl } = fakeFetch();
    const client = new ApiClient({ baseUrl: 'http://api.test', fetch: impl, getAccessToken: () => 'tok-123' });

    await client.listLicenses();

    expect(calls).toHaveLength(1);
    expect(headerValue(calls[0]![1], 'authorization')).toBe('Bearer tok-123');
  });

  it('awaits an async token provider', async () => {
    const { calls, impl } = fakeFetch();
    const client = new ApiClient({
      baseUrl: 'http://api.test',
      fetch: impl,
      getAccessToken: async () => 'tok-async',
    });

    await client.listLicenses();
    expect(headerValue(calls[0]![1], 'authorization')).toBe('Bearer tok-async');
  });

  it('omits Authorization when the provider yields null or is absent', async () => {
    const a = fakeFetch();
    await new ApiClient({ baseUrl: 'http://api.test', fetch: a.impl, getAccessToken: () => null }).listLicenses();
    expect(headerValue(a.calls[0]![1], 'authorization')).toBeUndefined();

    const b = fakeFetch();
    await new ApiClient({ baseUrl: 'http://api.test', fetch: b.impl }).listLicenses();
    expect(headerValue(b.calls[0]![1], 'authorization')).toBeUndefined();
  });

  it('never sends a role header', async () => {
    const { calls, impl } = fakeFetch();
    await new ApiClient({ baseUrl: 'http://api.test', fetch: impl, getAccessToken: () => 'tok' }).listLicenses();
    const headers = (calls[0]![1].headers ?? {}) as Record<string, string>;
    expect(Object.keys(headers).some((k) => k.toLowerCase() === 'x-dfap-role')).toBe(false);
  });
});
