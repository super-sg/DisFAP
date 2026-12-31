import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

// The critical cross-service contract: mint in the API, verify in the BROKER.
import { verifyConnectToken, type Keyring } from '@disfap/broker/src/session-token.js';
import { InMemoryNonceStore } from '@disfap/broker/src/nonce-store.js';

import { createSession, type CreateSessionDeps, type SessionPool } from '../src/sessions/create-session.js';
import { issueConnectHandle } from '../src/sessions/connect-handle.js';
import { buildApp } from '../src/app.js';
import type { ApiServices } from '../src/http/contracts.js';
import type { PreBootCredential } from '../src/cloud/disk-injector.js';
import type { SessionRepo, SessionRecord, CreateSessionData, SessionPatch, TemplateRepo, TemplateRecord, EventRecorder, AuditRecorder, CallerPrincipal, InstanceRepo } from '../src/ports.js';
import type { QuotaStore } from '../src/billing/quota.js';
import { VaultCredentialIssuer } from '../src/credentials/credential-issuer.js';
import { FakeVaultClient } from '../src/vault/vault-client.js';
import { InMemoryWrapTokenCache } from '../src/vault/wrap-token-cache.js';
import { VaultCredentialProvider } from '../src/integration/vault-credential-provider.js';
import { FakeCloudProvider } from '../src/cloud/provider.js';

const FIXED = new Date('2026-07-22T12:00:00Z');
const NOW_S = Math.floor(FIXED.getTime() / 1000);

function keyring(): Keyring {
  return { keys: new Map([['k_cur', randomBytes(32)]]), signingKid: 'k_cur' };
}

/** The capability's connection id — the wrap cache's key beside the session id. */
function jtiOf(token: string): string {
  const payload = JSON.parse(Buffer.from(token.split('.')[2]!, 'base64url').toString('utf8')) as { jti: string };
  return payload.jti;
}

class InMemorySessionRepo implements SessionRepo {
  private seq = 0;
  readonly rows = new Map<string, SessionRecord>();
  async create(data: CreateSessionData): Promise<SessionRecord> {
    const id = `ses_${++this.seq}`;
    const row: SessionRecord = {
      id,
      orgId: data.orgId,
      userId: data.userId,
      templateId: data.templateId,
      instanceId: null,
      licenseId: data.licenseId ?? null,
      state: data.state,
      requestedAt: FIXED,
      readyAt: null,
      firstPixelAt: null,
      connectedAt: null,
      disconnectedAt: null,
      disconnectDeadlineAt: null,
      endedAt: null,
      endReason: null,
      billableSeconds: null,
      vaultCredPath: null,
      clientIp: data.clientIp ?? null,
      clientUa: data.clientUa ?? null,
    };
    this.rows.set(id, row);
    return { ...row };
  }
  async update(id: string, patch: SessionPatch): Promise<SessionRecord> {
    const row = this.rows.get(id);
    if (!row) throw new Error('no such session');
    Object.assign(row, patch);
    return { ...row };
  }
  async findById(id: string): Promise<SessionRecord | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }
  async hasActiveForLicense(licenseId: string): Promise<boolean> {
    for (const row of this.rows.values()) {
      if (row.licenseId === licenseId && row.state !== 'ended' && row.state !== 'failed') return true;
    }
    return false;
  }
}

const template: TemplateRecord = {
  id: 'tpl_1',
  orgId: 'org_1',
  os: 'windows',
  connectionProtocol: 'rdp',
  guacParams: { width: 1920, height: 1080, dpi: 96 },
  idleTimeoutS: 900,
  maxSessionS: 28800,
  recordingEnabled: false,
  gpu: false,
  active: true,
};

const templates: TemplateRepo = {
  findActiveById: async (id) => (id === template.id ? template : null),
};

const quota: QuotaStore = {
  countActiveSessions: async () => 0,
  getLimits: async () => ({ maxConcurrent: 5, includedSeatSeconds: 1_000_000, overagePriceCents: 10 }),
  getUsedSeatSecondsThisPeriod: async () => 0,
};

function fakePool(): SessionPool {
  return {
    claim: async (templateId, sessionId) => ({
      coldLaunched: true,
      instance: {
        id: 'pi_1',
        cloudInstanceId: 'i-fake-1',
        templateId,
        region: 'us-east-1',
        az: 'us-east-1a',
        privateIp: '10.0.0.7',
        state: 'provisioning',
        expiresAt: new Date('2026-07-22T20:00:00Z'),
        hourlyCostUsd: 0.0168,
      },
    }),
  };
}

const events: EventRecorder = { record: async () => undefined };
const audit: AuditRecorder = { record: async () => undefined };

const principal: CallerPrincipal = { userId: 'usr_1', orgId: 'org_1', role: 'member' };

function buildDeps(
  kr: Keyring,
  vault: FakeVaultClient,
  wrapCache: InMemoryWrapTokenCache,
  extra: Partial<CreateSessionDeps> = {},
): CreateSessionDeps {
  return {
    sessions: new InMemorySessionRepo(),
    templates,
    quota,
    pool: fakePool(),
    credentialIssuer: new VaultCredentialIssuer(vault),
    wrapCache,
    events,
    audit,
    keyring: kr,
    config: { brokerUrl: 'wss://broker.test/tunnel', connectTokenTtlS: 60, credentialTtlS: 900 },
    now: () => FIXED,
    ...extra,
  };
}

describe('createSession', () => {
  it('stages custom app launch metadata server-side for production guest provisioning', async () => {
    const vault = new FakeVaultClient(() => FIXED.getTime());
    const result = await createSession(
      principal,
      {
        templateId: 'tpl_1',
        applicationProfile: 'web-browser',
        applicationUrl: 'https://research.example/app',
      },
      buildDeps(keyring(), vault, new InMemoryWrapTokenCache(() => FIXED.getTime())),
    );

    const staged = await vault.read(`sessions/${result.sessionId}/rdp`);
    if (!staged) throw new Error('expected the custom-app credential to be staged in Vault');
    expect(staged).toMatchObject({
      username: 'dfap-admin',
      app_profile: 'web-browser',
      app_url: 'https://research.example/app',
    });
    expect(typeof staged.password).toBe('string');
    expect(staged.password).not.toBe('');
    expect(JSON.stringify(result)).not.toContain('research.example');
  });

  it('mints a DFAP1 token the broker verifier accepts (cross-service contract)', async () => {
    const kr = keyring();
    const vault = new FakeVaultClient(() => FIXED.getTime());
    const wrapCache = new InMemoryWrapTokenCache(() => FIXED.getTime());
    const deps = buildDeps(kr, vault, wrapCache);

    const result = await createSession(principal, { templateId: 'tpl_1', clientIp: '203.0.113.9', clientUa: 'Mozilla/5.0' }, deps);

    expect(result.brokerUrl).toBe('wss://broker.test/tunnel');
    expect(result.sessionId).toMatch(/^ses_/);

    // THE contract check: the broker verifies our token with its own code.
    const verified = await verifyConnectToken(result.token, kr, new InMemoryNonceStore(), { now: NOW_S + 1 });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.payload).toMatchObject({
        sid: result.sessionId,
        sub: 'usr_1',
        org: 'org_1',
        aud: 'broker',
        scp: ['connect'],
      });
    }
  });

  it('produces a token that names a session and nothing else — no host/credential', async () => {
    const kr = keyring();
    const vault = new FakeVaultClient(() => FIXED.getTime());
    const deps = buildDeps(kr, vault, new InMemoryWrapTokenCache(() => FIXED.getTime()));
    const result = await createSession(principal, { templateId: 'tpl_1' }, deps);

    const payloadB64 = result.token.split('.')[2]!;
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
    const flat = JSON.stringify(payload).toLowerCase();
    for (const banned of ['host', 'password', 'username', 'port', 'rdp', '10.0.0']) {
      expect(flat).not.toContain(banned);
    }
  });

  it('closes the credential loop: the staged wrap token unwraps once to the VM credential', async () => {
    const kr = keyring();
    const vault = new FakeVaultClient(() => FIXED.getTime());
    const wrapCache = new InMemoryWrapTokenCache(() => FIXED.getTime());
    const deps = buildDeps(kr, vault, wrapCache);

    const result = await createSession(principal, { templateId: 'tpl_1' }, deps);

    // Resolver hands the broker the wrap token bound to this capability's jti.
    const wrapToken = wrapCache.take(result.sessionId, jtiOf(result.token));
    expect(wrapToken).toBeTruthy();
    const provider = new VaultCredentialProvider(vault);
    const cred = await provider.fetch(result.sessionId, wrapToken!);
    expect(cred.username).toBe('dfap-admin'); // windows template
    expect(cred.password).toBeTruthy();
    // Read-once: a second unwrap fails.
    await expect(provider.fetch(result.sessionId, wrapToken!)).rejects.toBeTruthy();
  });

  it('rejects a template from another org', async () => {
    const kr = keyring();
    const deps = buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()));
    await expect(
      createSession({ ...principal, orgId: 'org_other' }, { templateId: 'tpl_1' }, deps),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('allows a cross-org template ONLY when a validated marketplace grant authorizes it', async () => {
    const kr = keyring();
    const isLicensedTo = vi.fn(async () => true);
    const deps = buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()), {
      templateGrants: { isLicensedTo },
    });

    const result = await createSession(
      { ...principal, orgId: 'org_other' },
      { templateId: 'tpl_1', templateGrant: { licenseId: 'lic_1' } },
      deps,
    );

    expect(result.sessionId).toMatch(/^ses_/);
    // The grant is checked against the DATA, not merely for presence.
    expect(isLicensedTo).toHaveBeenCalledWith('lic_1', 'usr_1', 'tpl_1');
  });

  it('denies a cross-org template when the grant does not validate against the store', async () => {
    const kr = keyring();
    const deps = buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()), {
      templateGrants: { isLicensedTo: async () => false },
    });
    await expect(
      createSession(
        { ...principal, orgId: 'org_other' },
        { templateId: 'tpl_1', templateGrant: { licenseId: 'lic_1' } },
        deps,
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('persists the marketplace license link on the session row (durable recovery)', async () => {
    const kr = keyring();
    const deps = buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()));

    const result = await createSession(principal, { templateId: 'tpl_1', licenseId: 'lic_42' }, deps);

    const repo = deps.sessions as InMemorySessionRepo;
    expect(repo.rows.get(result.sessionId)?.licenseId).toBe('lic_42');
  });

  it('terminates the launched VM when a later step fails (compensation)', async () => {
    const kr = keyring();
    const cloud = new FakeCloudProvider();
    const terminate = vi.spyOn(cloud, 'terminateInstance');
    const markState = vi.fn(async () => undefined);
    const issuer = new VaultCredentialIssuer(new FakeVaultClient(() => FIXED.getTime()));
    vi.spyOn(issuer, 'issue').mockRejectedValue(new Error('vault down'));
    const deps = buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()), {
      credentialIssuer: issuer,
      cloud,
      instances: { findById: async () => null, markState } as unknown as InstanceRepo,
    });

    await expect(createSession(principal, { templateId: 'tpl_1' }, deps)).rejects.toThrow('vault down');

    // The VM that was already launched is torn down, and the pool row is marked.
    expect(terminate).toHaveBeenCalledWith('i-fake-1');
    expect(markState).toHaveBeenCalledWith('pi_1', 'terminated', expect.any(Date));
  });

  it('defers readiness: stays allocating, and a fresh handle can be issued after a long boot', async () => {
    const kr = keyring();
    const vault = new FakeVaultClient(() => FIXED.getTime());
    let clock = FIXED.getTime();
    const wrapCache = new InMemoryWrapTokenCache(() => clock);
    const deps = buildDeps(kr, vault, wrapCache, { deferReadiness: true });

    const result = await createSession(principal, { templateId: 'tpl_1' }, deps);

    const repo = deps.sessions as InMemorySessionRepo;
    const row = repo.rows.get(result.sessionId)!;
    // NOT ready — a real VM is not usable the instant RunInstances returns.
    expect(row.state).toBe('allocating');
    expect(row.instanceId).toBe('pi_1');
    expect(row.vaultCredPath).toContain(result.sessionId);

    // The initial capability is deliberately short-lived: five minutes later
    // its wrap handle is gone. Recovery is to ask for a fresh one, which Vault
    // derives from the persisted secret — not to keep a long-lived handle
    // around. This is the reconnection contract.
    clock = FIXED.getTime() + 5 * 60_000;
    expect(wrapCache.take(result.sessionId, jtiOf(result.token))).toBeNull();

    repo.rows.get(result.sessionId)!.state = 'ready';
    const fresh = await issueConnectHandle(row, {
      credentialIssuer: deps.credentialIssuer,
      wrapCache,
      keyring: kr,
      brokerUrl: deps.config.brokerUrl,
      connectTokenTtlS: deps.config.connectTokenTtlS,
      credentialTtlS: deps.config.credentialTtlS,
      now: () => new Date(clock),
    });
    expect(fresh).toBeTruthy();
    expect(wrapCache.take(result.sessionId, jtiOf(fresh!.token))).toBeTruthy();
  });

  it('marks a generated base-workspace credential demo-only for the injector', async () => {
    const kr = keyring();
    const seen: PreBootCredential[] = [];
    const pool: SessionPool = {
      claim: async (templateId, _sessionId, preBoot) => {
        if (preBoot) seen.push(preBoot);
        return {
          coldLaunched: true,
          instance: {
            id: 'pi_1',
            cloudInstanceId: 'i-fake-1',
            templateId,
            region: 'us-east-1',
            az: 'us-east-1a',
            privateIp: '10.0.0.7',
            state: 'provisioning',
            expiresAt: new Date('2026-07-22T20:00:00Z'),
            hourlyCostUsd: 0.0168,
          },
        };
      },
    };
    const deps = buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()), { pool });

    await createSession(principal, { templateId: 'tpl_1' }, deps);

    expect(seen[0]?.demoOnly).toBe(true);
  });

  it('does NOT mark a marketplace credential demo-only unless the listing declares it', async () => {
    const kr = keyring();
    const seen: PreBootCredential[] = [];
    const pool: SessionPool = {
      claim: async (templateId, _sessionId, preBoot) => {
        if (preBoot) seen.push(preBoot);
        return {
          coldLaunched: true,
          instance: {
            id: 'pi_1',
            cloudInstanceId: 'i-fake-1',
            templateId,
            region: 'us-east-1',
            az: 'us-east-1a',
            privateIp: '10.0.0.7',
            state: 'provisioning',
            expiresAt: new Date('2026-07-22T20:00:00Z'),
            hourlyCostUsd: 0.0168,
          },
        };
      },
    };
    const credential = { username: 'licensed-user', password: 'reusable-pass' };

    // No explicit declaration → the evaluation injector must refuse it.
    await createSession(principal, { templateId: 'tpl_1', credential }, buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()), { pool }));
    expect(seen[0]?.demoOnly).toBe(false);

    // Explicit declaration → it may be installed on the disposable demo VM.
    await createSession(principal, { templateId: 'tpl_1', credential, demoOnly: true }, buildDeps(kr, new FakeVaultClient(() => FIXED.getTime()), new InMemoryWrapTokenCache(() => FIXED.getTime()), { pool }));
    expect(seen[1]?.demoOnly).toBe(true);
  });

  it('revokes a staged credential and drops its handle when a later step fails after issuance', async () => {
    const kr = keyring();
    const vault = new FakeVaultClient(() => FIXED.getTime());
    const wrapCache = new InMemoryWrapTokenCache(() => FIXED.getTime());
    const deps = buildDeps(kr, vault, wrapCache, {
      events: {
        record: async (_sid, state) => {
          // The credential is already staged by the time the ready event fires.
          if (state === 'ready') throw new Error('event store down');
        },
      },
    });

    let issuedFor: string | undefined;
    const issue = deps.credentialIssuer.issue.bind(deps.credentialIssuer);
    vi.spyOn(deps.credentialIssuer, 'issue').mockImplementation(async (sid, credential, ttl) => {
      issuedFor = sid;
      return issue(sid, credential, ttl);
    });

    await expect(createSession(principal, { templateId: 'tpl_1' }, deps)).rejects.toThrow('event store down');

    expect(issuedFor).toBeTruthy();
    // `failed` is terminal, so no reaper will revisit this row: compensation
    // must destroy the secret now rather than leave it in Vault forever.
    await expect(vault.read(`sessions/${issuedFor}/rdp`)).resolves.toBeNull();
    expect(wrapCache.size()).toBe(0);
    expect((deps.sessions as InMemorySessionRepo).rows.get(issuedFor!)?.state).toBe('failed');
  });

  it('mints a native AI page capability and hands the guest a fragment URL', async () => {
    const kr = keyring();
    const vault = new FakeVaultClient(() => FIXED.getTime());
    const deps = buildDeps(kr, vault, new InMemoryWrapTokenCache(() => FIXED.getTime()), {
      config: {
        brokerUrl: 'wss://broker.test/tunnel',
        connectTokenTtlS: 60,
        credentialTtlS: 900,
        publicBaseUrl: 'https://app.example/base',
        aiTokenTtlS: 3600,
      },
    });

    const result = await createSession(
      principal,
      { templateId: 'tpl_1', licenseId: 'lic_ai', aiNative: { provider: 'chatgpt' } },
      deps,
    );

    const row = (deps.sessions as InMemorySessionRepo).rows.get(result.sessionId)!;
    expect(row.aiTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.aiTokenExpiresAt?.getTime()).toBe(FIXED.getTime() + 3600_000);

    const staged = await vault.read(`sessions/${result.sessionId}/rdp`);
    expect(staged).toMatchObject({ app_profile: 'web-browser' });
    const appUrl = String((staged as { app_url?: unknown }).app_url);
    expect(appUrl).toMatch(/^https:\/\/app\.example\/base\/ai\.html#t=/);
    const raw = appUrl.split('#t=')[1]!;
    expect(createHash('sha256').update(raw).digest('hex')).toBe(row.aiTokenHash);
    // The renter's authenticated API response carries the capability so the
    // in-app chat can use it; only the hash is persisted on the session row.
    expect(result.aiPageToken).toBe(raw);
    expect(JSON.stringify(row)).not.toContain(raw);
  });
});

describe('session credential HTTP contract', () => {
  it('POST /sessions returns a redeemable capability; GET reissues one — with no secret or wrap token in either response', async () => {
    const kr = keyring();
    const vault = new FakeVaultClient(() => FIXED.getTime());
    const wrapCache = new InMemoryWrapTokenCache(() => FIXED.getTime());
    const deps = buildDeps(kr, vault, wrapCache);

    const services = {
      authenticator: { authenticate: async () => principal },
      createSession: (caller: CallerPrincipal, input: { templateId: string }) => createSession(caller, input, deps),
      getSession: (sid: string) => deps.sessions.findById(sid),
      issueConnectHandle: (row: SessionRecord) =>
        issueConnectHandle(row, {
          credentialIssuer: deps.credentialIssuer,
          wrapCache,
          keyring: kr,
          brokerUrl: deps.config.brokerUrl,
          connectTokenTtlS: deps.config.connectTokenTtlS,
          credentialTtlS: deps.config.credentialTtlS,
          now: () => FIXED,
        }),
      endSession: async () => {
        throw new Error('unused');
      },
      handleWebhook: async () => ({ received: true, duplicate: false, type: 'noop' as const }),
    } as unknown as ApiServices;
    const app = buildApp(services, { rateLimits: false });

    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/sessions',
        payload: { templateId: 'tpl_1' },
      });
      expect(created.statusCode).toBe(201);
      const body = created.json() as { sessionId: string; token: string };
      const wire = JSON.stringify(body);
      // The browser gets the opaque capability only.
      expect(wire).toMatch(/^\{.*DFAP1\./);
      expect(wire).not.toMatch(/password|username|private_key|dfap-admin|S3cret|s\.fake\./);

      // 1. The INITIAL POST capability redeems to the actual stored credential.
      const provider = new VaultCredentialProvider(vault);
      const firstWrap = wrapCache.take(body.sessionId, jtiOf(body.token));
      expect(firstWrap).toBeTruthy();
      const first = await provider.fetch(body.sessionId, firstWrap!);
      expect(first.username).toBe('dfap-admin');
      expect(first.password).toBeTruthy();
      await expect(provider.fetch(body.sessionId, firstWrap!)).rejects.toBeTruthy();

      // 2. A subsequent authorized read mints a fresh, independently usable handle.
      const read = await app.inject({ method: 'GET', url: `/api/sessions/${body.sessionId}` });
      expect(read.statusCode).toBe(200);
      const view = read.json() as { connect?: { token?: string } };
      expect(view.connect?.token).toMatch(/^DFAP1\./);
      expect(JSON.stringify(view)).not.toMatch(/password|username|private_key|s\.fake\./);

      const secondWrap = wrapCache.take(body.sessionId, jtiOf(view.connect!.token!));
      expect(secondWrap).toBeTruthy();
      await expect(provider.fetch(body.sessionId, secondWrap!)).resolves.toMatchObject({ username: 'dfap-admin' });
    } finally {
      await app.close();
    }
  });
});
