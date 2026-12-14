import type { JSX } from 'react';
import { IconArrowRight } from '../ui/Icons.js';
import styles from './LandingPage.module.css';

export interface LandingPageProps {
  onNavigate: (page: 'workspaces' | 'list-software') => void;
}

export function LandingPage({ onNavigate }: LandingPageProps): JSX.Element {
  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <span className={styles.heroBadge}>AI agents, ready to use</span>
        <h1 className={styles.heroTitle}>Find an agent. Or bring yours.</h1>
        <p className={styles.heroSub}>
          Discover AI agents shared by their owners, chat with them in a private session,
          or publish an agent using a key from BetterGPT.
        </p>
        <div className={styles.actions}>
          <button className={styles.heroCta} onClick={() => onNavigate('workspaces')} type="button">
            Browse agents <IconArrowRight size={16} />
          </button>
          <button className={styles.secondaryCta} onClick={() => onNavigate('list-software')} type="button">
            Create an AI agent <IconArrowRight size={16} />
          </button>
        </div>
      </section>

      <section className={styles.featureGrid} aria-label="How it works">
        <article className={styles.featureCard}>
          <span className={styles.step}>01 · OWNERS</span>
          <h2 className={styles.featureTitle}>Connect your agent</h2>
          <p className={styles.featureDesc}>Create a BetterGPT key, add it to your listing, and choose what renters can ask.</p>
        </article>
        <article className={styles.featureCard}>
          <span className={styles.step}>02 · RENTERS</span>
          <h2 className={styles.featureTitle}>Chat in a session</h2>
          <p className={styles.featureDesc}>Open a listing and chat with its agent. The provider key stays on the server.</p>
        </article>
        <article className={styles.featureCard}>
          <span className={styles.step}>03 · ACCOUNTS</span>
          <h2 className={styles.featureTitle}>Sign in to take part</h2>
          <p className={styles.featureDesc}>Use one account to discover agents and publish your own.</p>
        </article>
      </section>
      <p className={styles.setupNotice} role="status">
        Marketplace and account services are not connected on this deployment yet.
      </p>
    </div>
  );
}
