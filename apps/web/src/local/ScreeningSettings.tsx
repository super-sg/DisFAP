import { useState, type FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import styles from './LocalApp.module.css';

export type Controls = { linked: boolean; published: boolean; minutes: number; limit: number };

export function ScreeningSettings({
  name,
  controls,
  save,
}: {
  name: string;
  controls: Controls;
  save: (input: { minutes: number; published: boolean; code?: string }) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter);
    const published = data.get('action') !== 'pause';
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await save({
        minutes: Number(data.get('minutes')),
        published,
        ...(!controls.linked && { code: String(data.get('code')).trim() }),
      });
      setMessage(published ? 'Screening published.' : 'New rentals paused.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save screening.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className={styles.screeningSettings}>
      <summary>
        <LockKeyhole size={18} /> {controls.linked ? 'Manage' : 'Link'} {name}
        <span>{controls.linked ? (controls.published ? 'Live' : 'Paused') : 'Owner access'}</span>
      </summary>
      <form onSubmit={submit}>
        {!controls.linked && (
          <label>
            Owner invitation code
            <input name="code" type="password" autoComplete="off" required pattern="[a-f0-9]{64}" />
            Use the 64-character code from the marketplace operator. Never enter a streaming password.
          </label>
        )}
        <label>
          Minutes per rental (1–{controls.limit})
          <input
            name="minutes"
            type="number"
            required
            min={1}
            max={controls.limit}
            defaultValue={controls.minutes}
          />
        </label>
        <p>Changes apply to new rentals. Current viewers keep their original end time.</p>
        <div className={styles.agentBottom}>
          <button disabled={busy} type="submit">
            {controls.published ? 'Save duration' : 'Publish screening'}
          </button>
          {controls.published && (
            <button disabled={busy} type="submit" name="action" value="pause">
              Pause rentals
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
      </form>
    </details>
  );
}
