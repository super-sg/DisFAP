import { useEffect, useRef, useState } from 'react';
import { request } from './marketplace-api.js';
import styles from './LocalApp.module.css';

type Props = {
  provider: string;
  name: string;
  onReady: (ready: boolean) => void;
};

export function ProviderModel({ provider, name, onReady }: Props) {
  const field = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error' | 'ready'>('idle');
  const [model, setModel] = useState('');
  const [error, setError] = useState('');

  useEffect(
    () => () => {
      pending.current?.abort();
      onReady(false);
    },
    [onReady],
  );

  function check(delay: number) {
    pending.current?.abort();
    onReady(false);
    setError('');
    const apiKey = field.current?.value.trim() || '';
    if (apiKey.length < 8 || (provider === 'custom' && !apiKey.startsWith('sk-milepost-'))) {
      setStatus('idle');
      return;
    }
    setStatus('loading');
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const { models } = await request<{ models: string[] }>(
          '/api/local/models',
          { provider, apiKey },
          signal,
        );
        if (signal.aborted) return;
        if (provider === 'custom') setModel(models[0] ?? '');
        setStatus('ready');
        onReady(true);
      } catch (err) {
        if (signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Could not check models.');
        setStatus('error');
      }
    }, delay);
    signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
  }

  return (
    <div className={styles.providerModel}>
      <label>
        {provider === 'custom' ? name : name + ' API key'}
        <input
          ref={field}
          name="apiKey"
          type="password"
          autoComplete="off"
          required
          minLength={8}
          maxLength={4096}
          placeholder={provider === 'custom' ? 'sk-milepost-…' : 'Paste your key'}
          onChange={() => check(600)}
          aria-describedby="model-status"
        />
      </label>
      <div className={styles.modelStatus} id="model-status" role="status">
        {status === 'idle' && 'SDBX automatically chooses a chat model your key can access.'}
        {status === 'loading' && 'Checking access with ' + name + '…'}
        {status === 'ready' &&
          (model ? 'Selected model: ' + model : 'Key accepted. SDBX will choose the model automatically.')}
        {status === 'error' && (
          <>
            <span>{error}</span>{' '}
            <button type="button" onClick={() => check(0)}>
              Retry
            </button>
          </>
        )}
      </div>
    </div>
  );
}
