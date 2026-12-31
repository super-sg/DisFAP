import { useState, type FormEvent } from 'react';
import { request } from './marketplace-api.js';
import styles from './LocalApp.module.css';

type Counts = { input: number; output: number; estimated: number };
type Limits = { daily: number | null; perUser: number | null };
export type TokenUsage = { daily: Counts; lifetime: Counts; limits: Limits };

export function TokenFields({
  limits,
  personal,
  onChange,
}: {
  limits?: Limits;
  personal: boolean;
  onChange?: (limited: boolean) => void;
}) {
  return (
    <fieldset
      className={styles.tokenFields}
      onChange={(event) => {
        const inputs = event.currentTarget.querySelectorAll('input');
        onChange?.(Array.from(inputs).some((input) => input.value !== ''));
      }}
    >
      <legend>Daily token limits</legend>
      <div className={personal ? undefined : styles.formSplit}>
        <label>
          {personal ? 'Tokens per day' : 'Shared across all users'}
          <input
            name="dailyTokens"
            type="number"
            min="0"
            max="1000000000"
            step="1"
            defaultValue={limits?.daily ?? ''}
            placeholder="Unlimited"
          />
        </label>
        {!personal && (
          <label>
            Per user
            <input
              name="userTokens"
              type="number"
              min="0"
              max="1000000000"
              step="1"
              defaultValue={limits?.perUser ?? ''}
              placeholder="Unlimited"
            />
          </label>
        )}
      </div>
      <small>
        Input and output count together. Limits reset at midnight UTC. Leave blank for unlimited or enter 0 to
        pause. With a limit, only text chat is available. Long prompts may need more tokens than remain.
      </small>
    </fieldset>
  );
}

export function TokenBudget({
  usage,
  id,
  userId,
  personal,
  reload,
}: {
  usage: TokenUsage;
  id: string;
  userId: string;
  personal: boolean;
  reload: () => Promise<void>;
}) {
  const [editing, edit] = useState(false);
  const [saving, save] = useState(false);
  const [error, fail] = useState('');
  const [saved, confirm] = useState(false);
  const { daily, limits, lifetime } = usage;
  const used = daily.input + daily.output;
  const remaining = limits.daily == null ? null : Math.max(0, limits.daily - used);
  const number = (n: number) => n.toLocaleString('en-US');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    save(true);
    fail('');
    try {
      await request('/api/local/account/token-limits', {
        id,
        userId,
        dailyTokens: values.get('dailyTokens'),
        userTokens: values.get('userTokens'),
      });
      await reload();
      edit(false);
      confirm(true);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save limits.');
    } finally {
      save(false);
    }
  }
  return (
    <section className={styles.budget} aria-label="Token usage">
      <div className={styles.budgetHeading}>
        <strong>
          {number(used)}
          {limits.daily != null && ' / ' + number(limits.daily)} tokens today
        </strong>
        {!editing && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              confirm(false);
              fail('');
              edit(true);
            }}
          >
            Edit limits
          </button>
        )}
      </div>
      {limits.daily != null && limits.daily > 0 && (
        <progress
          value={Math.min(used, limits.daily)}
          max={limits.daily}
          aria-label="Shared daily token usage"
        />
      )}
      <small>
        {number(daily.input)} input · {number(daily.output)} output ·{' '}
        {number(lifetime.input + lifetime.output)} total since tracking began
      </small>
      <small>
        {remaining === 0 || limits.perUser === 0
          ? 'Access paused'
          : remaining == null
            ? 'No daily agent limit'
            : number(remaining) + ' remaining'}
        {limits.perUser != null && ' · ' + number(limits.perUser) + ' per user'} · Resets at midnight UTC
      </small>
      {lifetime.estimated > 0 && (
        <small>
          Includes {number(daily.estimated)} estimated or reserved today and {number(lifetime.estimated)}{' '}
          overall.
        </small>
      )}
      {saved && <small role="status">Limits saved.</small>}
      {editing && (
        <form onSubmit={submit}>
          <TokenFields personal={personal} limits={limits} />
          {error && <p role="alert">{error}</p>}
          <div className={styles.budgetHeading}>
            <button className={styles.cta} disabled={saving}>
              {saving ? 'Saving…' : 'Save limits'}
            </button>
            <button type="button" className={styles.secondary} disabled={saving} onClick={() => edit(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
