import { useEffect, useState, type JSX } from 'react';

import type { AiProvider, ApiClient } from '../api/client.js';
import styles from './LaunchPage.module.css';

const PROVIDERS: ReadonlyArray<{ id: AiProvider; label: string }> = [
  { id: 'chatgpt', label: 'OpenAI' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'claude', label: 'Anthropic' },
];

function labelOf(provider: AiProvider): string {
  return PROVIDERS.find((entry) => entry.id === provider)?.label ?? provider;
}

/**
 * Owner-only key setup for the DisFAP-native AI page.
 *
 * The pasted key goes straight to the control plane, is sealed with the
 * credential-key provider, and is never rendered back. The panel only shows
 * which providers have a stored key.
 */
export function AiKeyPanel({
  api,
  initialProvider = 'chatgpt',
  lockProvider = false,
}: {
  api: ApiClient;
  initialProvider?: AiProvider;
  lockProvider?: boolean;
}): JSX.Element {
  const [configured, setConfigured] = useState<AiProvider[]>([]);
  const [provider, setProvider] = useState<AiProvider>(initialProvider);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .listAiKeys()
      .then((keys) => {
        if (!cancelled) setConfigured(keys.map((key) => key.provider));
      })
      .catch(() => {
        if (!cancelled) setConfigured([]);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const refresh = async (): Promise<void> => {
    const keys = await api.listAiKeys();
    setConfigured(keys.map((key) => key.provider));
  };

  const save = async (): Promise<void> => {
    const value = apiKey.trim();
    if (value === '') {
      setError('Paste the provider API key first.');
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await api.setAiKey(provider, value);
      setApiKey('');
      setSaved(`${labelOf(provider)} key saved.`);
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save the provider key');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (target: AiProvider): Promise<void> => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await api.deleteAiKey(target);
      setSaved(`${labelOf(target)} key removed.`);
      await refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to remove the provider key');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.fieldRow}>
      <span className={styles.fieldLabel}>Provider API keys (for DisFAP-hosted AI)</span>
      <span className={styles.fieldHelp}>
        Required only for a DisFAP-hosted AI listing. The key is sealed on the server, used only for
        your listings, and never shown to the renter. Configured:{' '}
        {configured.length === 0 ? 'none' : configured.map(labelOf).join(', ')}.
      </span>
      {provider === 'chatgpt' && (
        <div className={styles.fieldHelp} role="note">
          To use your ChatGPT plan, first create a key with{' '}
          <a href="https://bettergpt-keys.vercel.app/" target="_blank" rel="noopener noreferrer">
            Mile-Post
          </a>{' '}
          and paste the one-time key below. Mile-Post is an independent, unofficial service that
          stores a ChatGPT login token and proxies requests; review its{' '}
          <a href="https://bettergpt-keys.vercel.app/security" target="_blank" rel="noopener noreferrer">
            security details
          </a>{' '}
          and account risks before connecting it. Keys beginning with <code>sk-milepost-</code> are
          routed through Mile-Post; ordinary OpenAI API keys continue to use OpenAI directly.
        </div>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
        {!lockProvider && <select
          className={styles.fieldSelect}
          style={{ maxWidth: '190px' }}
          value={provider}
          onChange={(event) => setProvider(event.target.value as AiProvider)}
          aria-label="Key provider"
        >
          {PROVIDERS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>}
        <input
          className={styles.fieldInput}
          style={{ flex: '1 1 220px' }}
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder="Paste provider API key"
          aria-label="Provider API key"
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          style={{ padding: '0 0.9rem', borderRadius: 6, border: '1px solid #243044', background: '#0f172a', color: '#e2e8f0', cursor: 'pointer' }}
        >
          Save key
        </button>
      </div>
      {configured.length > 0 && (
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
          {configured.map((entry) => (
            <button
              key={entry}
              type="button"
              onClick={() => void remove(entry)}
              disabled={busy}
              style={{ padding: '0.25rem 0.6rem', borderRadius: 999, border: '1px solid #243044', background: 'transparent', color: '#94a3b8', cursor: 'pointer', fontSize: '0.75rem' }}
            >
              Remove {labelOf(entry)} key
            </button>
          ))}
        </div>
      )}
      {saved && (
        <div className={styles.success} role="status">
          {saved}
        </div>
      )}
      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
