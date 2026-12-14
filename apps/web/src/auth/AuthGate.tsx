import type { JSX } from 'react';
import { BrandMark } from '../ui/BrandMark.js';
import styles from './AuthGate.module.css';

export interface AuthGateProps {
  /** A callback/login error to surface, if any. */
  error: string | null;
  /** True while a redirect is in flight (or the callback is being processed). */
  pending: boolean;
  onSignIn: (returnTo: '#/workspaces' | '#/list-software') => void;
}

/**
 * Full-page gate rendered when OIDC is configured but the user is not
 * authenticated. It never falls through to the app shell: an unauthenticated
 * user must not be shown a UI that implies access.
 */
export function AuthGate({ error, pending, onSignIn }: AuthGateProps): JSX.Element {
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-live="polite">
        <div className={styles.brandRow}>
          <BrandMark size={32} />
          <span className={styles.brandText}>
            Dis<span className={styles.brandAccent}>FAP</span>
          </span>
        </div>
        <h1 className={styles.title}>What would you like to do?</h1>
        <p className={styles.subtitle}>
          Sign in or create an account, then choose whether to rent an AI agent or publish one.
        </p>
        {error && (
          <div className={styles.error} role="alert">
            {error}
          </div>
        )}
        <div className={styles.paths}>
          <button className={styles.button} type="button" onClick={() => onSignIn('#/workspaces')} disabled={pending}>
            {pending ? 'Connecting…' : 'Browse AI agents'}
            <span>Rent an agent and start a chat</span>
          </button>
          <button className={`${styles.button} ${styles.secondary}`} type="button" onClick={() => onSignIn('#/list-software')} disabled={pending}>
            {pending ? 'Connecting…' : 'Create an AI agent'}
            <span>Connect a key and publish a listing</span>
          </button>
        </div>
      </section>
    </main>
  );
}
