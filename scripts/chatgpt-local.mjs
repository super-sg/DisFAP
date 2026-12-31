import { providerRejection } from './agent-chat.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const scope = 'chatgpt.tokens.use.direct';
const digest = (value) => createHash('sha256').update(value).digest('base64url');
const cookieHash = (req) => digest(req.headers.cookie?.match(/(?:^|;\s*)disfap_chat=([\w-]+)/)?.[1] || '');
const random = () => randomBytes(32).toString('base64url');
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'));

async function json(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('ChatGPT request failed');
  return response.json();
}

// The local account session is the capability. Never serialize a grant into account data.
export function chatGPTLocal(port, db, save) {
  const redirect = 'http://127.0.0.1:' + port + '/auth/callback';
  const grants = new Map();
  function prune() {
    for (const [session, grant] of grants) {
      if (grant.until <= Date.now() || session.exp <= Date.now() || !db.sessions.includes(session))
        grants.delete(session);
    }
  }
  setInterval(prune, 30000).unref();

  async function action(session, user, command, req, res) {
    prune();
    let grant = grants.get(session);
    function cookie(value) {
      res.setHeader(
        'Set-Cookie',
        'disfap_chat=' +
          value +
          '; HttpOnly; SameSite=Strict; Path=/api/local' +
          (value ? '' : '; Max-Age=0'),
      );
    }
    if (command === 'disconnect') {
      grants.delete(session);
      cookie('');
      return { status: 'disconnected' };
    }
    if (command === 'start') {
      user.chatHost ??= 'urn:uuid:' + randomUUID();
      await save();
      grant = {
        state: random(),
        nonce: random(),
        verifier: random(),
        until: Date.now() + 300000,
        status: 'waiting',
        client: user.chatClient,
      };
      grants.set(session, grant);
      const params = new URLSearchParams({
        client_id: grant.client || 'dynamic_agent_client',
        ...(!grant.client && { agent_name_hint: 'SDBX' }),
        ext_agent_host_id: user.chatHost,
        response_type: 'code',
        redirect_uri: redirect,
        scope: 'openid profile email resource.invoke ' + scope,
        ...(grant.client && { prompt: 'consent' }),
        resource,
        state: grant.state,
        nonce: grant.nonce,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(grant.verifier).digest('base64url'),
      });
      return { status: grant.status, url: issuer + '/api/accounts/authorize?' + params };
    }
    if (command === 'create' && grant?.status === 'approved') {
      const value = random();
      grant.digest = digest(value);
      grant.status = 'ready';
      cookie(value);
    } else if (grant?.status === 'ready' && grant.digest !== cookieHash(req)) {
      return { status: 'disconnected' };
    }
    grant = grants.get(session);
    return grant
      ? { status: grant.status, models: grant.models, email: grant.email, until: grant.until }
      : { status: 'disconnected' };
  }

  async function callback(params) {
    prune();
    const entry = [...grants].find(([, g]) => g.status === 'waiting' && g.state === params.get('state'));
    if (!entry || params.getAll('state').length !== 1) return false;
    const [session, grant] = entry;
    grant.status = 'checking';
    try {
      const client = params.get('client_id') || grant.client;
      if (
        !client ||
        client === 'dynamic_agent_client' ||
        (grant.client && grant.client !== client) ||
        params.getAll('client_id').length > 1 ||
        params.has('error') ||
        (params.has('iss') && params.get('iss') !== issuer) ||
        params.getAll('code').length !== 1
      )
        throw Error();
      const data = await json(issuer + '/api/accounts/oauth/token', {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: client,
          code: params.get('code'),
          redirect_uri: redirect,
          resource,
          code_verifier: grant.verifier,
        }),
      });
      const { payload } = await jwtVerify(data.id_token, keys, {
        issuer,
        audience: client,
        algorithms: ['RS256'],
        requiredClaims: ['sub', 'exp', 'iat'],
      });
      if (
        payload.nonce !== grant.nonce ||
        !payload.sub ||
        ((payload.azp !== undefined || (Array.isArray(payload.aud) && payload.aud.length > 1)) &&
          payload.azp !== client)
      )
        throw Error();
      const user = db.users.find((u) => u.id === session.user);
      if (!user || grants.get(session) !== grant || !db.sessions.includes(session)) throw Error();
      user.chatClient = client;
      await save();
      if (
        !data.scope?.split(/\s+/).includes(scope) ||
        !data.access_token ||
        !Number.isFinite(data.expires_in) ||
        data.expires_in <= 30
      )
        throw Error();
      const until = Date.now() + (data.expires_in - 30) * 1000;
      const result = await json(resource + '/models', {
        headers: { authorization: 'Bearer ' + data.access_token },
      });
      const models = result.models.filter(
        (m) => m.visibility === 'list' && typeof m.slug === 'string' && m.slug,
      );
      prune();
      if (!models.length || grants.get(session) !== grant) throw Error();
      grants.set(session, {
        status: 'approved',
        token: data.access_token,
        until,
        email: payload.email,
        models: models.map((m) => m.slug),
      });
      return true;
    } catch {
      grant.status = 'failed';
      return false;
    }
  }

  function access(session, req) {
    prune();
    const grant = grants.get(session);
    if (grant?.status === 'ready' && grant.digest === cookieHash(req))
      return { token: grant.token, models: grant.models };
    throw Object.assign(Error('Connect ChatGPT in My agents and create a session token.'), {
      status: 403,
    });
  }
  return { action, callback, access };
}

export async function personalChat(plan, token, signal, emit) {
  const [system, ...input] = plan.body.messages;
  const response = await fetch(resource + '/responses', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      accept: 'text/event-stream',
    },
    body: JSON.stringify({
      model: plan.body.model,
      ...(plan.outputLimit && { max_output_tokens: plan.outputLimit }),
      instructions: system.content,
      input,
      store: false,
      stream: true,
    }),
  });
  if (!response.ok) return providerRejection(response, plan);
  let pending = '',
    content = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const event = JSON.parse(line.slice(5));
      if (event.response?.usage) plan.usage = event.response.usage;
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
        content += event.delta;
        if (plan.stream) emit(event.delta);
      }
      if (event.type === 'response.completed' && content) return plan.stream ? { done: true } : { content };
      if (['error', 'response.failed', 'response.incomplete'].includes(event.type)) throw Error();
    }
  }
  throw Error('Incomplete reply');
}
