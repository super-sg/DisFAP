import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Cloud, FileText, Monitor, Plus, X } from 'lucide-react';
import { ApiClient, type MarketplaceLicense, type WorkspaceTemplate } from '../api/client.js';
import { DEMO_IDENTITIES } from '../auth/DemoIdentityGate.js';
import { useCatalog } from '../session/useCatalog.js';
import { useSessionLaunch } from '../session/useSessionLaunch.js';
import { OwnerListingForm } from '../session/OwnerListingForm.js';
import { SessionView } from '../session/SessionView.js';
import type { LaunchResult, Launching } from '../session/launch-types.js';
import { OwnerUsage } from './OwnerUsage.js';
import { LocalApp, type WorkspaceCatalog } from './LocalApp.js';
import styles from './LocalApp.module.css';
import ui from './Workspace.module.css';

const aws = import.meta.env.VITE_DISFAP_AWS === 'true';
const preview = import.meta.env.VITE_WRITER_PREVIEW === 'true';
type Choice = { name: string; license?: MarketplaceLicense; desktop?: WorkspaceTemplate };

function Panel({ children, close }: { children: ReactNode; close?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.showModal) {
      dialog.open = true;
      return;
    }
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Workspace"
      className={ui.panel}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
    >
      {close && (
        <button className={ui.close} aria-label="Close" onClick={close}>
          <X size={20} />
        </button>
      )}
      {children}
    </dialog>
  );
}

function resumeSession(): Launching | null {
  const id = /^#\/session\/([\w-]+)$/.exec(location.hash)?.[1];
  return id
    ? { sessionId: id, template: { id, name: 'Remote workspace', os: 'linux', recording: false } }
    : null;
}

// Mounted only by the loopback development adapter. Production uses OIDC.
export function UnifiedMarketplace() {
  const api = useMemo(() => new ApiClient({ devIdentity: DEMO_IDENTITIES.renter }), []);
  const owner = useMemo(() => new ApiClient({ devIdentity: DEMO_IDENTITIES.owner }), []);
  const { licenses, templates, loadError, refreshLicenses } = useCatalog(api);
  const [active, setActive] = useState<LaunchResult | null>(null);
  const [choice, choose] = useState<Choice | null>(null);
  const [dashboard, showDashboard] = useState(() => aws && location.hash === '#owner');
  const [publishing, publish] = useState(false);
  const [hours, duration] = useState(1);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [resume] = useState(resumeSession);
  const { launching, serverState, elapsed, startError, startRental, startWorkspace, cancelLaunch } =
    useSessionLaunch(api, setActive, resume);

  useEffect(() => {
    if (launching) {
      history.replaceState(null, '', '#/session/' + launching.sessionId);
      choose(null);
    } else if (!active && location.hash.startsWith('#/session/')) {
      history.replaceState(null, '', location.pathname + location.search);
      void refreshLicenses();
    }
  }, [launching, active, refreshLicenses]);

  useEffect(() => {
    const refresh = () => void refreshLicenses();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refreshLicenses]);

  const catalog: WorkspaceCatalog = (category, term) => {
    if (category === 'Streaming') return null;
    const items: Choice[] = [];
    for (const license of licenses ?? []) {
      const kind = license.listingKind && license.listingKind !== 'software' ? 'AI agents' : 'Software';
      if (category !== 'All' && category !== kind) continue;
      if (aws && license.os !== 'linux') continue;
      if (
        [license.softwareName, license.description, license.category, kind, license.ownerName]
          .join(' ')
          .toLowerCase()
          .includes(term)
      )
        items.push({ name: license.softwareName, license });
    }
    if (category === 'Compute' || category === 'All') {
      for (const desktop of templates ?? []) {
        if (aws && desktop.os !== 'linux') continue;
        if ((desktop.name + ' compute desktop').toLowerCase().includes(term))
          items.push({ name: desktop.name.split(' (')[0]!, desktop });
      }
    }
    if (!items.length && !loadError && (term || category !== 'Software')) return null;
    return (
      <section className={ui.section} aria-label="Remote workspaces">
        <div className={ui.heading}>
          <strong>
            <Cloud size={19} />
            {aws ? 'AWS · Mumbai' : 'Development workspaces'}
          </strong>
          <button onClick={() => publish(true)}>
            <Plus size={16} /> List software
          </button>
        </div>
        {preview && (
          <p role="status">Preview only. Remote desktop access needs approval for this computer’s IP.</p>
        )}
        {loadError && <p role="alert">{loadError}</p>}
        {licenses === null && <p role="status">Checking software availability…</p>}
        <div className={styles.listingGrid}>
          {items.map(({ name, license, desktop }) => {
            const unavailable = license && license.status !== 'available';
            return (
              <article key={license?.id ?? desktop?.id} className={styles.agentCard}>
                <div className={ui.top}>
                  <span>{license ? <FileText /> : <Monitor />}</span>
                  {license ? 'Software' : 'Compute'}
                  <small data-off={!!unavailable}>
                    {unavailable ? license.status : preview ? 'Preview' : 'Available'}
                  </small>
                </div>
                <h2>{name}</h2>
                <p>
                  {name === 'LibreOffice Writer'
                    ? 'Write and edit documents in a temporary Ubuntu desktop, right in your browser.'
                    : license?.description ||
                      'A private desktop for this session. Files are cleared when the workspace ends.'}
                </p>
                <div className={styles.agentBottom}>
                  <span>{license ? '$' + license.hourlyRateUsd.toFixed(2) + ' / hr' : 'On demand'}</span>
                  <button
                    disabled={preview || !!unavailable}
                    aria-label={'Open ' + name}
                    onClick={() => {
                      duration(1);
                      setFailure('');
                      choose({ name, ...(license ? { license } : {}), ...(desktop ? { desktop } : {}) });
                    }}
                  >
                    Open <ArrowUpRight size={16} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    );
  };

  if (active)
    return (
      <SessionView
        api={api}
        initial={active}
        onExit={() => {
          history.replaceState(null, '', location.pathname + '?software=1');
          location.reload();
        }}
      />
    );
  return (
    <>
      <LocalApp workspaces={catalog} {...(aws ? { admin: () => showDashboard(true) } : {})} />
      {dashboard && (
        <Panel
          close={() => {
            showDashboard(false);
            if (location.hash === '#owner') history.replaceState(null, '', location.pathname);
          }}
        >
          <OwnerUsage api={owner} />
        </Panel>
      )}
      {publishing && (
        <Panel close={() => publish(false)}>
          <small>LOCAL OWNER DEMO</small>
          <div className={ui.owner}>
            <OwnerListingForm
              api={owner}
              onPublished={async () => {
                await refreshLicenses();
                publish(false);
              }}
            />
          </div>
        </Panel>
      )}
      {choice && (
        <Panel {...(!busy ? { close: () => choose(null) } : {})}>
          <small>{aws ? 'AWS · MUMBAI' : 'DEVELOPMENT'} / RENTER DEMO</small>
          <h2>{choice.name}</h2>
          {choice.license && (
            <label>
              Rental duration
              <select value={hours} onChange={(e) => duration(Number(e.target.value))}>
                {[1, 2, 4, 8]
                  .filter((n) => n <= (aws ? 1 : (choice.license?.maxDurationHours ?? 8)))
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} hour{n > 1 ? 's' : ''} · ${(choice.license!.hourlyRateUsd * n).toFixed(2)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <p>
            {aws
              ? '60 minutes from request, including setup. Startup stops after 8 minutes if unavailable. Starting creates a billable AWS instance. Listed prices are for the demo. AWS charges the account owner separately.'
              : 'This workspace uses the development provider.'}
          </p>
          <p>
            Save your work before ending the session. Closing the tab alone may leave the desktop running.
          </p>
          {startError && <p role="alert">{startError}</p>}
          <button
            className={ui.primary}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                if (choice.license) await startRental(choice.license, hours);
                else if (choice.desktop) await startWorkspace(choice.desktop);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Requesting…' : aws ? 'Start AWS session' : 'Start session'}
          </button>
        </Panel>
      )}
      {launching && (
        <Panel>
          <small>
            {serverState.toUpperCase()} · {Math.floor(elapsed / 60)}m {elapsed % 60}s
          </small>
          <h2>Preparing {launching.template.name}</h2>
          <progress aria-label="Starting workspace" />
          {aws && <p><a href="/#owner" target="_blank" rel="noopener noreferrer">View live usage ↗</a></p>}
          <p>
            {' '}
            {aws
              ? 'Waiting for the remote desktop. Startup limit 8 minutes from the original request.'
              : 'The desktop will open when ready.'}
          </p>
          {failure && <p role="alert">{failure}</p>}
          <button
            className={ui.primary}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await cancelLaunch();
              } catch {
                setFailure('Could not confirm shutdown. Retry or check the instance in AWS.');
              } finally {
                setBusy(false);
              }
            }}
          >
            End session
          </button>
        </Panel>
      )}
      {!choice && !launching && startError && (
        <div className={ui.error} role="alert">
          {startError}
        </div>
      )}
    </>
  );
}
