import { useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react';

type ChatMessage = { role: 'user' | 'assistant'; content: string };

/**
 * Read the session capability from the URL fragment. A fragment never reaches
 * the web server, so the token stays out of access logs; we remove it from the
 * address bar and history immediately after reading it.
 */
function tokenFromHash(): string | null {
  const raw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const params = new URLSearchParams(raw);
  return params.get('t') ?? params.get('token');
}

function apiBase(): string {
  const configured = String(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
  // Same-origin deployments set /api (or nothing). The page then calls
  // /api/ai/chat directly; a full origin is also accepted.
  if (configured === '' || configured === '/api') return '';
  return configured.endsWith('/api') ? configured.slice(0, -'/api'.length) : configured;
}

function errorMessage(status: number, error: unknown): string {
  if (status === 401) return 'This AI session has ended. Start a new session from DisFAP.';
  if (status === 403) return 'This AI listing is no longer active for your session.';
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  if (status === 503) return 'The owner has not configured this AI provider yet.';
  if (status === 502 || error === 'ai_provider_unavailable') {
    return 'The AI provider is unavailable right now. Try again.';
  }
  return 'The AI request failed. Try again.';
}

export function AiChatPage({
  sessionToken,
  onExit,
}: {
  /** Provided for in-app renter sessions; standalone guest page reads its URL fragment. */
  sessionToken?: string;
  onExit?: () => void | Promise<void>;
} = {}): JSX.Element {
  const [token] = useState<string | null>(() => sessionToken ?? tokenFromHash());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!token) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [token]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, busy]);

  if (!token) {
    return (
      <main className="ai-shell">
        <section className="ai-card">
          <h1>DisFAP AI</h1>
          <p className="ai-error" role="alert">
            No session token was found. Open this page from a rented DisFAP AI workspace.
          </p>
        </section>
      </main>
    );
  }

  const send = async (): Promise<void> => {
    const text = input.trim();
    if (text === '' || busy) return;
    const previous = messages;
    const next: ChatMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${apiBase()}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        // Bound the context sent to the provider; the server re-validates size.
        body: JSON.stringify({ messages: next.slice(-20) }),
      });
      const data = (await res.json().catch(() => null)) as
        | { content?: unknown; error?: unknown }
        | null;
      if (!res.ok) {
        setMessages(previous);
        setInput(text);
        setError(errorMessage(res.status, data?.error));
        return;
      }
      const content = typeof data?.content === 'string' ? data.content : '';
      setMessages([...next, { role: 'assistant', content }]);
    } catch {
      setMessages(previous);
      setInput(text);
      setError('Network error. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const exit = async (): Promise<void> => {
    if (!onExit || exiting) return;
    setExiting(true);
    setError(null);
    try {
      await onExit();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not end this session. Try again.');
      setExiting(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <main className="ai-shell">
      <section className="ai-card">
        <header className="ai-header">
          <div>
            <h1>DisFAP AI</h1>
            <p>Owner-funded access. Provider keys stay on the server.</p>
          </div>
          <span className="ai-badge">session scoped</span>
          {onExit && (
            <button type="button" onClick={() => void exit()} disabled={exiting} aria-label="End AI session">
              {exiting ? 'Ending…' : 'End session'}
            </button>
          )}
        </header>

        <div className="ai-log" ref={logRef} role="log" aria-live="polite">
          {messages.length === 0 && (
            <div className="ai-empty">
              <p>Ask anything to begin.</p>
              <p>The owner pays for this model; you need no provider account or API key.</p>
            </div>
          )}
          {messages.map((message, index) => (
            <article key={index} className={`ai-message ai-${message.role}`}>
              <span className="ai-role">{message.role === 'user' ? 'You' : 'AI'}</span>
              <p>{message.content}</p>
            </article>
          ))}
          {busy && (
            <article className="ai-message ai-assistant">
              <span className="ai-role">AI</span>
              <p className="ai-typing">Thinking…</p>
            </article>
          )}
        </div>

        {error && (
          <p className="ai-error" role="alert">
            {error}
          </p>
        )}

        <div className="ai-composer">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Write a message…"
            rows={3}
            maxLength={20_000}
            disabled={busy}
            aria-label="Message"
          />
          <button type="button" onClick={() => void send()} disabled={busy || input.trim() === ''}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
        <p className="ai-footnote">
          Enter sends · Shift+Enter adds a line · this session ends when the workspace ends.
        </p>
      </section>
    </main>
  );
}
