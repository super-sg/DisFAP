import { limits } from './token-budget.mjs';
import catalog from './ai-catalog.json' with { type: 'json' };
import { createHash, randomBytes, randomUUID, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(derive);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const derivePassword = (password, salt) => scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
const publicUser = ({ id, name, email }) => ({ id, name, email });

function fail(status, message) {
  throw Object.assign(Error(message), { status });
}
export function listingLabel(value) {
  if (typeof value !== 'string' || value.trim().length > 40)
    fail(400, 'Use up to 40 characters for the listing display name.');
  return value.trim();
}

function nameOf(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80)
    fail(400, 'Enter a display name up to 80 characters.');
  return value.trim();
}
async function credentials(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 200)
    fail(400, 'Use a password with 10 to 200 characters.');
  const salt = randomBytes(16).toString('base64url');
  return { salt, digest: (await derivePassword(password, salt)).toString('base64url') };
}
async function verify(user, password) {
  const digest = user?.digest;
  const expected = await derivePassword(
    typeof password === 'string' && password.length <= 200 ? password : '',
    user?.salt || 'invalid',
  );
  const stored = digest ? Buffer.from(digest, 'base64url') : randomBytes(64);
  if (stored.length !== expected.length || !timingSafeEqual(stored, expected) || digest !== user?.digest)
    fail(401, 'Email or password is incorrect.');
}
function device(agent = '') {
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /Firefox/.test(agent)
      ? 'Firefox'
      : /Chrome/.test(agent)
        ? 'Chrome'
        : /Safari/.test(agent)
          ? 'Safari'
          : 'Browser';
  const os = ['Android', 'iPhone', 'iPad', 'Windows', 'Macintosh', 'Linux'].find((value) =>
    agent.includes(value),
  );
  return os ? browser + ' on ' + os : browser;
}

export function accounts({ db, hosted, integrated, save, seal, unseal, jsonBody, reply }) {
  const cookie = hosted ? '__Host-disfap' : 'disfap_local';
  const ttl = integrated ? 3600 : 2592000;
  const attempts = new Map();
  const sessionHash = (req) =>
    hash(
      (req.headers.cookie || '')
        .split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1) || '',
    );
  const current = (req) => {
    const id = sessionHash(req);
    return db.sessions.find((s) => s.hash === id && s.exp > Date.now());
  };
  function userFor(req) {
    const session = current(req);
    return session && db.users.find((u) => u.id === session.user);
  }
  function limit(key, max) {
    const now = Date.now();
    if (attempts.size > 1024)
      for (const [id, bucket] of attempts) if (bucket.until <= now) attempts.delete(id);
    if (!attempts.has(key) || attempts.get(key).until <= now)
      attempts.set(key, { count: 0, until: now + 60000 });
    if (++attempts.get(key).count > max) fail(429, 'Too many attempts. Wait a minute.');
  }
  function setCookie(res, raw) {
    res.setHeader(
      'Set-Cookie',
      cookie +
        '=' +
        raw +
        '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
        (raw ? ttl : 0) +
        (hosted ? '; Secure' : ''),
    );
  }
  function start(req, res, user) {
    const raw = secret();
    const old = sessionHash(req);
    db.sessions = db.sessions.filter((s) => s.exp > Date.now() && s.hash !== old);
    db.sessions.push({
      hash: hash(raw),
      user: user.id,
      created: Date.now(),
      device: device(req.headers['user-agent']),
      exp: Date.now() + ttl * 1000,
    });
    setCookie(res, raw);
  }
  function revoke(user) {
    db.sessions = db.sessions.filter((s) => s.user !== user.id);
  }
  function details(req, user) {
    const own = db.listings.filter((x) => x.owner === user.id);
    const active = sessionHash(req);
    return {
      user: publicUser(user),
      created: user.created,
      hasRecovery: !!user.recovery,
      agents: own.length,
      replies: own.reduce((sum, x) => sum + (x.replies || 0), 0),
      sessions: db.sessions
        .filter((s) => s.user === user.id && s.exp > Date.now())
        .map((s) => ({
          id: hash(s.hash),
          device: s.device || 'Browser',
          current: s.hash === active,
          created: s.created,
          expires: s.exp,
        })),
      chats: (user.chats || []).map(({ id, agent, agentId, created }) => ({ id, agent, agentId, created })),
    };
  }
  async function route(req, res, path) {
    const user = userFor(req);
    if (req.method === 'GET') {
      if (path === 'me') return reply(res, 200, { user: user ? publicUser(user) : null });
      if (!user) fail(401, 'Sign in to open your account.');
      if (path === 'account') return reply(res, 200, details(req, user));
      if (path === 'account/history') {
        const chats = (user.chats || []).map(({ id, agentId, created, title }) => ({
          id,
          agentId,
          created,
          title: title ? unseal(title) : undefined,
        }));
        return reply(res, 200, { chats });
      }
      if (path.startsWith('account/chat/')) {
        const chat = user.chats?.find((c) => c.id === path.slice('account/chat/'.length));
        if (!chat) fail(404, 'Saved chat not found.');
        return reply(res, 200, { messages: JSON.parse(unseal(chat.data)) });
      }
      fail(404, 'Unknown account page.');
    }
    if (req.method !== 'POST') fail(405, 'Unsupported method.');
    const data = await jsonBody(req);
    if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Invalid account details.');
    const ok = async (value) => {
      await save();
      return reply(res, 200, value);
    };
    if (path === 'logout') {
      const active = sessionHash(req);
      db.sessions = db.sessions.filter((s) => s.hash !== active);
      setCookie(res, '');
      return ok({ ok: true });
    }
    if (['signup', 'signin', 'recover'].includes(path)) {
      const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
      limit('ip:' + req.socket.remoteAddress, hosted ? 120 : 30);
      limit('email:' + hash(email), 12);
      if (email.length > 254 || !/^\S+@[^\s@]+\.[^\s@]+$/.test(email) || email.split('@').length !== 2)
        fail(400, 'Enter a valid email address.');
      const find = () => db.users.find((u) => u.email === email);
      let account = find();
      if (path === 'signup') {
        const name = data.name === undefined ? '' : nameOf(data.name);
        const auth = await credentials(data.password);
        if (find()) fail(409, 'An account with this email already exists.');
        account = { id: randomUUID(), name, email, ...auth, created: Date.now() };
        db.users.push(account);
      } else if (path === 'recover') {
        const recovery = hash(String(data.code || '').trim());
        const check = () => {
          if (
            !account ||
            account !== find() ||
            !account.recovery ||
            !timingSafeEqual(Buffer.from(recovery), Buffer.from(account.recovery))
          )
            fail(400, 'Email or recovery code is incorrect.');
        };
        check();
        const auth = await credentials(data.password);
        check();
        Object.assign(account, auth);
        delete account.recovery;
        revoke(account);
        return ok({ ok: true });
      } else {
        const digest = account?.digest;
        await verify(account, data.password);
        if (!account || account !== find() || digest !== account.digest) fail(401, 'Sign in again.');
      }
      start(req, res, account);
      return ok({ user: publicUser(account) });
    }
    function requireSession() {
      if (!user || user !== userFor(req)) fail(401, 'Your session ended. Sign in again.');
      if (data.userId !== user.id) fail(409, 'Account changed. Reload this page.');
    }
    requireSession();
    let code;
    if (path === 'account/profile') {
      user.name = nameOf(data.name);
    } else if (path === 'account/revoke') {
      const active = sessionHash(req);
      db.sessions = db.sessions.filter(
        (s) => s.user !== user.id || s.hash === active || (data.id !== 'others' && hash(s.hash) !== data.id),
      );
    } else if (path === 'account/save') {
      const agent = db.listings.find((x) => x.id === data.agent && x.active);
      if (!agent || (agent.provider === 'personal' && agent.owner !== user.id))
        fail(404, 'Agent no longer available.');
      if (!Array.isArray(data.messages) || !data.messages.length || data.messages.length > 200)
        fail(400, 'Save up to 200 messages.');
      const messages = data.messages.map((m) => {
        if (!['user', 'assistant'].includes(m?.role) || typeof m.content !== 'string')
          fail(400, 'Invalid chat.');
        return { role: m.role, content: m.content };
      });
      user.chats ??= [];
      if (user.chats.length >= 20) fail(409, 'Delete a saved chat before saving another.');
      user.chats.unshift({
        id: randomUUID(),
        agent: agent.name,
        agentId: agent.id,
        title: seal(messages[0].content.slice(0, 90)),
        created: Date.now(),
        data: seal(JSON.stringify(messages)),
      });
    } else if (path === 'account/forget') {
      user.chats = user.chats?.filter((c) => c.id !== data.id);
    } else if (path === 'account/listing-label') {
      const listing = db.listings.find((x) => x.id === data.id && x.owner === user.id && x.active);
      if (!listing) fail(404, 'Agent not found.');
      listing.displayName = listingLabel(data.displayName);
    } else if (path === 'account/token-limits') {
      const agent = db.listings.find((x) => x.id === data.id && x.owner === user.id && x.active);
      if (!agent) fail(404, 'Agent not found.');
      if (!Object.hasOwn(data, 'dailyTokens') || !Object.hasOwn(data, 'userTokens'))
        fail(400, 'Provide both limit fields.');
      agent.limits = limits(data);
    } else if (path === 'account/agent-images' || path === 'account/agent-tool') {
      const listing = db.listings.find((x) => x.id === data.id && x.owner === user.id && x.active);
      if (!listing) fail(404, 'Agent not found.');
      const field = path === 'account/agent-images' ? 'images' : data.tool;
      const value = path === 'account/agent-images' ? data.images : data.enabled;
      if (
        !['images', 'video', 'search'].includes(field) ||
        typeof value !== 'boolean' ||
        !catalog[listing.provider]?.[field === 'images' ? 'image' : field]
      )
        fail(400, 'This tool is unavailable for this agent.');
      listing[field] = value;
    } else if (path === 'account/remove-agent') {
      const listing = db.listings.find((x) => x.id === data.id && x.owner === user.id);
      if (!listing) fail(404, 'Agent not found.');
      db.listings = db.listings.filter((x) => x !== listing);
    } else if (['account/password', 'account/recovery', 'account/delete'].includes(path)) {
      limit('password:' + user.id, 10);
      await verify(user, data.currentPassword);
      requireSession();
      if (path === 'account/recovery') {
        code = secret();
        user.recovery = hash(code);
      } else if (path === 'account/password') {
        const auth = await credentials(data.password);
        requireSession();
        Object.assign(user, auth);
        delete user.recovery;
        revoke(user);
        start(req, res, user);
      } else {
        if (data.confirm !== 'DELETE') fail(400, 'Type DELETE to confirm.');
        revoke(user);
        db.users = db.users.filter((u) => u !== user);
        db.listings = db.listings.filter((x) => x.owner !== user.id);
        for (const entry of Object.values(db.screeningOwners || {})) {
          if (entry.owner === user.id) {
            entry.published = false;
            delete entry.owner;
          }
        }
        if (db.screening?.user === user.id) db.screening = null;
        for (const seat of Object.values(db.seats || {})) {
          if (seat.user === user.id) {
            delete seat.user;
            delete seat.code;
          }
        }
        if (db.usage) delete db.usage.counts[user.id];
        setCookie(res, '');
        return ok({ ok: true });
      }
    } else fail(404, 'Unknown account action.');
    return ok({ ...details(req, user), code });
  }
  return { userFor, current, route, limit };
}
