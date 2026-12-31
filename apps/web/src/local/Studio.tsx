import { ProviderLogo } from './ProviderLogo.js';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, CodeXml, PenLine, BookOpen } from 'lucide-react';
import { BadgeArt } from './Artwork.js';
import styles from './LocalApp.module.css';
import './taste/moment.css';

const templates = [
  {
    name: 'Writing coach',
    icon: PenLine,
    description: 'Help me edit a draft. Keep my voice, flag unclear sentences and explain each change.',
  },
  {
    name: 'Code reviewer',
    icon: CodeXml,
    description: 'Review a code snippet for bugs. Show a minimal fix and suggest a test for each issue.',
  },
  {
    name: 'Study partner',
    icon: BookOpen,
    description: 'Ask me one question at a time about my notes. Explain what I missed before moving on.',
  },
];
export type Draft = { name: string; description: string };
function TaskRow() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!window.IntersectionObserver || !window.ResizeObserver) return;
    const el = root.current!;
    let disposed = false;
    let dispose: (() => void) | undefined;
    void Promise.all([import('./taste/moment.js'), import('./taste/lib.js')]).then(([mod, lib]) => {
      if (!disposed) dispose = mod.default(el, { speed: 30 }, { ...lib, reduced: lib.still }).destroy;
    });
    return () => {
      disposed = true;
      dispose?.();
    };
  }, []);
  return (
    <div ref={root} data-moment="marquee-row" className={styles.tasks}>
      <ul className="mo-mq__track">
        {[
          'Edit a draft',
          'Debug a function',
          'Plan a lesson',
          'Check an argument',
          'Write a test',
          'Review notes',
          'Polish an email',
          'Explain a concept',
        ].map((task) => (
          <li key={task}>{task}</li>
        ))}
      </ul>
    </div>
  );
}
export function Studio({ onContinue }: { onContinue: (draft: Draft) => void }) {
  const [index, select] = useState(0);
  const [drafts, update] = useState<Draft[]>(templates);
  const draft = drafts[index]!;
  function edit(change: Partial<Draft>) {
    update((values) => values.map((v, i) => (i === index ? { ...v, ...change } : v)));
  }
  return (
    <section id="studio" className={styles.studio} aria-labelledby="studioTitle">
      <div className="wrap">
        <div className={styles.studioGrid}>
          <div>
            <h2 id="studioTitle">Build an AI agent</h2>
            <p>Pick a starting point and edit the instructions. Draft your agent before you sign in.</p>
            <div className={styles.supported} role="group" aria-label="Supported providers">
              {(['chatgpt', 'gemini', 'claude', 'grok', 'deepseek'] as const).map((provider) => (
                <ProviderLogo key={provider} provider={provider} />
              ))}
            </div>
            <div role="group" aria-label="Agent templates" className={styles.templates}>
              {templates.map(({ name, icon: Icon }, i) => (
                <button key={name} aria-pressed={i === index} onClick={() => select(i)}>
                  <span className={styles.print} aria-hidden="true">
                    {Array.from({ length: 13 }, (_, line) => (
                      <i key={line} style={{ transform: 'rotate(' + line * (i === 1 ? 7 : 14) + 'deg)' }} />
                    ))}
                  </span>
                  <Icon size={22} />
                  {name}
                  {i === index ? <Check size={19} /> : <ArrowRight size={18} />}
                </button>
              ))}
            </div>
          </div>
          <form
            className={`app-frame ${styles.editor}`}
            onSubmit={(e) => {
              e.preventDefault();
              onContinue({ name: draft.name.trim(), description: draft.description.trim() });
            }}
          >
            <div className={styles.preview} key={index}>
              <BadgeArt index={[0, 2, 1][index] ?? 0} />
              Agent draft
            </div>
            <label>
              Agent name
              <input
                required
                maxLength={80}
                value={draft.name}
                onChange={(e) => edit({ name: e.target.value })}
              />
            </label>
            <label>
              Public instructions
              <textarea
                required
                rows={4}
                maxLength={2000}
                value={draft.description}
                onChange={(e) => edit({ description: e.target.value })}
              />
            </label>
            <button className={styles.cta} disabled={!draft.name.trim() || !draft.description.trim()}>
              Continue to owner studio <ArrowRight size={19} />
            </button>
            <p>You’ll need a provider key to publish. You pay for your agent’s replies.</p>
          </form>
        </div>
        <TaskRow />
      </div>
    </section>
  );
}
