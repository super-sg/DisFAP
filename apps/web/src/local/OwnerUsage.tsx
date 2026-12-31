import { useEffect, useState } from 'react';
import type { ApiClient } from '../api/client.js';
import ui from './Workspace.module.css';

export interface Usage {
  id: string;
  name: string;
  state: string;
  requestedAt: string;
  readyAt: string | null;
  connectedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  billableSeconds: number | null;
  expiresAt: string;
  bootUntil: string;
}
function duration(ms: number) {
  const n = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(n / 60) + 'm ' + String(n % 60).padStart(2, '0') + 's';
}

export function OwnerUsage({ api }: { api: ApiClient }) {
  const [rows, setRows] = useState<Usage[]>([]);
  const [error, setError] = useState('');
  const [now, tick] = useState(Date.now);
  const [ending, end] = useState('');
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let stopped = false;
    async function load() {
      try {
        const result = await api.pilotUsage();
        if (!stopped) {
          setRows(result);
          setError('');
        }
      } catch {
        if (!stopped) setError('Could not refresh usage. Check the local AWS pilot server.');
      }
    }
    void load();
    const timer = setInterval(load, 5000);
    const clock = setInterval(() => tick(Date.now()), 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
      clearInterval(clock);
    };
  }, [api, revision]);
  const live = rows.filter((s) => !s.endedAt);
  return (
    <>
      <small>DISFAP / LOCAL ADMIN</small>
      <h2>Owner dashboard</h2>
      <div className={ui.metrics}>
        <div>
          <b>{live.length}</b>Active
        </div>
        <div>
          <b>{rows.length - live.length}</b>Recent sessions
        </div>
        <div>
          <b>{duration(rows.reduce((n, s) => n + (s.billableSeconds ?? 0) * 1000, 0))}</b>Metered use
        </div>
      </div>
      <p>
        All active workspaces and the last 50 completed sessions. AWS can charge for setup time even if the
        desktop never opens.
      </p>
      {error && <p role="alert">{error}</p>}
      {rows.map((s) => {
        const start = Date.parse(s.requestedAt);
        const finish = s.endedAt ? Date.parse(s.endedAt) : now;
        const boot = s.readyAt ? Date.parse(s.readyAt) : finish;
        const deadline = Date.parse(s.readyAt ? s.expiresAt : s.bootUntil);
        return (
          <article key={s.id} className={ui.usage}>
            <div>
              <strong>{s.name}</strong>
              <small>{s.endedAt && !s.readyAt ? 'Never ready' : s.state}</small>
            </div>
            <time>{new Date(start).toLocaleString()}</time>
            <p>
              Setup {duration(boot - start)} · Total {duration(finish - start)} ·{' '}
              {s.endedAt
                ? 'Metered ' + duration((s.billableSeconds ?? 0) * 1000)
                : s.connectedAt
                  ? 'Connected'
                  : 'Waiting'}
            </p>
            {s.endedAt ? (
              <small>Ended · {s.endReason ?? s.state}</small>
            ) : (
              <>
                <p>
                  {s.readyAt ? 'Session' : 'Startup'} remaining · {duration(deadline - now)}
                </p>
                <button
                  className={ui.primary}
                  disabled={!!ending}
                  onClick={async () => {
                    if (!confirm('End this workspace now? Unsaved files will be lost.')) return;
                    end(s.id);
                    try {
                      await api.stopPilotSession(s.id);
                      refresh((x) => x + 1);
                    } catch {
                      window.alert('Could not confirm shutdown. Check AWS before retrying.');
                    } finally {
                      end('');
                    }
                  }}
                >
                  {ending === s.id ? 'Ending…' : 'End session'}
                </button>
              </>
            )}
          </article>
        );
      })}
    </>
  );
}
