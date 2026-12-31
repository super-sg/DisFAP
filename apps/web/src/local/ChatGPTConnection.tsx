import { useEffect, useState } from 'react';
import { Check, LockKeyhole } from 'lucide-react';
import { request } from './marketplace-api.js';
import styles from './LocalApp.module.css';

type Connection = {
  status: 'waiting' | 'checking' | 'approved' | 'ready' | 'failed' | 'disconnected';
  email?: string;
  url?: string;
  until?: number;
};

const path = '/api/local/chatgpt';

export function ChatGPTConnection({ onReady }: { onReady: (ready: boolean) => void }) {
  const [connection, setConnection] = useState<Connection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = connection?.status;
  const waiting = status === 'waiting' || status === 'checking';
  const ready = status === 'ready';
  const approved = status === 'approved';

  useEffect(() => {
    onReady(ready);
    return () => onReady(false);
  }, [ready, onReady]);

  useEffect(() => {
    if (busy) return;
    let stopped = false;
    const timer = window.setTimeout(
      async () => {
        try {
          const next = await request<Connection>(path);
          if (stopped) return;
          if (waiting && next.status === 'disconnected') setError('Sign-in expired. Please try again.');
          setConnection(next);
        } catch {
          if (!stopped) setError('Could not check the connection. Try signing in again.');
        }
      },
      !connection ? 0 : waiting ? 1200 : 30000,
    );
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [busy, connection, waiting]);

  async function act(command: 'start' | 'create' | 'disconnect') {
    const tab = command === 'start' ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    setBusy(true);
    setError('');
    try {
      if (command === 'start' && !tab) throw Error('Allow pop-ups for SDBX and try again.');
      const next = await request<Connection>(path, { command });
      if (tab && next.url) tab.location.replace(next.url);
      setConnection(next);
      if (command === 'create' && next.status !== 'ready') setError('Approval expired. Sign in again.');
    } catch (err) {
      tab?.close();
      setError(err instanceof Error ? err.message : 'Could not connect ChatGPT.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className={styles.connection} aria-label="ChatGPT connection">
        <strong>
          {ready ? <Check size={18} /> : <LockKeyhole size={16} />}
          {ready ? 'Session token active' : approved ? 'Confirm your account' : 'Only you can use this agent'}
        </strong>
        <p role="status">
          {waiting ? (
            'Approve access in the OpenAI tab, then return here to create your token.'
          ) : approved || ready ? (
            <>
              {connection?.email || 'ChatGPT account'} ·{' '}
              {ready
                ? 'Expires ' + new Date(connection!.until!).toLocaleString()
                : 'Create a token to use your plan on this device.'}
            </>
          ) : (
            'Sign in with an eligible ChatGPT plan. Your private chats use your plan allowance.'
          )}
        </p>
        {(error || status === 'failed') && (
          <p role="alert">
            {error || 'Sign-in failed. Check that your plan allows access and approve plan usage.'}
          </p>
        )}
        <div>
          {!waiting && !ready && (
            <button
              className={styles.cta}
              type="button"
              disabled={busy}
              onClick={() => act(approved ? 'create' : 'start')}
            >
              {approved ? 'Create token' : 'Continue with ChatGPT ↗'}
            </button>
          )}
          {(waiting || approved || ready) && (
            <button
              className={styles.secondary}
              type="button"
              disabled={busy}
              onClick={() => act('disconnect')}
            >
              {ready ? 'Disconnect' : 'Cancel'}
            </button>
          )}
          {ready && (
            <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">
              Manage usage ↗
            </a>
          )}
        </div>
      </section>
    </>
  );
}
