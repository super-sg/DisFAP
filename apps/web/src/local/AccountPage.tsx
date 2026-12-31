import { useEffect, useState, type FormEvent } from 'react';
import { UserRound, LockKeyhole, MessagesSquare, Monitor, ChevronRight } from 'lucide-react';
import { request, type User } from './marketplace-api.js';
import styles from './LocalApp.module.css';
import ui from './AccountPage.module.css';

type Account = {
  user: User;
  created?: number;
  hasRecovery: boolean;
  agents: number;
  replies: number;
  sessions: { id: string; device: string; current: boolean; expires: number; created?: number }[];
  chats: { id: string; agent: string; created: number }[];
};
type Transcript = { messages: { role: string; content: string }[] };
const tabs = [
  ['Profile', UserRound],
  ['Saved chats', MessagesSquare],
  ['Security', LockKeyhole],
  ['Sessions', Monitor],
] as const;
const date = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const endpoint = '/api/local/account';

function CurrentPassword() {
  return (
    <label>
      Current password
      <input
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        required
        maxLength={200}
      />
    </label>
  );
}
export function AccountPage({
  user,
  onUpdate,
  onDelete,
  owner,
}: {
  user: User;
  onUpdate: (u: User) => void;
  onDelete: () => void;
  owner: () => void;
}) {
  const [account, setAccount] = useState<Account>();
  const [tab, select] = useState('Profile');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [chat, setChat] = useState<Transcript & { id: string }>();
  useEffect(() => {
    let active = true;
    request<Account>(endpoint)
      .then((data) => {
        if (data.user.id !== user.id) throw Error('Account changed. Reload this page.');
        if (active) setAccount(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [user.id]);

  async function run(action: string, body: Record<string, unknown>, message: string, form?: HTMLFormElement) {
    if (pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (action === 'read') {
        const result = await request<Transcript>(endpoint + '/chat/' + body.id);
        setChat({ ...result, id: String(body.id) });
        return;
      }
      const data = await request<Account & { code?: string }>(endpoint + '/' + action, {
        ...body,
        userId: user.id,
      });
      if (action === 'delete') {
        onDelete();
        return;
      }
      setAccount(data);
      onUpdate(data.user);
      setNotice(message);
      if (action === 'forget' && body.id === chat?.id) setChat(undefined);
      if (action !== 'profile') form?.reset();
      setCode(data.code || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Try again.');
    } finally {
      setPending(false);
    }
  }
  function submit(action: string, message: string) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = Object.fromEntries(new FormData(form));
      if (action === 'password' && fields.password !== fields.repeat) {
        setError('Passwords must match.');
        return;
      }
      delete fields.repeat;
      void run(action, fields, message, form);
    };
  }
  return (
    <main id="main" tabIndex={-1} className={ui.page}>
      <p className={styles.eyebrow}>DISFAP MARKETPLACE</p>
      <h1>My account</h1>
      <div className={ui.grid}>
        <nav aria-label="Account settings" className={ui.tabs}>
          {tabs.map(([name, Icon]) => (
            <button
              key={name}
              disabled={pending}
              aria-current={tab === name ? 'page' : undefined}
              onClick={() => {
                if (name === tab) return;
                select(name);
                setError('');
                setNotice('');
                setCode('');
                setChat(undefined);
              }}
            >
              <Icon size={18} />
              {name}
            </button>
          ))}
        </nav>
        <section key={tab} className={ui.panel}>
          {error && (
            <p role="alert" className={ui.error}>
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className={ui.success}>
              {notice}
            </p>
          )}
          {!account && !error && <p role="status">Loading account…</p>}
          {account && tab === 'Profile' && (
            <>
              <div className={ui.identity}>
                <span aria-hidden="true">{(account.user.name || user.email).slice(0, 1).toUpperCase()}</span>
                <div>
                  <h2>{account.user.name || 'Your profile'}</h2>
                  <p>{user.email}</p>
                  {account.created && <small>Member since {date(account.created)}</small>}
                </div>
              </div>
              <form onSubmit={submit('profile', 'Profile saved.')}>
                <label>
                  Display name
                  <input
                    defaultValue={account.user.name}
                    required
                    maxLength={80}
                    name="name"
                    autoComplete="name"
                  />
                </label>
                <p>People see this name on your published agents. Your sign-in email stays private.</p>
                <button disabled={pending} className={styles.cta}>
                  Save changes
                </button>
              </form>
              <div className={ui.group}>
                <h2>Marketplace activity</h2>
                <button className={ui.link} onClick={owner}>
                  My agents ({account.agents}) · {account.replies} replies served <ChevronRight size={17} />
                </button>
              </div>
              {!account.hasRecovery && (
                <button
                  className={ui.link}
                  onClick={() => {
                    select('Security');
                    setNotice('');
                    setError('');
                  }}
                >
                  Set up password recovery <ChevronRight size={17} />
                </button>
              )}
            </>
          )}
          {account && tab === 'Saved chats' && (
            <>
              <h2>Saved chats</h2>
              <p>
                {account.chats.length} of 20 saved. Use Save in a chat to keep a private copy of the text
                here.
              </p>
              {account.chats.map((c) => (
                <div key={c.id} className={ui.group}>
                  <div className={ui.row}>
                    <div>
                      <strong>{c.agent}</strong>
                      <small>{new Date(c.created).toLocaleString()}</small>
                    </div>
                    <button
                      disabled={pending}
                      className={ui.link}
                      onClick={() =>
                        chat?.id === c.id ? setChat(undefined) : void run('read', { id: c.id }, '')
                      }
                    >
                      {chat?.id === c.id ? 'Close' : 'Read'}
                    </button>
                    <button
                      disabled={pending}
                      className={ui.danger}
                      onClick={() => {
                        if (confirm('Delete this saved chat permanently?'))
                          void run('forget', { id: c.id }, 'Chat deleted.');
                      }}
                    >
                      Delete
                    </button>
                  </div>
                  {chat?.id === c.id && (
                    <div className={ui.transcript}>
                      {chat.messages.map((m, i) => (
                        <div key={i}>
                          <strong>{m.role === 'user' ? 'You' : c.agent}</strong>
                          <p>{m.content}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
          {account && tab === 'Security' && (
            <>
              <h2>Password recovery</h2>
              <p>
                {account.hasRecovery
                  ? 'You have a recovery code. Generating another invalidates the previous one.'
                  : 'Generate a single-use code and store it in your password manager. You’ll need it if you forget your password.'}
              </p>
              {code ? (
                <div className={ui.success}>
                  Save this code now. It appears only once.<code>{code}</code>
                  <button className={ui.link} onClick={() => setCode('')}>
                    I’ve saved it
                  </button>
                </div>
              ) : (
                <form onSubmit={submit('recovery', '')}>
                  <CurrentPassword />
                  <button disabled={pending} className={styles.secondary}>
                    Generate recovery code
                  </button>
                </form>
              )}
              <form
                className={ui.group}
                onSubmit={submit(
                  'password',
                  'Password changed. Other sessions ended. Generate a new recovery code.',
                )}
              >
                <h2>Change password</h2>
                <p>This signs out other devices and invalidates the recovery code.</p>
                <CurrentPassword />
                <label>
                  New password
                  <input
                    type="password"
                    name="password"
                    minLength={10}
                    maxLength={200}
                    placeholder="At least 10 characters"
                    autoComplete="new-password"
                    required
                  />
                </label>
                <label>
                  Confirm new password
                  <input type="password" name="repeat" maxLength={200} autoComplete="new-password" required />
                </label>
                <button disabled={pending} className={styles.cta}>
                  Change password
                </button>
              </form>
              <details className={ui.group}>
                <summary className={ui.danger}>Delete account</summary>
                <form onSubmit={submit('delete', '')}>
                  <p>
                    This permanently deletes your account, saved chats, agents and stored keys. Sessions at
                    external providers may stay open until they expire.
                  </p>
                  <CurrentPassword />
                  <label>
                    Type DELETE to confirm
                    <input name="confirm" required pattern="DELETE" autoComplete="off" />
                  </label>
                  <button disabled={pending} className={ui.danger}>
                    Delete my account permanently
                  </button>
                </form>
              </details>
            </>
          )}
          {account && tab === 'Sessions' && (
            <>
              <h2>Signed-in devices</h2>
              {account.sessions.map((s) => (
                <div className={ui.row} key={s.id}>
                  <div>
                    <strong>{s.device}</strong>
                    {s.created && <small>Signed in {new Date(s.created).toLocaleString()}</small>}
                    <small>Expires {date(s.expires)}</small>
                  </div>
                  {s.current ? (
                    <strong>This device</strong>
                  ) : (
                    <button
                      disabled={pending}
                      className={ui.link}
                      onClick={() => void run('revoke', { id: s.id }, 'Session ended.')}
                    >
                      Sign out
                    </button>
                  )}
                </div>
              ))}
              {account.sessions.length > 1 && (
                <button
                  className={styles.secondary}
                  disabled={pending}
                  onClick={() => void run('revoke', { id: 'others' }, 'Other devices signed out.')}
                >
                  Sign out other devices
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
