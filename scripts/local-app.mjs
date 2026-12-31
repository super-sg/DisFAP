import { limits, reserve, exhausted, limited, summary } from './token-budget.mjs';
import catalog from './ai-catalog.json' with { type: 'json' };
import { autoChat, chatModels, completeChat, prepareChat, providerFor } from './agent-chat.mjs';
import { screening, services } from './screening.mjs';
import { partnerAccess } from './partner-access.mjs';
import { createServer } from 'node:http';
import { accounts, listingLabel } from './accounts.mjs';
import { randomBytes, randomUUID, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = process.cwd(),
  dist = join(root, 'apps/web/dist');
const integrated = process.env.DISFAP_INTEGRATED === 'true';
const hosted = process.env.DISFAP_HOSTED === 'true';
const domain = process.env.RAILWAY_PUBLIC_DOMAIN;
if (hosted && (!domain || !process.env.RAILWAY_VOLUME_MOUNT_PATH)) {
  throw Error('Configure the Railway public domain and persistent volume before starting.');
}
const dir =
  (hosted ? process.env.RAILWAY_VOLUME_MOUNT_PATH : process.env.DISFAP_LOCAL_DATA_DIR) ||
  join(homedir(), '.disfap-local');
const file = join(dir, 'data.json'),
  keyFile = join(dir, 'master.key'),
  port = Number(process.env.PORT || 4173);
if (!integrated && !hosted && process.env.DISFAP_PREBUILT !== 'true') {
  const build = spawnSync(
    process.env.npm_execpath ? process.execPath : 'npm',
    [
      ...(process.env.npm_execpath ? [process.env.npm_execpath] : []),
      'run',
      'build',
      '--workspace=@disfap/web',
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, VITE_LOCAL_APP: 'true' },
    },
  );
  if (build.status !== 0) process.exit(build.status || 1);
} else if (!integrated) {
  await stat(join(dist, 'index.html'));
}
await mkdir(dir, { recursive: true, mode: 0o700 });
let master;
try {
  master = await readFile(keyFile);
} catch {
  master = randomBytes(32);
  try {
    await writeFile(keyFile, master, { mode: 0o600, flag: 'wx' });
  } catch {
    master = await readFile(keyFile);
  }
}
let db = { users: [], sessions: [], listings: [] };
try {
  db = JSON.parse(await readFile(file, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT')
    throw new Error('Local data is unreadable; preserve the data folder before repair.');
}
let queue = Promise.resolve();
function save() {
  const snapshot = JSON.stringify(db);
  queue = queue.then(async () => {
    await writeFile(file + '.tmp', snapshot, { mode: 0o600 });
    await rename(file + '.tmp', file);
  });
  return queue;
}
const pilot =
  process.env.DISFAP_PREBUILT === 'true' && !hosted
    ? (await import('./aws-screening.mjs')).pilotMedia
    : undefined;
const cinema = await screening({
  remote: pilot,
  ownerDigest: process.env.DISFAP_SCREENING_OWNER_DIGEST,
  file: pilot ? undefined : process.env.DISFAP_SCREENING_FILE,
  db,
  save,
});
const partners = partnerAccess({ db, save });
function seal(text) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', master, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((x) => x.toString('base64url')).join('.');
}
function unseal(value) {
  const [iv, tag, data] = value.split('.').map((x) => Buffer.from(x, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', master, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
const localAI = hosted ? null : await import('./chatgpt-local.mjs');
let chatGPT;
const {
  userFor,
  current,
  limit,
  route: accountRoute,
} = accounts({
  db,
  hosted,
  integrated,
  save,
  seal,
  unseal,
  jsonBody,
  reply,
});
function reply(res, status, value) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(JSON.stringify(value));
}
async function jsonBody(req, limit = 160000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(Error('Request too large'), { status: 413 });
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw Object.assign(Error('Invalid JSON'), { status: 400 });
  }
}
// Preserve retired credentials for owners, but never forward them to a different provider.
for (const listing of db.listings) {
  if (!listing.provider)
    listing.provider = unseal(listing.key).startsWith('sk-milepost-') ? 'bettergpt' : 'chatgpt';
}
function publicAgent(x) {
  return x.active && x.provider !== 'personal' && Object.hasOwn(catalog, x.provider);
}
function safeListing(x, viewer) {
  const owner = db.users.find((u) => u.id === x.owner);
  return {
    id: x.id,
    name: x.name,
    displayName: x.displayName || '',
    description: x.description,
    price: x.price,
    model: x.model,
    provider: x.provider,
    ...(x.provider === 'custom' && { endpointHost: new URL(x.baseUrl).hostname }),
    textOnly: limited(x),
    tokenBlocked: exhausted(x, viewer?.id),
    images: x.images === true,
    video: x.video === true,
    search: x.search === true,
    owner: owner?.name || 'Owner',
  };
}
async function api(req, res, url) {
  const host = String(req.headers.host || '')
    .split(':')[0]
    .toLowerCase();
  const redeem = /^\/api\/partners\/([a-z0-9-]+)\/redeem$/.exec(url.pathname);
  if (req.method === 'POST' && redeem && !req.headers.origin && (!hosted || host === domain)) {
    const input = await jsonBody(req);
    return reply(res, ...(await partners.redeem(redeem[1], input?.code, req.headers.authorization)));
  }
  if (hosted) {
    if (host !== domain || (req.method === 'POST' && req.headers.origin !== 'https://' + domain))
      return reply(res, 403, { error: 'Invalid marketplace origin.' });
  } else if (host !== 'localhost' && host !== '127.0.0.1')
    return reply(res, 403, { error: 'Use the local address shown in the terminal.' });
  if (!hosted && req.method === 'POST' && req.headers.origin !== 'http://' + req.headers.host)
    return reply(res, 403, { error: 'Invalid origin.' });
  const accountPath = /^\/api\/local\/(me|signin|signup|logout|recover|account(?:\/.*)?)$/.exec(url.pathname);
  const user = userFor(req);
  if (req.headers['x-disfap-account'] && req.headers['x-disfap-account'] !== user?.id)
    return reply(res, 409, { error: 'Your sign-in changed. Reload the page.' });
  if (accountPath) return accountRoute(req, res, accountPath[1]);
  if (url.pathname.startsWith('/api/streaming/')) {
    if (req.method === 'GET' && url.pathname === '/api/streaming/status')
      return reply(res, 200, cinema.status(user));
    if (!user) return reply(res, 401, { error: 'Sign in required.' });
    const media = /^\/api\/streaming\/media\/([a-f0-9-]+)$/.exec(url.pathname);
    if (req.method === 'GET' && media) return cinema.play(user, media[1], req, res);
    if (req.method === 'POST') {
      if (url.pathname === '/api/streaming/manage')
        return reply(res, ...(await cinema.manage(user, await jsonBody(req, 1024))));
      if (url.pathname === '/api/streaming/end') return reply(res, ...(await cinema.end(user)));
      if (url.pathname === '/api/streaming/start') return reply(res, ...(await cinema.start(user)));
      if (url.pathname === '/api/streaming/request') {
        const input = await jsonBody(req);
        if (
          !services.includes(input?.service) ||
          typeof input.requested !== 'boolean' ||
          Object.keys(input).length !== 2
        )
          return reply(res, 400, { error: 'Choose a supported service.' });
        const selected = new Set(user.streamingRequests || []);
        if (input.requested) selected.add(input.service);
        else selected.delete(input.service);
        user.streamingRequests = [...selected];
        await save();
        return reply(res, 200, cinema.status(user));
      }
    }
    return reply(res, 404, { error: 'Unknown streaming action.' });
  }
  if (req.method === 'GET' && url.pathname === '/api/partners')
    return reply(res, 200, { offers: partners.catalog(user), management: partners.management(user) });
  const manage = /^\/api\/partners\/([a-z0-9-]+)\/manage$/.exec(url.pathname);
  if (req.method === 'POST' && manage) {
    if (!user) return reply(res, 401, { error: 'Sign in required.' });
    return reply(res, ...(await partners.manage(manage[1], user, await jsonBody(req, 1024))));
  }
  const launch = /^\/api\/partners\/([a-z0-9-]+)\/launch$/.exec(url.pathname);
  if (req.method === 'POST' && launch) {
    if (!user) return reply(res, 401, { error: 'Sign in required.' });
    return reply(res, ...(await partners.launch(launch[1], user)));
  }
  if (req.method === 'GET' && url.pathname === '/api/local/listings')
    return reply(res, 200, { listings: db.listings.filter(publicAgent).map((x) => safeListing(x, user)) });
  if (!user) return reply(res, 401, { error: 'Create an account or sign in to continue.' });
  if (chatGPT && url.pathname === '/api/local/chatgpt') {
    const command = req.method === 'POST' ? (await jsonBody(req, 512)).command : 'status';
    if (userFor(req) !== user) return reply(res, 401, { error: 'Sign in again.' });
    return reply(res, 200, await chatGPT.action(current(req), user, command, req, res));
  }
  if (req.method === 'POST' && url.pathname === '/api/local/models') {
    const input = await jsonBody(req, 8192);
    if (userFor(req) !== user) return reply(res, 401, { error: 'Sign in again.' });
    if (typeof input?.provider !== 'string' || typeof input.apiKey !== 'string')
      return reply(res, 400, { error: 'Choose a provider and enter its key.' });
    if (input.provider === 'custom' && input.baseUrl !== undefined)
      return reply(res, 400, { error: 'Reload to use the key-only setup.' });
    limit('models:' + user.id, 30);
    const models = await chatModels(input.provider, input.apiKey.trim());
    return reply(res, 200, { models });
  }
  if (req.method === 'GET' && url.pathname === '/api/local/mine')
    return reply(res, 200, {
      listings: db.listings
        .filter((x) => x.owner === user.id && x.active)
        .map((x) => ({ ...safeListing(x, user), usage: summary(x), replies: x.replies || 0 })),
    });
  if (req.method === 'POST' && url.pathname === '/api/local/listings') {
    const x = await jsonBody(req),
      name = String(x.name || '').trim(),
      description = String(x.description || '').trim();
    const displayName = listingLabel(x.displayName ?? '');
    const budget = limits(x);
    const personal = x.provider === 'personal';
    if (personal && (!chatGPT || x.apiKey)) return reply(res, 400, { error: 'Use local ChatGPT sign-in.' });
    const apiKey = String(x.apiKey || '').trim(),
      provider = personal ? 'personal' : providerFor(apiKey, x.provider),
      price = hosted || personal ? 0 : Number(x.price);
    let model;
    if (provider === 'custom' && (x.baseUrl !== undefined || x.model !== undefined))
      return reply(res, 400, { error: 'Reload to use the key-only setup.' });
    const baseUrl = provider === 'custom' ? catalog.custom.base : undefined;
    if (
      !name ||
      name.length > 80 ||
      !description ||
      description.length > 2000 ||
      (!personal && (apiKey.length < 8 || apiKey.length > 4096 || !/^[\x21-\x7e]+$/.test(apiKey))) ||
      !Number.isFinite(price) ||
      price < 0 ||
      price > 10000
    ) {
      return reply(res, 400, { error: 'Check the agent details, price, and key.' });
    }
    if (userFor(req) !== user) return reply(res, 401, { error: 'Sign in again.' });
    if (personal) {
      model = chatGPT.access(current(req), req).models[0];
    } else {
      limit('models:' + user.id, 30);
      [model] = await chatModels(provider, apiKey);
      if (userFor(req) !== user) return reply(res, 401, { error: 'Sign in again.' });
    }
    const listing = {
      id: randomUUID(),
      owner: user.id,
      limits: budget,
      displayName,
      name,
      description,
      price,
      model,
      provider,
      ...(baseUrl && { baseUrl }),
      images: Boolean(catalog[provider].image) && (x.images === 'on' || x.images === true),
      video: Boolean(catalog[provider].video) && (x.video === 'on' || x.video === true),
      search: Boolean(catalog[provider].search) && (x.search === 'on' || x.search === true),
      ...(!personal && { key: seal(apiKey) }),
      active: true,
    };
    db.listings.push(listing);
    await save();
    return reply(res, 201, { listing: safeListing(listing, user) });
  }
  const match = /^\/api\/local\/listings\/([0-9a-f-]+)\/chat$/.exec(url.pathname);
  if (req.method === 'POST' && match) {
    const listing = db.listings.find(
      (x) =>
        x.id === match[1] &&
        (publicAgent(x) || (chatGPT && x.active && x.provider === 'personal' && x.owner === user.id)),
    );
    if (!listing) return reply(res, 404, { error: 'Agent not found.' });
    const plan = prepareChat(listing, await jsonBody(req, 24000000));
    if (userFor(req) !== user || !db.listings.includes(listing))
      return reply(res, 403, { error: 'Chat is no longer available.' });
    const access = listing.provider === 'personal' ? chatGPT.access(current(req), req) : null;
    if (access && !access.models.includes(plan.body.model)) plan.body.model = access.models[0];
    const charge = reserve(listing, user.id, plan);
    await save();
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    function emit(text) {
      charge.chunk(text);
      if (!res.headersSent)
        res.writeHead(200, {
          'content-type': 'application/x-ndjson',
          'cache-control': 'no-store',
          'x-accel-buffering': 'no',
        });
      res.write(JSON.stringify({ text }) + '\n');
    }
    let result;
    try {
      const key = access?.token ?? unseal(listing.key);
      const run = access ? localAI.personalChat : completeChat;
      result = await autoChat(
        plan,
        key,
        controller.signal,
        emit,
        run,
        () => access?.models ?? chatModels(listing.provider, key),
      );
      if (!plan.video && !plan.generate && !plan.search) listing.model = plan.body.model;
    } catch (err) {
      if (err?.name === 'TimeoutError') plan.failure = 'timeout';
      if (!plan.failure && err?.name === 'TypeError' && !plan.providerStatus) plan.failure = 'network';
      console.warn(
        'Agent request failed',
        listing.provider,
        plan.providerStatus ?? 'no_status',
        plan.failure ?? (controller.signal.aborted ? 'cancelled' : 'incomplete'),
      );
      charge.settle();
      await save();
      const error = access
        ? 'Check your ChatGPT connection and plan limits in My agents.'
        : {
            quota:
              'The provider reports that the agent has no available API quota. The owner needs to check API billing and spending limits.',
            capacity: 'The AI provider is temporarily unavailable (503). Please try again later.',
            image_free:
              'Google applied free-tier limits. Gemini image generation requires a paid API project. The owner can check billing in Google AI Studio.',
            image_zero:
              'Google reports zero quota for this image model. The owner needs to check model access and billing in Google AI Studio.',
            image_daily:
              'This Google project reached its daily image quota. It resets at midnight Pacific time.',
            image_rate: plan.retrySeconds
              ? 'Google limited image generation. Retry in ' + plan.retrySeconds + ' seconds.'
              : 'Google limited image generation. Wait a minute before retrying.',
            image_limit:
              'Google limited image generation (429). Gemini images require a paid API project. Check image quotas in Google AI Studio.',
            provider_limit: 'The provider returned 429. Check API credit balance and request limits.',
            rate_limit: 'The provider is rate limiting this agent. Try again later.',
            authentication: 'The provider rejected the agent key. Ask the owner to check it.',
            permission: 'The provider denied access. Ask the owner to check API permissions.',
            model: 'No compatible model could respond with this key.',
            vision_unsupported:
              'This subscription supports text chat and documents with selectable text. This connection cannot read images. Remove the image or switch to a model with image support.',
            vision_rejected:
              'The provider could not process this image request. Try one smaller PNG or JPEG, or remove the image and send text instead.',
            payload_size: 'The provider could not accept this much data. Try fewer or smaller attachments.',
            invalid_request: 'The provider rejected this request. Try a shorter text-only message.',
          }[plan.failure] || 'The provider connection ended without a complete reply.';
      if (res.headersSent) return res.end(JSON.stringify({ error }) + '\n');
      return reply(res, 502, { error });
    }
    charge.settle(result);
    listing.replies = (listing.replies || 0) + 1;
    await save();
    if (res.headersSent) return res.end(JSON.stringify(result) + '\n');
    return reply(res, 200, result);
  }
  return reply(res, 404, { error: 'Not found' });
}
const mime = {
  '.mjs': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};
export const server = createServer(async (req, res) => {
  try {
    if (hosted) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data:; media-src 'self' https://vidgen.x.ai; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      );
      if (req.url === '/health') return reply(res, 200, { ok: true });
    }
    const url = new URL(req.url || '/', 'http://' + (req.headers.host || '127.0.0.1'));
    if (
      chatGPT &&
      req.method === 'GET' &&
      url.pathname === '/auth/callback' &&
      req.headers.host === '127.0.0.1:' + server.address().port
    ) {
      const ok = await chatGPT.callback(url.searchParams);
      const nonce = randomBytes(16).toString('base64');
      res.writeHead(ok ? 200 : 400, {
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
      });
      return res.end(`<!doctype html><html lang="en"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>ChatGPT sign-in · SDBX</title>
        <style nonce="${nonce}">
          body{display:grid;place-items:center;min-height:100svh;margin:0;background:#faf9f3;color:#191a17;font:16px/1.5 system-ui}
          main{max-width:26rem;margin:20px;padding:32px;border:2px solid;border-radius:21px;background:white;box-shadow:4px 5px #191a17}
          b{font-size:20px;letter-spacing:-.06em}h1{font-size:26px;letter-spacing:-.04em;margin:20px 0 6px}p{margin:0}
        </style><main><b>SDBX</b><h1>${ok ? 'ChatGPT connected' : 'Couldn’t connect ChatGPT'}</h1>
        <p>${ok ? 'Return to My agents to confirm your account and create your token.' : 'Return to My agents and try again. Check that your ChatGPT plan allows access.'}</p></main>
        <script nonce="${nonce}">history.replaceState(null,'','/auth/callback');${ok ? 'window.close()' : ''}</script></html>`);
    }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (integrated) return res.writeHead(302, { Location: 'http://localhost:5173/' }).end();
    if (!['GET', 'HEAD'].includes(req.method)) return reply(res, 405, { error: 'Method not allowed' });
    const path = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname),
      target = resolve(dist, '.' + path);
    if (target !== dist && !target.startsWith(dist + sep)) return reply(res, 403, { error: 'Forbidden' });
    let actual = target;
    try {
      if (!(await stat(actual)).isFile()) throw Error();
    } catch {
      actual = join(dist, 'index.html');
    }
    res.writeHead(200, {
      'content-type': mime[extname(actual)] || 'application/octet-stream',
      'cache-control': actual.endsWith('index.html') ? 'no-store' : 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : await readFile(actual));
  } catch (e) {
    if (!res.headersSent) reply(res, e.status || 500, { error: e.status ? e.message : 'Local app error' });
    else res.destroy();
  }
});
server.listen(port, hosted ? '0.0.0.0' : '127.0.0.1', () => {
  chatGPT = localAI?.chatGPTLocal(server.address().port, db, save);
  if (integrated) return console.log('Marketplace API ready for http://localhost:5173');
  if (hosted) return console.log('Marketplace ready on port', server.address().port);
  console.log('SDBX local app: http://127.0.0.1:' + port);
  console.log('Local account data: ' + dir);
  console.log('Ctrl+C stops the app. Data stays on this computer.');
});
