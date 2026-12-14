import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AiChatPage } from '../src/ai/AiChatPage.js';

const TOKEN = 'test-session-token-1234567890abcdef';

function stubFetch(body: unknown, status = 200): Array<[string, RequestInit]> {
  const calls: Array<[string, RequestInit]> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push([String(input), init ?? {}]);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as unknown as Response;
  }) as typeof fetch;
  vi.stubGlobal('fetch', impl);
  return calls;
}

function headerValue(init: RequestInit, name: string): string | undefined {
  const headers = (init.headers ?? {}) as Record<string, string>;
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('AiChatPage', () => {
  it('reads the capability from the fragment, removes it, and sends it as a bearer token', async () => {
    window.location.hash = `#t=${TOKEN}`;
    const calls = stubFetch({ content: 'reply from the owner-funded model', model: 'gpt-test' });

    render(<AiChatPage />);

    expect(screen.getByRole('heading', { name: 'DisFAP AI' })).toBeTruthy();
    expect(window.location.hash).toBe('');

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'hello there' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(screen.getByText('reply from the owner-funded model')).toBeTruthy();
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe('/api/ai/chat');
    expect(headerValue(calls[0]![1], 'authorization')).toBe(`Bearer ${TOKEN}`);
    const payload = JSON.parse(String(calls[0]![1].body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(payload.messages).toEqual([{ role: 'user', content: 'hello there' }]);
  });

  it('explains an ended session and restores the message for a retry', async () => {
    window.location.hash = `#t=${TOKEN}`;
    stubFetch({ error: 'invalid or expired AI session token' }, 401);

    render(<AiChatPage />);
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'still there?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/session has ended/i);
    });
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('still there?');
  });

  it('fails closed when the page is opened without a capability', () => {
    window.location.hash = '';
    render(<AiChatPage />);
    expect(screen.getByRole('alert').textContent).toMatch(/no session token/i);
  });
});
