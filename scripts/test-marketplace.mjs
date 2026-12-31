import { createHash } from 'node:crypto';
import './test-agent-chat.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { writeFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

import { screening } from './screening.mjs';
import { partnerAccess } from './partner-access.mjs';
const offer = {
  id: 'test-seat',
  category: 'Compute',
  name: 'Test workstation',
  provider: 'Test provider',
  launch: 'https://provider.example/start',
  description: 'Disposable test seat',
  minutes: 30,
  secret: 'x'.repeat(40),
};
const config = JSON.stringify([offer]);
const codeOf = ({ url }) => new URLSearchParams(new URL(url).hash.slice(1)).get('code');
let time = 1;
const fake = partnerAccess({ db: {}, config, now: () => time, save: async () => {} });
const [, pending] = await fake.launch(offer.id, { id: 'first' });
time += 60000;
assert.equal((await fake.redeem(offer.id, codeOf(pending), 'Bearer ' + offer.secret))[0], 403);
const [, next] = await fake.launch(offer.id, { id: 'second' });
const [, granted] = await fake.redeem(offer.id, codeOf(next), 'Bearer ' + offer.secret);
assert.equal(granted.expiresAt, time + 1800000);
time = granted.expiresAt;
assert.equal(fake.catalog(null)[0].available, true);

const stream = { ...offer, category: 'Streaming' };
const denied = partnerAccess({ db: {}, save: async () => {}, config: JSON.stringify([stream]) });
assert.deepEqual(denied.catalog(null), []);
assert.equal((await denied.launch(stream.id, { id: 'u' }))[0], 404);
stream.agreement = {
  reference: 'test-only',
  origin: 'https://provider.example',
  hourlyRentals: true,
  expiresAt: new Date(time + 60000).toISOString(),
};
const allowed = partnerAccess({
  db: {},
  save: async () => {},
  now: () => time,
  config: JSON.stringify([stream]),
});
const [, pass] = await allowed.launch(stream.id, { id: 'u' });
const [, rental] = await allowed.redeem(stream.id, codeOf(pass), 'Bearer ' + stream.secret);
assert.equal(rental.expiresAt, time + 60000);
time += 60000;
assert.deepEqual(allowed.catalog(null), []);
const invitation = 'ab'.repeat(32);
const ownerDigest = createHash('sha256').update(invitation).digest('hex');
const publish = { minutes: 5, published: true, code: invitation };
const owner = { id: 'owner' };
const renter = { id: 'renter' };
stream.agreement.expiresAt = new Date(time + 3600000).toISOString();
const managed = partnerAccess({
  db: {},
  save: async () => {},
  now: () => time,
  config: JSON.stringify([{ ...stream, ownerDigest }]),
});
assert.deepEqual(managed.catalog(renter), []);
assert.equal((await managed.launch(stream.id, renter))[0], 404);
assert.equal((await managed.manage(stream.id, owner, publish))[0], 200);
assert.deepEqual(managed.management(renter), []);
assert.equal((await managed.manage(stream.id, renter, publish))[0], 403);
assert.equal(managed.catalog(renter)[0].minutes, 5);
const [, reservation] = await managed.launch(stream.id, renter);
await managed.manage(stream.id, owner, { minutes: 10, published: false });
const [, timed] = await managed.redeem(stream.id, codeOf(reservation), 'Bearer ' + offer.secret);
assert.equal(timed.expiresAt, time + 300000);
assert.deepEqual(managed.catalog(owner), []);
time += 10000;
const [, again] = await managed.launch(stream.id, renter);
assert.deepEqual((await managed.redeem(stream.id, codeOf(again), 'Bearer ' + offer.secret))[1], timed);
time = timed.expiresAt;
assert.equal((await managed.launch(stream.id, renter))[0], 404);
const dir = await mkdtemp(join(tmpdir(), 'market-test-'));
const host = 'market.example';
const key = 'sk-proj-test-only';
let calls = 0;
let rejectedModel = 0;
const provider = createServer(async (req, res) => {
  assert.equal(req.headers.authorization, 'Bearer ' + key);
  let payload = '';
  for await (const chunk of req) payload += chunk;
  if (JSON.parse(payload).model === 'gpt-4.1-mini') {
    rejectedModel++;
    return res.writeHead(404).end(JSON.stringify({ error: { code: 'model_not_found' } }));
  }
  assert.equal(JSON.parse(payload).model, 'gpt-4.1');
  calls++;
  const usage = { prompt_tokens: 80, completion_tokens: 20, total_tokens: 100 };
  setTimeout(() => res.end(JSON.stringify({ choices: [{ message: { content: 'Hello' } }], usage })), 25);
});
let child,
  port,
  cookie = '';
async function start() {
  // Keep provider substitution in the smoke test, outside the shipped server.
  const mock = 'http://127.0.0.1:' + provider.address().port;
  const bootstrap = `import catalog from './ai-catalog.json' with { type: 'json' };
    import dns from 'node:dns/promises';
    import https from 'node:https';
    import { syncBuiltinESMExports } from 'node:module';
    import { PassThrough, Readable } from 'node:stream';
    const originalLookup = dns.lookup;
    dns.lookup = async (host,options) => host === 'bettergpt-keys.vercel.app' ? [{address:'8.8.8.8',family:4}] : originalLookup(host,options);
    https.request = (url, options, reply) => {
      if (url.hostname !== 'bettergpt-keys.vercel.app' || options.headers.authorization !== 'Bearer sk-milepost-test123') throw Error('Wrong destination');
      const req = new PassThrough();
      let body = '';
      req.on('data',chunk=>body+=chunk);
      req.on('end',()=>{
        const models = url.pathname === '/v1/models';
        if (!models && (url.pathname !== '/v1/chat/completions' || JSON.parse(body).model !== 'codex-auto-review')) throw Error('Unexpected custom request');
        const content = !models && JSON.parse(body).messages[0].content;
        const image = content?.[1]?.image_url?.url;
        if (image === 'data:image/png;base64,AA==') {
          const error = { message: 'Only string message content is supported. Private details' };
          reply(Object.assign(Readable.from([Buffer.from(JSON.stringify({error}))],{objectMode:false}),{statusCode:400,headers:{}}));
          return;
        }
        const data = models ? {data:[{id:'codex-auto-review'}]} : {choices:[{message:{content:image === 'data:image/png;base64,AQ==' ? 'Saw image' : 'Custom reply'}}]};
        reply(Object.assign(Readable.from([Buffer.from(JSON.stringify(data))],{objectMode:false}),{statusCode:200,headers:{}}));
      });
      return req;
    };
    syncBuiltinESMExports();
    catalog.chatgpt.base = ${JSON.stringify(mock)};
    const send = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      if (new URL(url).pathname.endsWith('/models')) {
        const models = [{name:'models/gemini-2.5-flash', supportedGenerationMethods:['generateContent']}];
        return Response.json({models, data: ['gpt-4.1-mini','gpt-4.1','gpt-image-1','claude-sonnet-4-6','deepseek-chat','grok-4'].map(id => ({id}))});
      }
      if (!url.startsWith(${JSON.stringify(mock)} + '/')) throw Error('Unexpected request');
      return send(url, options);
    };
    await import('./server.mjs');`;
  child = spawn(process.execPath, ['--input-type=module', '-e', bootstrap], {
    cwd: '.marketplace-build',
    env: {
      DISFAP_HOSTED: 'true',
      DISFAP_SCREENING_OWNER_DIGEST: ownerDigest,
      DISFAP_SCREENING_FILE: join(dir, 'clip.mp4'),
      DISFAP_PARTNERS: JSON.stringify([
        offer,
        {
          ...stream,
          id: 'test-stream',
          ownerDigest,
          agreement: { ...stream.agreement, expiresAt: new Date(Date.now() + 3600000).toISOString() },
        },
      ]),
      PORT: '0',
      RAILWAY_PUBLIC_DOMAIN: host,
      RAILWAY_VOLUME_MOUNT_PATH: dir,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [msg] = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('server stopped');
    }),
  ]);
  port = Number(String(msg).trim().split(' ').at(-1));
}
async function stop() {
  if (child && child.exitCode === null && !child.signalCode) {
    child.kill();
    await once(child, 'exit');
  }
}
function call(path, body, status = 200, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path: path.startsWith('/') ? path : '/api/local/' + path,
        method: body ? 'POST' : 'GET',
        headers: { host, cookie, origin: 'https://' + host, 'content-type': 'application/json', ...headers },
      },
      async (res) => {
        try {
          let data = '';
          for await (const chunk of res) data += chunk;
          assert.equal(res.statusCode, status, data);
          if (res.headers['set-cookie']) {
            const value = res.headers['set-cookie'][0];
            assert.match(value, /HttpOnly.*Secure/);
            cookie = value.split(';')[0];
          }
          assert(!data.includes(key) && !data.includes(offer.secret));
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      },
    );
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
try {
  const file = join(dir, 'clip.mp4');
  await writeFile(file, '0123456789');
  const test = await screening({ file, db: {}, save: async () => {}, now: () => time });
  await test.start({ id: 'u' });
  time += 3600000;
  assert.equal(test.status({ id: 'other' }).screening.available, true);
  const store = {};
  const local = await screening({ file, ownerDigest, db: store, save: async () => {}, now: () => time });
  await local.manage(owner, publish);
  const missingDigest = await screening({ file, db: store, save: async () => {}, now: () => time });
  assert.equal((await missingDigest.start(renter))[0], 404);
  const [, active] = await local.start(renter);
  assert.equal(active.screening.session.expiresAt, time + 300000);
  await local.manage(owner, { published: false, minutes: 10 });
  assert.deepEqual((await local.start(renter))[1].screening.session, active.screening.session);
  time += 300000;
  assert.equal((await local.start(renter))[0], 404);
  const response = {
    writeHead(status) {
      assert.equal(status, 403);
      return this;
    },
    end() {},
  };
  await local.play(renter, active.screening.session.id, {}, response);
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  await start();
  const account = { email: 'test@example.org', password: 'test-only-password' };
  await call('listings', null, 403, { host: 'other.example' });
  await call('signup', account, 403, { origin: 'https://other.example' });
  const streamPath = '/api/partners/test-stream';
  await call(streamPath + '/manage', publish, 401);
  const startPath = '/api/partners/test-seat/launch';
  const redeemPath = '/api/partners/test-seat/redeem';
  const providerHeaders = { origin: '', cookie: '', authorization: 'Bearer ' + offer.secret };
  assert.deepEqual(await call('me'), { user: null });
  await call('listings', {}, 401);
  await call(startPath, {}, 401);
  await call('/api/streaming/request', { service: 'netflix', requested: true }, 401);
  await call('/api/streaming/start', {}, 401);
  await call('account', null, 401);
  const { user: firstUser } = await call('signup', account);
  const userId = firstUser.id;
  assert.deepEqual(Object.keys(firstUser).sort(), ['email', 'id', 'name']);
  await call('signup', { ...account, email: account.email.toUpperCase() }, 409);
  await call('account/profile', { userId, name: 'Test creator' });
  assert.equal((await call('me')).user.name, 'Test creator');
  const original = cookie;
  cookie = '';
  await call('signin', account);
  let details = await call('account');
  assert.equal(details.sessions.length, 2);
  assert.equal(details.sessions.filter((s) => s.current).length, 1);
  await call('account/revoke', { userId, id: details.sessions.find((s) => !s.current).id });
  assert.equal((await call('me', null, 200, { cookie: original })).user, null);
  const initialCookie = cookie;
  await call(
    'account/password',
    { userId, currentPassword: 'invalid-password', password: 'example-password' },
    401,
  );
  const changed = 'changed-test-password';
  await call('account/password', { userId, currentPassword: account.password, password: changed });
  assert.notEqual(initialCookie, cookie);
  assert.equal((await call('me', null, 200, { cookie: initialCookie })).user, null);
  await call('signin', account, 401);
  const { code: recovery } = await call('account/recovery', { userId, currentPassword: changed });
  assert(recovery.length > 30);
  assert(!(await readFile(join(dir, 'data.json'), 'utf8')).includes(recovery));
  await call('recover', { ...account, code: 'wrong' }, 400);
  await call('recover', { ...account, code: recovery });
  assert.deepEqual(await call('me'), { user: null });
  await call('recover', { ...account, code: recovery }, 400);
  await call('signin', account);
  await call('/api/streaming/request', { service: 'other', requested: true }, 400);
  const interest = { service: 'netflix', requested: true };
  for (let i = 0; i < 2; i++)
    assert.deepEqual((await call('/api/streaming/request', interest)).requested, ['netflix']);
  await call(streamPath + '/launch', {}, 404);
  const inventory = await call(streamPath + '/manage', publish);
  assert.equal(inventory.management[0].linked, true);
  assert(!JSON.stringify(inventory).includes(ownerDigest));
  const managePath = '/api/streaming/manage';
  await call('/api/streaming/start', {}, 404);
  await call(managePath, { ...publish, code: 'wrong' }, 403);
  await call(managePath, { ...publish, minutes: 61 }, 400);
  const linked = await call(managePath, publish);
  assert.equal(linked.owner.linked, true);
  assert(!JSON.stringify(linked).includes(invitation));
  assert(!(await readFile(join(dir, 'data.json'), 'utf8')).includes(invitation));
  const session = (await call('/api/streaming/start', {})).screening.session;
  const video = 'http://127.0.0.1:' + port + '/api/streaming/media/' + session.id;
  const sample = await new Promise((resolve, reject) => {
    request(video, { headers: { host, cookie, range: 'bytes=1-4' } }, (res) => {
      let chunks = '';
      res.on('data', (data) => (chunks += data));
      res.on('end', () => resolve([res.statusCode, chunks]));
    })
      .on('error', reject)
      .end();
  });
  assert.deepEqual(sample, [206, '1234']);
  assert.equal((await call('me')).user.email, account.email);
  await call('/api/partners/unknown/launch', {}, 404);
  const ticket = await call(startPath, {});
  assert.equal(new URL(ticket.url).origin, 'https://provider.example');
  const code = codeOf(ticket);
  await call(redeemPath, { code }, 401, { origin: '' });
  const access = await call(redeemPath, { code }, 200, providerHeaders);
  await call(redeemPath, { code }, 403, providerHeaders);
  assert.equal((await call('/api/partners')).offers[0].expiresAt, access.expiresAt);
  assert.deepEqual(await call('models', { provider: 'chatgpt', apiKey: key }), {
    models: ['gpt-4.1-mini', 'gpt-4.1'],
  });
  await call('models', { provider: 'claude', apiKey: key }, 400);
  const { listing } = await call(
    'listings',
    { name: 'Test', description: 'Test agent', apiKey: key, price: 5, dailyTokens: '200', userTokens: '200' },
    201,
  );
  assert.equal(listing.price, 0);
  assert.equal(listing.model, 'gpt-4.1-mini');
  assert(!JSON.stringify(listing).includes(account.email));
  assert(!(await readFile(join(dir, 'data.json'), 'utf8')).includes(key));
  assert.equal(listing.provider, 'chatgpt');
  const custom = {
    provider: 'custom',
    apiKey: 'sk-milepost-test123',
  };
  assert.deepEqual((await call('models', custom)).models, ['codex-auto-review']);
  const createCustom = { ...custom, name: 'Custom', displayName: ' Studio Labs ', description: 'Test' };
  await call('listings', { ...createCustom, baseUrl: 'https://localhost/v1' }, 400);
  await call('listings', { ...createCustom, model: 'wrong-model' }, 400);
  await call('models', { ...custom, baseUrl: 'https://other.example' }, 400);
  const customListing = (await call('listings', createCustom, 201)).listing;
  assert.equal(customListing.displayName, 'Studio Labs');
  const rename = (displayName, status = 200) =>
    call('account/listing-label', { userId, id: customListing.id, displayName }, status);
  await rename('x'.repeat(41), 400);
  await rename('New studio');
  const publicLabel = async () => (await call('listings')).listings.find(x => x.id === customListing.id).displayName;
  assert.equal(await publicLabel(), 'New studio');
  await rename('');
  assert.equal(await publicLabel(), '');
  assert.equal(customListing.endpointHost, 'bettergpt-keys.vercel.app');
  assert(!JSON.stringify(await call('listings')).includes('/private/v1'));
  assert(!(await readFile(join(dir, 'data.json'), 'utf8')).includes(custom.apiKey));
  await call('chatgpt', { command: 'start' }, 404);
  await call('listings', { name: 'Private', description: 'Only me', provider: 'personal' }, 400);
  for (const provider of ['claude', 'gemini', 'grok', 'deepseek', 'chatgpt']) {
    const apiKey = provider + '-private-key';
    const { listing: agent } = await call(
      'listings',
      {
        name: provider,
        description: 'Demo',
        provider,
        apiKey,
        images: true,
      },
      201,
    );
    assert.equal(agent.provider, provider);
    assert.equal(agent.images, ['gemini', 'grok', 'chatgpt'].includes(provider));
    assert(!JSON.stringify(await call('listings')).includes(apiKey));
    assert(!(await readFile(join(dir, 'data.json'), 'utf8')).includes(apiKey));
  }
  const grokId = (await call('mine')).listings.find((agent) => agent.provider === 'grok').id;
  for (const tool of ['search', 'video']) {
    await call('account/agent-tool', { userId, id: grokId, tool: 'other', enabled: true }, 400);
    await call('account/agent-tool', { userId, id: grokId, tool, enabled: true });
    assert.equal((await call('listings')).listings.find((x) => x.id === grokId)[tool], true);
    await call('account/agent-tool', { userId, id: grokId, tool, enabled: false });
    await call(
      'listings/' + grokId + '/chat',
      { mode: tool, messages: [{ role: 'user', content: 'Test' }] },
      400,
    );
  }
  const imageId = (await call('mine')).listings.find((agent) => agent.provider === 'gemini').id;
  const textAgent = (await call('mine')).listings.find((agent) => agent.provider === 'deepseek');
  await call('account/agent-images', { userId, id: textAgent.id, images: true }, 400);
  for (const images of [false, true]) {
    await call('account/agent-images', { userId, id: imageId, images });
    assert.equal((await call('listings')).listings.find((agent) => agent.id === imageId).images, images);
    if (!images)
      await call(
        'listings/' + imageId + '/chat',
        { mode: 'image', messages: [{ role: 'user', content: 'Test' }] },
        400,
      );
  }
  await call('listings', { name: 'Bad', description: 'Demo', provider: 'other', apiKey: key }, 400);
  assert.equal(listing.owner, 'Test creator');
  const transcript = [{ role: 'user', content: 'Confidential chat sample' }];
  const saved = await call('account/save', { userId, agent: listing.id, messages: transcript });
  const savedId = saved.chats[0].id;
  const history = await call('account/history');
  assert.equal(history.chats[0].title, transcript[0].content);
  assert.equal(history.chats[0].agentId, listing.id);
  assert(!(await readFile(join(dir, 'data.json'), 'utf8')).includes(transcript[0].content));
  const chat = 'listings/' + listing.id + '/chat';
  const input = { messages: [{ role: 'user', content: 'Hi' }] };
  await call(chat, { ...input, mode: 'image' }, 400);
  const setLimits = (dailyTokens, userTokens, expected = 200) =>
    call('account/token-limits', { userId, id: listing.id, dailyTokens, userTokens }, expected);
  const mine = async () => (await call('mine')).listings.find((x) => x.id === listing.id).usage;
  assert.equal((await mine()).limits.daily, 200);
  assert.equal((await call('listings')).listings[0].usage, undefined);
  await setLimits(-1, '', 400);
  await setLimits(1000, 2.5, 400);
  await setLimits(0, '');
  await call(chat, input, 429);
  assert.equal(calls, 0);
  await setLimits(200, 200);
  const attempts = await Promise.allSettled([call(chat, input), call(chat, input)]);
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(attempts.find((x) => x.status === 'rejected').reason.actual, 429);
  assert.equal(calls, 1);
  assert.deepEqual((await mine()).lifetime, { input: 80, output: 20, estimated: 0 });
  await setLimits('', 100);
  await call(chat, input, 429);
  await setLimits(100, '');
  await call(chat, input, 429);
  await setLimits('', '');
  for (let i = 1; i < 20; i++) assert.equal((await call(chat, input)).content, 'Hello');
  await setLimits(2000, 2000);
  assert.equal((await call('listings')).listings[0].tokenBlocked, true);
  await stop();
  await start();
  assert.deepEqual((await call('/api/streaming/status')).requested, ['netflix']);
  assert.deepEqual((await call('/api/streaming/start', {})).screening.session, session);
  assert.deepEqual((await call('/api/streaming/request', { ...interest, requested: false })).requested, []);
  assert.equal((await call('mine')).listings[0].id, listing.id);
  assert.deepEqual((await call('account/chat/' + savedId)).messages, transcript);
  assert.equal((await call('account')).requests, undefined);
  assert.equal((await mine()).daily.output, 400);
  assert.equal((await mine()).daily.input, 1600);
  assert.equal((await mine()).limits.daily, 2000);
  await setLimits('', 2000);
  await call(chat, input, 429);
  const resume = await call(startPath, {});
  assert.deepEqual(await call(redeemPath, { code: codeOf(resume) }, 200, providerHeaders), access);
  await call('logout', {});
  assert.deepEqual(await call('me'), { user: null });
  await call(chat, input, 401);
  const second = await call('signup', { ...account, email: 'second@example.org' });
  const other = { userId: second.user.id };
  await call('account/chat/' + savedId, null, 404);
  assert.deepEqual((await call('account/history')).chats, []);
  await call('account/profile', { userId, name: 'Impersonation' }, 409);
  await call(chat, input, 409, { 'x-disfap-account': userId });
  await call('account/agent-tool', { ...other, id: grokId, tool: 'video', enabled: true }, 404);
  await call('account/agent-images', { ...other, id: imageId, images: false }, 404);
  await call('account/token-limits', { ...other, id: listing.id, dailyTokens: '', userTokens: '' }, 404);
  assert.equal((await call('listings')).listings[0].tokenBlocked, false);
  await call('account/listing-label', { ...other, id: listing.id, displayName: 'Other' }, 404);
  await call('account/remove-agent', { ...other, id: listing.id }, 404);
  assert.deepEqual((await call('account')).chats, []);
  await call(chat, input);
  assert.equal(calls, 21);
  assert.equal(rejectedModel, 1);
  assert.equal((await call('listings')).listings[0].model, 'gpt-4.1');
  await call(streamPath + '/manage', publish, 403);
  assert.deepEqual((await call('/api/partners')).management, []);
  const streamTicket = await call(streamPath + '/launch', {});
  const before = Date.now();
  const grant = await call(streamPath + '/redeem', { code: codeOf(streamTicket) }, 200, providerHeaders);
  assert(grant.expiresAt >= before + 300000 && grant.expiresAt <= Date.now() + 300000);
  await call(managePath, publish, 403);
  assert.equal((await call('/api/streaming/status')).owner, null);
  await call('/api/streaming/start', {}, 409);
  assert.equal((await call('/api/streaming/status')).screening.session, null);
  await new Promise((resolve, reject) =>
    request(
      { hostname: '127.0.0.1', port, path: '/api/streaming/media/' + session.id, headers: { host, cookie } },
      (res) => {
        res.resume();
        if (res.statusCode === 403) resolve();
        else reject(Error('Media leaked'));
      },
    )
      .on('error', reject)
      .end(),
  );
  await call(startPath, {}, 409);
  assert.equal((await call('/api/partners')).offers[0].available, false);
  const customChat = 'listings/' + customListing.id + '/chat';
  const photo = (data) => ({ messages: [{ role: 'user', content: 'Read', images: ['data:image/png;base64,' + data] }] });
  assert.equal((await call(customChat, photo('AQ=='))).content, 'Saw image');
  const rejection = await call(customChat, photo('AA=='), 502);
  assert.match(rejection.error, /cannot read images/);
  assert.doesNotMatch(rejection.error, /Private details/);
  // One account and one listing can both exceed the former hosted request caps.
  for (let i = 0; i < 51; i++) assert.equal((await call(customChat, input)).content, 'Custom reply');
  await call('account/delete', { ...other, currentPassword: account.password, confirm: 'DELETE' });
  assert.deepEqual(await call('me'), { user: null });
  await call('signin', account);
  await call('account/forget', { userId, id: savedId });
  await call('account/chat/' + savedId, null, 404);
  assert.deepEqual((await call('account/history')).chats, []);
  await call('account/remove-agent', { userId, id: listing.id });
  await call(chat, input, 404);
  await call('account/delete', { userId, currentPassword: account.password, confirm: 'DELETE' });
  assert.deepEqual((await call('listings')).listings, []);
  assert.equal(JSON.parse(await readFile(join(dir, 'data.json'), 'utf8')).users.length, 0);
  console.log('Marketplace smoke test passed');
} finally {
  await stop();
  provider.close();
  await rm(dir, { recursive: true, force: true });
}
