import openai from '@lobehub/icons-static-svg/icons/openai.svg';
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg';
import grok from '@lobehub/icons-static-svg/icons/grok.svg';
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg';
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg';
import catalog from '../../../../scripts/ai-catalog.json' with { type: 'json' };
import { BadgeArt } from './Artwork.js';
import styles from './ProviderLogo.module.css';

const logos = { chatgpt: openai, personal: openai, gemini, grok, claude, deepseek };

export function ProviderLogo({ provider }: { provider: keyof typeof catalog }) {
  if (provider === 'custom' || !Object.hasOwn(logos, provider)) return <BadgeArt index={0} />;
  const name = catalog[provider].name;
  return (
    <img className={styles.logo} src={logos[provider]} alt={name} title={name}
      data-mono={provider === 'chatgpt' || provider === 'personal' || provider === 'grok'} />
  );
}
