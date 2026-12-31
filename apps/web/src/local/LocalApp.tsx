import { ProviderLogo } from './ProviderLogo.js';
import {
  Moon, Sun, ArrowDown, LayoutGrid, Rows3,
  ArrowRight,
  ArrowUpRight,
  ArrowLeft,
  Search,
  Menu,
  X,
  Plus,
  Check,
  LogOut,
  LockKeyhole,
  ChevronRight,
} from 'lucide-react';
import '@fontsource-variable/source-serif-4';
import { useTheme } from './useTheme.js';
import { Stack } from './Stack.js';
import { Mark, BadgeArt } from './Artwork.js';
import { useCallback, useEffect, useRef, useState, type FormEvent, type JSX, type ReactNode } from 'react';
import { AccountPage } from './AccountPage.js';
import { request, setAccountId, type User } from './marketplace-api.js';
import { TokenBudget, TokenFields, type TokenUsage } from './TokenBudget.js';
import { ProviderModel } from './ProviderModel.js';
import { ChatGPTConnection } from './ChatGPTConnection.js';
import { AgentChat, catalog } from './AgentChat.js';

import { ScreeningSettings, type Controls } from './ScreeningSettings.js';
import { Studio, type Draft } from './Studio.js';
import './taste/motion.css';
import styles from './LocalApp.module.css';
const hosted = import.meta.env.VITE_MARKETPLACE_HOSTED === 'true';
const categories = ['AI agents', 'Compute', 'Software', 'Streaming'] as const;
type Category = (typeof categories)[number];
type Offer = {
  id: string;
  name: string;
  category: Category;
  provider: string;
  description: string;
  minutes: number;
  available: boolean;
  expiresAt: number | null;
};
function listingLabel(item: Listing) {
  return item.displayName || (item.provider === 'custom' ? 'Custom API' : catalog[item.provider]?.name || 'AI agent');
}

type Listing = {
  usage?: TokenUsage;
  textOnly?: boolean;
  tokenBlocked?: boolean;
  replies?: number;
  provider: keyof typeof catalog;
  displayName?: string;
  images: boolean;
  video?: boolean;
  search?: boolean;
  id: string;
  name: string;
  description: string;
  price: number;
  model: string;
  owner: string;
};
function extraTools(provider: Listing['provider']) {
  const tools: { field: 'video' | 'search'; label: string }[] = [];
  if (!catalog[provider]) return tools;
  if ('video' in catalog[provider])
    tools.push({ field: 'video', label: 'Allow paid video generation (5 seconds, 720p)' });
  if ('search' in catalog[provider]) tools.push({ field: 'search', label: 'Allow paid web searches' });
  return tools;
}
type Destination = 'account' | 'browse' | 'owner' | 'chat';

const networks = [
  { id: 'netflix', name: 'Netflix' },
  { id: 'prime-video', name: 'Amazon Prime Video' },
];
type Inventory = { offers: Offer[]; management?: (Controls & { id: string; name: string })[] };
type Cinema = {
  owner?: Controls | null;
  requested: string[];
  screening: null | {
    minutes: number;
    available: boolean;
    session: null | { id: string; expiresAt: number };
  };
};
function Streaming({
  signedIn,
  signin,
  term,
  inventory,
  updateInventory,
}: {
  signedIn: boolean;
  signin: () => void;
  term: string;
  inventory: Inventory;
  updateInventory: (value: Inventory) => void;
}) {
  const [state, setState] = useState<Cinema>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [now, tick] = useState(Date.now);
  const session = state?.screening?.session;
  useEffect(() => {
    let stopped = false;
    const reload = () =>
      request<Cinema>('/api/streaming/status')
        .then((data) => {
          if (!stopped) setState(data);
        })
        .catch(() => {
          if (!stopped) setError('Could not check streaming availability.');
        });
    if (busy) return;
    void reload();
    const timer = setInterval(reload, 15000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [busy]);
  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session]);
  async function submit(action: string, body: object) {
    if (!signedIn) {
      signin();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await request<Cinema>('/api/streaming/' + action, body);
      setState(result);
      if (action === 'end') setPlaying(false);
      if (action === 'start') {
        tick(Date.now());
        setPlaying(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  }
  const active = !!session && session.expiresAt > now;
  const providers = inventory.offers.filter((o) => o.category === 'Streaming');
  const items = networks
    .filter((n) => !providers.some((o) => o.provider.toLowerCase() === n.name.toLowerCase()))
    .filter((n) => n.name.toLowerCase().includes(term) || 'streaming'.includes(term));
  return (
    <section className={styles.stream}>
      {signedIn && state?.owner && (
        <ScreeningSettings
          name="test screening"
          controls={state.owner}
          save={async (input) => setState(await request<Cinema>('/api/streaming/manage', input))}
        />
      )}
      {signedIn &&
        inventory.management?.map((entry) => (
          <ScreeningSettings
            key={entry.id}
            name={entry.name}
            controls={entry}
            save={async (input) =>
              updateInventory(await request<Inventory>('/api/partners/' + entry.id + '/manage', input))
            }
          />
        ))}
      {!!items.length && (
        <>
          <h2>
            {state?.screening
              ? 'Screenings and service requests'
              : providers.length
                ? 'Service requests'
                : 'No streaming sessions available from partners'}
          </h2>
          <p>
            Request one hour of access. SDBX records your interest privately. No booking or payment is made.
            Never share a password or MFA code.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.listingGrid}>
        {items.map(({ id, name }) => {
          const saved = state?.requested?.includes(id);
          return (
            <article key={id} className={styles.agentCard}>
              <div className={styles.agentTop}>
                <BadgeArt index={3} />
                <span>Streaming</span>
                <b>Unavailable</b>
              </div>
              <h2>{name}</h2>
              <p>
                Hourly rentals require a provider agreement. You can remove your request anytime.{' '}
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={
                    id === 'netflix'
                      ? 'https://help.netflix.com/en/node/123279'
                      : 'https://www.primevideo.com/help?nodeId=202095490&view-type=content-only'
                  }
                >
                  {id === 'netflix' ? 'Check extra member eligibility' : 'Read Prime Video usage terms'} ↗
                </a>
              </p>
              <div className={styles.agentBottom}>
                <span role="status">{saved ? 'Request saved' : '1 hour'}</span>
                <button
                  disabled={busy || (!state && signedIn)}
                  onClick={() => void submit('request', { service: id, requested: !saved })}
                >
                  {!signedIn ? 'Sign in to request' : saved ? 'Remove request' : 'Request access'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {state?.screening && (
        <article className={styles.agentCard}>
          <h2>SDBX test screening</h2>
          <p>One seat for {state.screening.minutes} min. Only the operator’s own video plays here.</p>
          {playing && active ? (
            <>
              <video
                key={session.id}
                controls
                autoPlay
                playsInline
                src={'/api/streaming/media/' + session.id}
              />
              <p role="timer">
                {Math.ceil((session.expiresAt - now) / 1000)} seconds left · Ends at{' '}
                {new Date(session.expiresAt).toLocaleTimeString()}
              </p>
              <button className={styles.cta} disabled={busy} onClick={() => void submit('end', {})}>
                End screening
              </button>
            </>
          ) : (
            <>
              {playing && !active && <p role="status">Session ended.</p>}
              <button
                className={styles.cta}
                disabled={busy || !state.screening.available}
                onClick={() => void submit('start', {})}
              >
                {!state.screening.available
                  ? 'Seat in use'
                  : !signedIn
                    ? 'Sign in to watch'
                    : active
                      ? 'Resume screening'
                      : 'Start free screening'}
              </button>
            </>
          )}
        </article>
      )}
    </section>
  );
}

export type WorkspaceCatalog = (category: Category | 'All', term: string) => ReactNode;

export function LocalApp({
  workspaces,
  admin,
}: { workspaces?: WorkspaceCatalog; admin?: () => void } = {}): JSX.Element {
  const [draft, setDraft] = useState<Draft>();
  const searchField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!window.matchMedia) return;
    const html = document.documentElement;
    html.classList.add('m-enter');
    const timer = setTimeout(() => html.classList.add('m-enter-done'), 700);
    void import('./taste/motion.js').then((mod) => mod.refresh());
    return () => {
      clearTimeout(timer);
      html.classList.remove('m-enter', 'm-enter-done');
    };
  }, []);
  const [user, setUser] = useState<User | null>(null);
  const identity = user?.id;
  useEffect(() => {
    setAccountId(identity);
    if (!identity) return;
    let active = true;
    function check() {
      if (document.hidden) return;
      void request<{ user: User | null }>('/api/local/me')
        .then((result) => {
          if (active && result.user?.id !== identity) window.location.reload();
        })
        .catch(() => undefined);
    }
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('storage', check);
    const timer = window.setInterval(check, 60000);
    return () => {
      active = false;
      setAccountId(undefined);
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('storage', check);
    };
  }, [identity]);
  function notifyTabs() {
    try {
      localStorage.setItem('disfap-account-change', String(Date.now()));
    } catch {
      /* Storage can be disabled. */
    }
  }
  const [listings, setListings] = useState<Listing[]>([]);
  const softwareLink = workspaces && new URLSearchParams(location.search).has('software');
  const [category, setCategory] = useState<Category | 'All'>(softwareLink ? 'Software' : 'All');
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState(false);
  const [published, setPublished] = useState('');
  const info = useRef<HTMLDialogElement>(null);
  const [inventory, setInventory] = useState<Inventory>({ offers: [] });
  const { offers } = inventory;
  const [loadingOffers, setLoadingOffers] = useState(false);
  const [mine, setMine] = useState<Listing[]>([]);
  const [page, setPage] = useState<'home' | Destination>(softwareLink ? 'browse' : 'home');
  const [authMode, setAuthMode] = useState<'signup' | 'signin' | 'recover' | null>(null);
  const [recovered, setRecovered] = useState(false);
  const [afterAuth, setAfterAuth] = useState<Destination>('browse');
  const [active, setActive] = useState<Listing | null>(null);
  const [pendingListing, setPendingListing] = useState<Listing | null>(null);
  const [provider, setProvider] = useState<keyof typeof catalog>(hosted ? 'chatgpt' : 'personal');
  const personal = provider === 'personal';
  const [capped, setCapped] = useState(false);
  useEffect(() => setCapped(false), [page, !!draft, personal]);
  const [keyReady, setKeyReady] = useState(false);
  const [keyVersion, setKeyVersion] = useState(0);
  const [ready, setReady] = useState(false);
  const selected = catalog[provider];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setListings((await request<{ listings: Listing[] }>('/api/local/listings')).listings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load agents');
    }
  }, []);
  useEffect(() => {
    void refresh();
    void request<{ user: User | null }>('/api/local/me')
      .then((result) => setUser(result.user))
      .catch(() => undefined);
  }, [refresh]);
  useEffect(() => {
    if (page !== 'browse' || category === 'AI agents' || authMode) {
      setLoadingOffers(false);
      return;
    }
    let stopped = false;
    const reload = async () => {
      try {
        const result = await request<Inventory>('/api/partners');
        if (!stopped) setInventory(result);
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : 'Could not load offers');
      } finally {
        if (!stopped) setLoadingOffers(false);
      }
    };
    setLoadingOffers(true);
    void reload();
    window.addEventListener('pageshow', reload);
    const timer = setInterval(reload, 30000);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('pageshow', reload);
    };
  }, [page, category, user, authMode]);
  const launch = async (offer: Offer) => {
    if (!user) {
      setAfterAuth('browse');
      setAuthMode('signin');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await request<{ url: string }>('/api/partners/' + offer.id + '/launch', {});
      window.location.assign(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open provider');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    setMenu(false);
    if (location.hash === '#studio' && (authMode || page !== 'home'))
      history.replaceState(null, '', location.pathname + location.search);
    document.title =
      (authMode
        ? authMode === 'signup'
          ? 'Create account'
          : authMode === 'recover'
            ? 'Reset password'
            : 'Sign in'
        : {
            account: 'My account',
            home: 'Digital marketplace',
            browse: 'Marketplace',
            owner: 'Owner studio',
            chat: 'Agent chat',
          }[page]) + ' · SDBX';
    if (location.hash === '#studio' && page === 'home' && !authMode)
      document.getElementById('studio')?.scrollIntoView();
    else document.documentElement.scrollTop = 0;
  }, [page, authMode]);
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (info.current?.open || e.defaultPrevented) return;
      if (e.key === 'Escape' && menu) {
        setMenu(false);
        document.querySelector<HTMLButtonElement>('[aria-label="Toggle menu"]')?.focus();
      }
      if (
        e.key === '/' &&
        !menu &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        searchField.current &&
        !(e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]'))
      ) {
        e.preventDefault();
        searchField.current.focus();
      }
    }
    document.addEventListener('keydown', keyboard);
    return () => document.removeEventListener('keydown', keyboard);
  }, [menu]);
  useEffect(() => {
    if (!menu || !window.matchMedia) return;
    const media = window.matchMedia('(max-width:820px)');
    function close() {
      setMenu(false);
    }
    media.addEventListener('change', close);
    return () => media.removeEventListener('change', close);
  }, [menu]);
  const term = query.trim().toLowerCase();
  const matches = (...values: string[]) => values.join(' ').toLowerCase().includes(term);
  const filtered = offers.filter(
    (o) =>
      (category === 'All' || category === o.category) &&
      matches(o.name, o.provider, o.description, o.category),
  );
  const workspaceResults = workspaces?.(category, term);
  const streaming =
    category === 'Streaming' ||
    (category === 'All' &&
      !!term &&
      networks.some((n) => n.name.toLowerCase().includes(term) || 'streaming'.includes(term)));
  const agents =
    category === 'All' || category === 'AI agents'
      ? listings.filter((a) =>
          matches(a.name, a.displayName || '', a.owner, a.description, a.model, catalog[a.provider]?.name || '', 'AI agents'),
        )
      : [];
  const loadMine = useCallback(async () => {
    try {
      setMine((await request<{ listings: Listing[] }>('/api/local/mine')).listings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your listings');
    }
  }, []);
  useEffect(() => {
    if (authMode || (page !== 'owner' && page !== 'browse')) return;
    const update = page === 'owner' ? loadMine : refresh;
    const timer = window.setInterval(() => {
      if (!document.hidden) void update();
    }, 30000);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, [page, authMode, loadMine, refresh]);
  const home = () => {
    setMenu(false);
    setAuthMode(null);
    if (softwareLink) history.replaceState(null, '', location.pathname);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    setPage('home');
    document.documentElement.scrollTop = 0;
    setError('');
    setQuery('');
  };
  const browse = (label: Category | 'All' = 'All', value = '') => {
    setMenu(false);
    setError('');
    setAuthMode(null);
    setCategory(label);
    document.documentElement.scrollTop = 0;
    setQuery(value);
    setPage('browse');
    void refresh();
  };
  const how = () => {
    setMenu(false);
    info.current?.showModal();
  };
  const account = (mode: 'signin' | 'signup') => {
    setError('');
    setMenu(false);
    setAfterAuth(mode === 'signup' ? 'account' : 'browse');
    setAuthMode(mode);
  };
  const open = (destination: Destination, listing?: Listing) => {
    setPublished('');
    setMenu(false);
    setError('');
    if (!user) {
      setAfterAuth(destination);
      if (destination === 'chat') setPendingListing(listing || null);
      setAuthMode('signup');
      return;
    }
    if (destination === 'chat' && listing) {
      setActive(listing);
    }
    if (destination === 'owner') void loadMine();
    setPage(destination);
  };
  const authenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      if (authMode === 'recover') {
        await request('/api/local/recover', payload);
        setAuthMode('signin');
        setRecovered(true);
        return;
      }
      setRecovered(false);
      const result = await request<{ user: User }>('/api/local/' + authMode, payload);
      setAccountId(result.user.id);
      notifyTabs();
      setUser(result.user);
      setAuthMode(null);
      setPage(afterAuth);
      if (afterAuth === 'chat' && pendingListing) {
        setActive(pendingListing);
      }
      if (afterAuth === 'owner') await loadMine();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in');
    } finally {
      setBusy(false);
    }
  };
  const createListing = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    const form = event.currentTarget;
    try {
      const result = await request<{ listing: Listing }>('/api/local/listings', payload);
      if (personal) {
        setDraft(undefined);
        open('chat', result.listing);
        return;
      }
      setPublished(String(payload.name));
      setDraft(undefined);
      form.reset();
      setPreview({});
      setCapped(false);
      setKeyVersion((version) => version + 1);
      document.documentElement.scrollTop = 0;
      setPage('owner');
      await loadMine();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save agent');
    } finally {
      setBusy(false);
    }
  };
  const signOut = async () => {
    try {
      await request('/api/local/logout', {});
    } catch {
      setError('Could not sign out. Try again.');
      return;
    }
    clearAccount();
  };
  function clearAccount() {
    setAccountId(undefined);
    notifyTabs();
    home();
    setPublished('');
    setPendingListing(null);
    setRecovered(false);
    setDraft(undefined);
    setUser(null);
    setInventory({ offers: [] });
    setMine([]);
    setReady(false);
    setActive(null);
    void refresh();
  }
  const replyCount = mine.reduce((total, item) => total + (item.replies ?? 0), 0);
  const [preview, setPreview] = useState<{ name?: string; description?: string; displayName?: string }>({});
  useEffect(() => { setPreview({}); }, [page, draft]);
  useEffect(() => {
    if (personal) setPreview((current) => ({ ...current, displayName: '' }));
  }, [personal]);
  const [savedLabel, setSavedLabel] = useState('');
  const [activeLayer, setActiveLayer] = useState(0);
  const [compact, setCompact] = useState(() => localStorage.getItem('sdbx-layout') === 'list');
  const [expanded, setExpanded] = useState(false);
  const { dark, switchTheme } = useTheme();
  const navLinks = (
    <>
      <button onClick={() => browse()}>Marketplace</button>
      {workspaces && <button onClick={() => browse('Software')}>Software</button>}
      {admin ? (
        <button
          onClick={() => {
            setMenu(false);
            admin();
          }}
        >
          Owner dashboard
        </button>
      ) : (
        <button onClick={how}>How it works</button>
      )}
      <button onClick={() => open('owner')}>{user ? 'My agents' : 'For owners'}</button>
    </>
  );
  const footer = (
    <footer className={styles.footer}>
      <div>
        <Mark />
        <span>SDBX © {new Date().getFullYear()}</span>
      </div>
      <button onClick={how}>
        How it works <ChevronRight size={16} />
      </button>
    </footer>
  );
  const search = (
    <form
      role="search"
      className={styles.search}
      onSubmit={(e) => {
        e.preventDefault();
        browse('All', query);
      }}
    >
      <label className={styles.searchLabel} htmlFor="market-query">
        <Search size={20} aria-hidden="true" />
        Search
      </label>
      <input
        id="market-query"
        ref={searchField}
        aria-label="Search marketplace"
        type="search"
        placeholder={workspaces ? 'Search apps, agents and providers…' : 'Agent or provider…'}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!query && <kbd aria-hidden="true">/</kbd>}
      <button aria-label="Search">
        <ArrowRight size={23} />
      </button>
    </form>
  );
  if (!authMode && page === 'chat' && active && user) {
    return (
      <AgentChat
        key={active.id}
        agent={active}
        userId={user.id}
        userName={user.name}
        leave={() => {
          if (active.provider === 'personal') open('owner');
          else setPage('browse');
        }}
      />
    );
  }
  return (
    <div className={styles.app} data-dark={dark}>
      <a className={styles.skip} href="#main">
        Skip to content
      </a>
      <header className={`nav ${styles.header}`}>
        <div className={`wrap nav__bar ${styles.nav}`}>
          <button className={styles.brand} onClick={home} aria-label="SDBX home">
            <Mark />
            SDBX
          </button>
          <nav>{navLinks}</nav>
          <button className={styles.theme} onClick={switchTheme} aria-label={dark ? 'Light mode' : 'Dark mode'}>
            {dark ? <Sun size={20} /> : <Moon size={19} />}
          </button>
          <div className={styles.account} key={user?.id || 'guest'}>
            {user ? (
              <>
                <button
                  className={styles.user}
                  aria-label="My account"
                  title="My account"
                  onClick={() => open('account')}
                >
                  {user.name || user.email}
                </button>
                <button aria-label="Sign out" title="Sign out" onClick={() => void signOut()}>
                  <LogOut size={20} />
                </button>
              </>
            ) : (
              <>
                <button className={styles.login} onClick={() => account('signin')}>
                  Sign in
                </button>
                <button className={styles.smallCta} onClick={() => account('signup')}>
                  Get started <ArrowUpRight size={18} />
                </button>
              </>
            )}
            <button
              className={`nav__toggle ${styles.menu}`}
              aria-label="Toggle menu"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
        {menu && (
          <div className={styles.mobile}>
            {navLinks}
            {user ? (
              <button onClick={() => open('account')}>My account</button>
            ) : (
              <button onClick={() => account('signin')}>Sign in</button>
            )}
          </div>
        )}
      </header>
      <dialog ref={info} aria-labelledby="how" className={styles.dialog}>
        <button className={styles.close} aria-label="Close" onClick={() => info.current?.close()}>
          <X />
        </button>
        <h2 id="how">How it works</h2>
        {['Explore the marketplace', 'Sign in for access', 'Start a chat or session'].map((text, i) => (
          <section key={text}>
            <b>0{i + 1}</b>
            <div>
              <h3>{text}</h3>
              <p>
                {
                  [
                    'Search for a community AI agent or choose an available provider session.',
                    'Use your SDBX account. Owners pay for agent usage and keep their API keys private.',
                    'Chat here or open a provider’s site. Session time starts when the provider accepts your pass. SDBX collects no payments.',
                  ][i]
                }
              </p>
            </div>
          </section>
        ))}
        <button
          className={styles.cta}
          onClick={() => {
            info.current?.close();
            browse();
          }}
        >
          Browse listings <ArrowRight />
        </button>
      </dialog>
      {error && (
        <div className={styles.alert} role="alert">
          {error}
          <button onClick={() => setError('')} type="button" aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
      {authMode ? (
        <main id="main" tabIndex={-1} className={styles.authPage}>
          <form key={authMode} className={styles.authCard} onSubmit={authenticate}>
            <button
              type="button"
              className={styles.back}
              onClick={() => {
                setError('');
                setAuthMode(null);
              }}
            >
              ← Back
            </button>
            <Mark />
            <p className={styles.eyebrow}>{hosted ? 'MARKETPLACE ACCOUNT' : 'LOCAL ACCOUNT'}</p>
            <h1>
              {authMode === 'signup'
                ? 'Create your account'
                : authMode === 'recover'
                  ? 'Reset password'
                  : 'Welcome back'}
            </h1>
            <p className={styles.muted}>
              {authMode === 'recover'
                ? 'Enter the single-use code from My account → Security. Resetting signs out all devices.'
                : 'Publish agents, start chats and join available screenings with one account.'}
            </p>
            {recovered && authMode === 'signin' && (
              <p role="status">Password reset. Sign in with your new password.</p>
            )}
            {authMode === 'recover' && (
              <label>
                Recovery code
                <input name="code" required autoComplete="off" maxLength={100} />
              </label>
            )}
            {authMode === 'signup' && (
              <p className={styles.muted}>
                Your name appears on published agents. Set up a recovery code in My account after signing up.
              </p>
            )}
            {authMode === 'signup' && (
              <label>
                Your name
                <input name="name" autoComplete="name" required maxLength={80} />
              </label>
            )}
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              {authMode === 'recover' ? 'New password' : 'Password'}
              <input
                name="password"
                type="password"
                maxLength={200}
                autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                placeholder="At least 10 characters"
                minLength={10}
                required
              />
            </label>
            <button className={styles.cta} disabled={busy}>
              {busy
                ? 'Please wait…'
                : authMode === 'signup'
                  ? 'Create account'
                  : authMode === 'recover'
                    ? 'Reset password'
                    : 'Sign in'}{' '}
              <span aria-hidden="true">→</span>
            </button>
            {authMode === 'signin' && (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setAuthMode('recover');
                }}
              >
                Forgot password?
              </button>
            )}
            <p className={styles.switchAuth}>
              {authMode === 'signin' ? 'New here?' : 'Already have an account?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
                }}
              >
                {authMode === 'signin' ? 'Create account' : 'Sign in'}
              </button>
            </p>
          </form>
        </main>
      ) : page === 'home' ? (
        <main id="main" tabIndex={-1} className={styles.home}>
          <section className={styles.intro} aria-labelledby="hero-title">
            <h1 id="hero-title">AI agents and software,<br />ready when you are.</h1>
            <div>
              <p>Find an agent, open a workspace or share a tool you’ve built with the community.</p>
              <button onClick={() => browse()}>Browse listings <ArrowRight size={18} /></button>
            </div>
          </section>
          <div className={styles.journey}>
            <section className={styles.scene} aria-label="Explore the marketplace">
              <div className={styles.orbits} aria-hidden="true"><i /><i /><i /></div>
              <Stack active={activeLayer} dark={dark} expanded={expanded} />
              <span className={styles.dragHint} aria-hidden="true">↔ Drag to rotate</span>
              <button className={styles.unpack} aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Bring together' : 'Pull apart'} <span>{expanded ? '−' : '+'}</span>
              </button>
              <a className={styles.jump} href="#explore" aria-label="Explore categories"><ArrowDown /></a>
            </section>
            <section id="explore" className={styles.tour} aria-label="Browse by category">
              <div aria-live="polite" key={activeLayer}>
                <span>0{activeLayer + 1} / 04</span>
                <h2>{categories[activeLayer]}</h2>
                <p>{[
                  'Bring a draft, a question or a piece of code. Choose a community agent and start a conversation.',
                  'Find a remote machine for your next job. Compare available providers and session lengths.',
                  'Open a remote application in your browser and work from the device you already have.',
                  'Browse available screenings and check the session window before you join.',
                ][activeLayer]}</p>
                <button onClick={() => browse(categories[activeLayer])}>
                  Browse {activeLayer === 0 ? 'AI agents' : categories[activeLayer]?.toLowerCase()} <ArrowUpRight size={18} />
                </button>
              </div>
              <div className={styles.directory}>
                {categories.map((label, i) => (
                  <button key={label} data-current={activeLayer === i} onClick={() => browse(label)}
                    onPointerEnter={() => setActiveLayer(i)} onFocus={() => setActiveLayer(i)}>
                    {workspaces && label === 'Software' ? 'Explore software' : label} <ArrowUpRight size={17} />
                  </button>
                ))}
              </div>
              <div className={styles.pager}>
                <button aria-label="Previous category" onClick={() => setActiveLayer((activeLayer + 3) % 4)}><ArrowLeft /></button>
                <button aria-label="Next category" onClick={() => setActiveLayer((activeLayer + 1) % 4)}><ArrowRight /></button>
              </div>
            </section>
          </div>
          <div className={styles.find}>{search}</div>
          <Studio
            onContinue={(value) => {
              setDraft(value);
              open('owner');
            }}
          />
          <section className={styles.questions} aria-label="Common questions">
            <h2>Before you start</h2>
            <div>
              {[
                ['Who pays for agent replies?', 'The owner supplies the provider key and pays for model usage. Check the agent’s budget before starting a longer conversation.'],
                ['Can I keep a conversation?', 'Choose Save in chat to keep a private text snapshot. Download images and attachments separately before leaving.'],
                ['How do I publish my own agent?', 'Start with a template above, edit the instructions and continue to the owner studio. Connect a provider key and set your limits before publishing.'],
              ].map(([question, answer]) => (
                <details key={question}><summary>{question}</summary><p>{answer}</p></details>
              ))}
            </div>
          </section>
          <div className={styles.end}>
            <button onClick={home} aria-label="Back to top">SDBX<ArrowUpRight /></button>
            <a href="#studio">Build an agent ↑</a>
          </div>
          {footer}
        </main>
      ) : page === 'account' && user ? (
        <AccountPage
          key={user.id}
          user={user}
          onUpdate={setUser}
          onDelete={clearAccount}
          owner={() => open('owner')}
        />
      ) : page === 'owner' ? (
        <main id="main" tabIndex={-1} className={styles.ownerStudio}>
          <header className={styles.ownerHeader}>
            <h1>My agents</h1>
            <div>
              <span>{mine.length} {mine.length === 1 ? 'agent' : 'agents'}</span>
              <span>{replyCount.toLocaleString()} {replyCount === 1 ? 'reply' : 'replies'}</span>
            </div>
            <button onClick={() => document.getElementById('new-agent')?.scrollIntoView()}>
              <Plus size={19} /> New agent
            </button>
          </header>
          {published && (
            <div className={styles.success} role="status">
              <Check size={18} /> {published} is now live.{' '}
              <button onClick={() => browse()}>View listings →</button>
            </div>
          )}
          {mine.length > 0 && (
            <section className={styles.ownerListings} aria-label="Agent library">
              {mine.map((item, index) => (
                <details className={styles.agentEntry} key={item.id} open={index === 0}>
                  <summary>
                    <span className={styles.emblem}><ProviderLogo provider={item.provider} /></span>
                    <strong>{item.name}</strong>
                    <span>{item.provider === 'personal' ? 'Private' : catalog[item.provider] ? 'Published' : 'Retired'}</span>
                    <Plus size={21} aria-hidden="true" />
                  </summary>
                  <div className={styles.ownerRow}>
                    <div>
                      <p>{item.description}</p>
                      {item.replies !== undefined && (
                        <small>
                          {item.displayName ||
                            catalog[item.provider]?.name ||
                            'Retired provider · Recreate with an OpenAI key'}{' '}
                          · {item.replies} AI {item.replies === 1 ? 'reply' : 'replies'} served
                        </small>
                      )}
                      {item.provider !== 'personal' && (
                        <form className={styles.labelForm} onSubmit={async (event) => {
                          event.preventDefault();
                          const displayName = new FormData(event.currentTarget).get('displayName');
                          setSavedLabel('');
                          setBusy(true);
                          setError('');
                          try {
                            await request('/api/local/account/listing-label', { id: item.id, userId: user?.id, displayName });
                            await Promise.all([loadMine(), refresh()]);
                            setSavedLabel(item.id);
                          } catch (error) {
                            setError(error instanceof Error ? error.message : 'Could not save display name.');
                          } finally {
                            setBusy(false);
                          }
                        }}>
                          <label>
                            Display name
                            <input name="displayName" maxLength={40} defaultValue={item.displayName}
                              placeholder={listingLabel({ ...item, displayName: '' })}
                              onChange={() => setSavedLabel('')} disabled={busy} />
                          </label>
                          <button className={styles.secondary} disabled={busy}>Save name</button>
                          {savedLabel === item.id && <small role="status">Saved</small>}
                        </form>
                      )}
                      {!item.textOnly &&
                        [
                          ...(catalog[item.provider]?.image
                            ? [
                                {
                                  field: 'images' as const,
                                  label: 'Allow paid image generation with ' + catalog[item.provider].image,
                                },
                              ]
                            : []),
                          ...extraTools(item.provider),
                        ].map(({ field, label }) => (
                          <label className={styles.imageAccess} key={field}>
                            <input
                              type="checkbox"
                              checked={!!item[field]}
                              disabled={busy}
                              onChange={async (event) => {
                                const enabled = event.target.checked;
                                setBusy(true);
                                setError('');
                                try {
                                  await request('/api/local/account/agent-tool', {
                                    userId: user?.id,
                                    id: item.id,
                                    tool: field,
                                    enabled,
                                  });
                                  await Promise.all([loadMine(), refresh()]);
                                } catch (e) {
                                  setError(e instanceof Error ? e.message : 'Could not change tool access.');
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            />
                            {label}
                          </label>
                        ))}
                    </div>
                    {item.provider === 'personal' ? (
                      <button
                        className={styles.secondary}
                        onClick={() => {
                          if (ready) return open('chat', item);
                          setProvider('personal');
                          document.getElementById('new-agent')?.scrollIntoView();
                        }}
                      >
                        {ready ? 'Chat' : 'Connect ChatGPT'}
                      </button>
                    ) : (
                      <span>{item.price ? '$' + item.price.toFixed(2) + ' / hour' : 'Free'}</span>
                    )}
                    <button
                      className={styles.secondary}
                      disabled={busy}
                      onClick={async () => {
                        if (
                          !confirm(
                            item.provider === 'personal'
                              ? 'Remove this private agent?'
                              : 'Permanently remove this agent and its stored API key?',
                          )
                        )
                          return;
                        setBusy(true);
                        try {
                          await request('/api/local/account/remove-agent', { userId: user?.id, id: item.id });
                          setPublished('');
                          await Promise.all([loadMine(), refresh()]);
                        } catch (e) {
                          setError(e instanceof Error ? e.message : 'Could not remove agent.');
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Remove
                    </button>
                    {item.usage && user && catalog[item.provider] && (
                      <TokenBudget
                        usage={item.usage}
                        id={item.id}
                        userId={user.id}
                        personal={item.provider === 'personal'}
                        reload={async () => {
                          await Promise.all([loadMine(), refresh()]);
                        }}
                      />
                    )}
                  </div>
                </details>
              ))}
            </section>
          )}
          <section className={styles.builder} id="new-agent" aria-label="New agent">
            <aside className={styles.proofPanel}>
              <h2>Create an AI agent</h2>
              <p>{personal ? 'Only you can open this agent.' : 'Preview how your agent will appear in the marketplace.'}</p>
              <div className={styles.proofCard} aria-label="Agent preview">
                <div className={styles.engraving} key={provider} aria-hidden="true">
                  {Array.from({ length: 24 }, (_, i) => (
                    <i key={i} style={{ transform: 'rotate(' + i * 7.5 + 'deg)' }} />
                  ))}
                </div>
                <div>
                  <small className={styles.providerLine}><ProviderLogo provider={provider} />{personal ? 'Private' : preview.displayName?.trim() || (provider === 'custom' ? 'Custom API' : selected.name)}</small>
                  <h3>{(preview.name ?? draft?.name)?.trim() || 'Your agent'}</h3>
                  <p>{(preview.description ?? draft?.description)?.trim() || 'Your description will appear here.'}</p>
                </div>
              </div>
            </aside>
            <form
              key={draft ? 'draft' : 'new'}
              onChange={(event) => {
                const field = event.target;
                if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
                const { name, value } = field;
                if (['name', 'displayName', 'description'].includes(name))
                  setPreview((current) => ({ ...current, [name]: value }));
              }}
              className={styles.listingForm}
              onSubmit={createListing}
            >
              <h3>Provider access</h3>
              {!personal && (
                <p className={styles.muted}>
                  {hosted
                    ? 'Anyone signed in can use your key through this agent. You cover provider costs. Set a provider spending cap before publishing.'
                    : 'You cover API usage. Set a spending cap with your provider before publishing.'}
                </p>
              )}
              <label>
                AI provider
                <span className={styles.providerSelect}>
                  <span aria-hidden="true"><ProviderLogo provider={provider} /></span>
                  <select
                    name="provider"
                    value={provider}
                    onChange={(event) => setProvider(event.target.value as keyof typeof catalog)}
                  >
                    {Object.entries(catalog)
                      .filter(([id]) => !hosted || id !== 'personal')
                      .map(([id, entry]) => (
                        <option key={id} value={id}>
                          {entry.name}
                        </option>
                      ))}
                  </select>
                </span>
              </label>
              {personal ? (
                <ChatGPTConnection onReady={setReady} />
              ) : (
                <>
                  {provider === 'custom' ? (
                    <p className={styles.muted}>
                      Use a key issued by bettergpt-keys.vercel.app. The gateway receives your key, messages and attachments.
                      Image analysis depends on your model and subscription.
                    </p>
                  ) : (
                    <a className={styles.getKey} href={selected.keys} target="_blank" rel="noreferrer">
                      {provider === 'chatgpt'
                        ? 'Create an OpenAI API key ↗'
                        : 'Get a ' + selected.name + ' key ↗'}
                    </a>
                  )}
                  <ProviderModel
                    key={provider + keyVersion}
                    provider={provider}
                    name={selected.name}
                    onReady={setKeyReady}
                  />
                </>
              )}
              <h3>Agent details</h3>
              {!personal && (
                <label>
                  Display name (optional)
                  <input name="displayName" maxLength={40} placeholder="e.g. Studio Labs" />
                  <small>Shown above the agent name on the marketplace card.</small>
                </label>
              )}
              <label>
                Agent name
                <input
                  name="name"
                  defaultValue={draft?.name}
                  placeholder="Research assistant"
                  required
                  maxLength={80}
                />
              </label>
              <label>
                What can this agent help with?
                <textarea
                  name="description"
                  defaultValue={draft?.description}
                  rows={3}
                  placeholder="Describe its purpose and instructions…"
                  required
                  maxLength={2000}
                />
              </label>
              {!personal && (
                <label>
                  {hosted ? 'Free beta · USD per hour' : 'Price per hour (USD)'}
                  <input
                    name="price"
                    type="number"
                    min="0"
                    step="0.25"
                    defaultValue={hosted ? '0' : '2.50'}
                    readOnly={hosted}
                    required
                  />
                </label>
              )}
              <h3>Usage &amp; tools</h3>
              <TokenFields key={String(personal)} personal={personal} onChange={setCapped} />
              {!capped && selected.image && (
                <label className={styles.imageOpt}>
                  <input type="checkbox" key={provider} name="images" />
                  Allow paid image generation with {selected.image}
                </label>
              )}
              {!capped &&
                extraTools(provider).map(({ field, label }) => (
                  <label key={provider + field} className={styles.imageOpt}>
                    <input type="checkbox" name={field} />
                    {label}
                  </label>
                ))}
              <button className={styles.cta} disabled={busy || (personal ? !ready : !keyReady)}>
                {personal
                  ? busy
                    ? 'Saving…'
                    : 'Save private agent & chat'
                  : busy
                    ? 'Publishing…'
                    : 'Save key & publish agent'}{' '}
                <span>→</span>
              </button>
              <p className={styles.keyPrivacy}>
                <LockKeyhole size={16} />
                {personal
                  ? 'Your token stays in memory until expiry, sign-out or restart.'
                  : 'Your key is encrypted on the server and never shown to renters.'}
              </p>
            </form>
          </section>
        </main>
      ) : (
        <main id="main" tabIndex={-1} className={styles.content}>
          <button className={styles.back} onClick={home}>
            <ArrowLeft size={17} /> Home
          </button>
          <div className={styles.catalogHead}>
            <h1>Marketplace</h1>
            {search}
          </div>
          <div className={styles.filters} role="group" aria-label="Listing category">
            {(['All', ...categories] as const).map((label) => (
              <button
                key={label}
                aria-pressed={category === label}
                onClick={() => {
                  setError('');
                  setCategory(label);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {workspaceResults}
          {streaming && (
            <Streaming
              key={user?.id || 'guest'}
              signedIn={!!user}
              signin={() => account('signin')}
              term={term}
              inventory={inventory}
              updateInventory={setInventory}
            />
          )}
          {(streaming || workspaceResults) && !filtered.length && !agents.length ? null : loadingOffers &&
            category !== 'AI agents' &&
            !agents.length ? (
            <p role="status">Checking availability…</p>
          ) : !filtered.length && !agents.length ? (
            <section className={styles.empty}>
              <BadgeArt
                index={Math.max(
                  categories.findIndex((label) => label === category),
                  0,
                )}
              />
              <h2>
                {term
                  ? 'No results for “' + query + '”'
                  : category === 'All'
                    ? 'No listings yet'
                    : category === 'AI agents'
                      ? 'No agents published yet'
                      : 'No ' + category.toLowerCase() + ' sessions available'}
              </h2>
              <p>
                {term
                  ? 'Try another name or browse all categories.'
                  : category === 'AI agents' || category === 'All'
                    ? 'Publish the first AI agent for the community.'
                    : 'Sessions appear here when participating providers offer access.'}
              </p>
              {term ? (
                <button className={styles.secondary} onClick={() => browse()}>
                  Clear search
                </button>
              ) : category === 'All' || category === 'AI agents' ? (
                <button className={styles.cta} onClick={() => open('owner')}>
                  <Plus size={18} />
                  Create an agent
                </button>
              ) : (
                <button className={styles.secondary} onClick={() => browse('AI agents')}>
                  Explore AI agents <ArrowRight size={18} />
                </button>
              )}
            </section>
          ) : (
            <>
            <div className={styles.viewbar}>
              <span>{agents.length + filtered.length} {agents.length + filtered.length === 1 ? 'listing' : 'listings'}</span>
              {['Grid', 'List'].map((label, i) => (
                <button key={label} aria-label={label + ' view'} aria-pressed={compact === (i === 1)}
                  onClick={() => {
                    setCompact(i === 1);
                    localStorage.setItem('sdbx-layout', label.toLowerCase());
                  }}>
                  {i ? <Rows3 size={18} /> : <LayoutGrid size={18} />}
                </button>
              ))}
            </div>
            <div className={styles.listingGrid} data-compact={compact}>
              {agents.map((item) => (
                <article className={styles.agentCard} key={item.id}>
                  <div className={styles.agentTop}>
                    <ProviderLogo provider={item.provider} />
                    <span>{listingLabel(item)}</span>
                    <b>{item.price ? '$' + item.price.toFixed(2) + ' / hr' : 'Free'}</b>
                  </div>
                  <h2>{item.name}</h2>
                  <p>{item.description}</p>
                  {item.textOnly && (
                    <small>
                      {item.tokenBlocked ? 'Daily token limit reached' : 'Text chat · Daily token limit'}
                    </small>
                  )}
                  {!item.textOnly && (item.images || item.video || item.search) && (
                    <small>
                      {[
                        item.images && 'Image generation',
                        item.video && 'Video generation',
                        item.search && 'Web search',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  )}
                  <div className={styles.agentBottom}>
                    <span>By {item.owner}</span>
                    <button disabled={item.tokenBlocked} onClick={() => open('chat', item)}>
                      {item.tokenBlocked ? (
                        'Paused'
                      ) : (
                        <>
                          Chat <ArrowRight size={17} />
                        </>
                      )}
                    </button>
                  </div>
                </article>
              ))}
              {filtered.map((offer) => (
                <article className={styles.agentCard} key={offer.id}>
                  <div className={styles.agentTop}>
                    <BadgeArt index={categories.indexOf(offer.category)} />
                    <span>{offer.category}</span>
                    <b>{offer.minutes} min · Free</b>
                  </div>
                  <h2>{offer.name}</h2>
                  <p>{offer.description}</p>
                  {offer.expiresAt && <p>Access ends at {new Date(offer.expiresAt).toLocaleString()}</p>}
                  <div className={styles.agentBottom}>
                    <span>{offer.provider}</span>
                    <button disabled={busy || !offer.available} onClick={() => void launch(offer)}>
                      {!offer.available
                        ? 'In use'
                        : !user
                          ? 'Sign in to start'
                          : offer.expiresAt
                            ? 'Resume'
                            : 'Start session'}
                      <ArrowUpRight size={17} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
            </>
          )}
        </main>
      )}
      {(page !== 'home' || authMode) && footer}
    </div>
  );
}
