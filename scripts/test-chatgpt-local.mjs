// End-to-end loopback test. The only network requests allowed are to this process.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

const dir = await mkdtemp(join(tmpdir(), 'private-chat-'));
const { publicKey, privateKey } = await generateKeyPair('RS256');
const issuer = 'https://auth.openai.com';
const remote = globalThis.fetch;
let params;
globalThis.fetch = async (url, options) => {
  if (String(url) === issuer + '/.well-known/jwks.json')
    return Response.json({ keys: [await exportJWK(publicKey)] });
  if (url === issuer + '/api/accounts/oauth/token') {
    const form = options.body;
    assert.equal(form.get('client_id'), 'client-test');
    assert.equal(
      createHash('sha256').update(form.get('code_verifier')).digest('base64url'),
      params.get('code_challenge'),
    );
    const id = await new SignJWT({ nonce: params.get('nonce'), email: 'test@example.org' })
      .setProtectedHeader({ alg: 'RS256' })
      .setAudience('client-test')
      .setIssuer(issuer)
      .setSubject('test')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    return Response.json({
      access_token: 'private-sample-token',
      expires_in: 600,
      scope: form.get('code') === 'denied' ? 'openid' : 'openid chatgpt.tokens.use.direct',
      id_token: id,
    });
  }
  assert.equal(options.headers.authorization, 'Bearer private-sample-token');
  if (url === 'https://api.openai.com/v1/models')
    return Response.json({ models: [{ slug: 'model-test', visibility: 'list' }] });
  assert.equal(url, 'https://api.openai.com/v1/responses');
  const body = JSON.parse(options.body);
  assert.equal(body.model, 'model-test');
  assert.equal(body.store, false);
  assert.equal(body.input[0].content, 'Hello');
  return new Response(
    'data: {"type":"response.output_text.delta","delta":"Hi"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":42,"output_tokens":8}}}\n\n',
  );
};
Object.assign(process.env, {
  PORT: '0',
  DISFAP_LOCAL_DATA_DIR: dir,
  DISFAP_INTEGRATED: 'true',
  DISFAP_HOSTED: 'false',
});
const { server } = await import('./local-app.mjs');
if (!server.listening) await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let cookie = '';
async function call(path, body, status = 200) {
  const response = await remote(origin + '/api/local/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const value = await response.json();
  assert.equal(response.status, status, JSON.stringify(value));
  const set = response.headers.get('set-cookie');
  if (set) cookie += (cookie ? '; ' : '') + set.split(';')[0];
  assert(!JSON.stringify(value).includes('private-sample-token'));
  return value;
}
try {
  const signup = (email) => call('signup', { email, password: 'test-only-password' });
  await signup('test@example.org');
  const agent = {
    provider: 'personal',
    name: 'Private',
    dailyTokens: 500,
    description: 'Be concise',
  };
  const command = (command) => call('chatgpt', { command });
  await call('listings', agent, 403);
  for (const code of ['denied', 'approved']) {
    params = new URL((await command('start')).url).searchParams;
    const redirect = params.get('redirect_uri');
    assert.equal(redirect, origin + '/auth/callback');
    const url = redirect + '?code=' + code + '&client_id=client-test&state=' + params.get('state');
    assert.equal((await remote(url + 'wrong')).status, 400);
    assert.equal((await remote(url)).status, code === 'approved' ? 200 : 400);
    assert.equal((await remote(url)).status, 400);
  }
  assert.equal((await call('chatgpt')).status, 'approved');
  await call('listings', agent, 403);
  const sessionOnly = cookie;
  assert.equal((await command('create')).status, 'ready');
  const { listing } = await call('listings', agent, 201);
  assert.deepEqual((await call('listings')).listings, []);
  assert.equal((await call('mine')).listings[0].id, listing.id);
  const chat = 'listings/' + listing.id + '/chat';
  const prompt = { messages: [{ role: 'user', content: 'Hello' }] };
  assert.equal((await call(chat, prompt)).content, 'Hi');
  const streamed = await remote(origin + '/api/local/' + chat, {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ ...prompt, stream: true }),
  });
  assert.deepEqual(
    (await streamed.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line)),
    [{ text: 'Hi' }, { done: true }],
  );
  assert.deepEqual((await call('mine')).listings[0].usage.lifetime, { input: 84, output: 16, estimated: 0 });
  const owner = cookie;
  cookie = sessionOnly;
  await call(chat, prompt, 403);
  cookie = '';
  await signup('other@example.org');
  await call(chat, prompt, 404);
  cookie = owner;
  await command('disconnect');
  await call(chat, prompt, 403);
  const saved = await readFile(join(dir, 'data.json'), 'utf8');
  assert(!saved.includes('private-sample-token'));
  assert(!saved.includes(owner.split('disfap_chat=')[1]));
  console.log('Private ChatGPT integration passed');
} finally {
  server.close();
  globalThis.fetch = remote;
  await rm(dir, { recursive: true, force: true });
}
