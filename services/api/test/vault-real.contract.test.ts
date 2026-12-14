/**
 * REAL Vault contract test — gated, never run by default.
 *
 * Fake/mock tests cannot prove that the KV v2 + response-wrapping semantics we
 * depend on are the ones Vault actually implements. This file runs the exact
 * production operations against a DISPOSABLE Vault development server:
 *
 *   DFAP_VAULT_CONTRACT_ADDR=http://127.0.0.1:18200 \
 *   DFAP_VAULT_CONTRACT_TOKEN=<throwaway-dev-root-token> \
 *   npx vitest run test/vault-real.contract.test.ts
 *
 * Local dev server (in-memory storage, localhost only):
 *   vault server -dev -dev-listen-address=127.0.0.1:18200 \
 *     -dev-root-token-id=<throwaway-token>
 *
 * Prefer running the test with a token carrying `deploy/vault/policies/api.hcl`
 * (not root) so the least-privilege policy is exercised too.
 *
 * Never point this at an existing/production Vault. The test writes only under
 * a random `sessions/contract-*` path and deletes it afterwards.
 */

import { randomBytes } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { HttpVaultClient, WrapTokenConsumedError } from '../src/vault/vault-client.js';
import { VaultCredentialIssuer } from '../src/credentials/credential-issuer.js';
import { InMemoryWrapTokenCache } from '../src/vault/wrap-token-cache.js';
import { VaultCredentialProvider } from '../src/integration/vault-credential-provider.js';
import { createSession, type CreateSessionDeps, type CreateSessionInput } from '../src/sessions/create-session.js';
import { issueConnectHandle } from '../src/sessions/connect-handle.js';
import { buildApp } from '../src/app.js';
import type { ApiServices } from '../src/http/contracts.js';
import type { CallerPrincipal, SessionRecord, SessionRepo } from '../src/ports.js';
import type { Keyring } from '@disfap/broker/src/session-token.js';

const ADDR = process.env['DFAP_VAULT_CONTRACT_ADDR'];
const TOKEN = process.env['DFAP_VAULT_CONTRACT_TOKEN'];
const MOUNT = process.env['DFAP_VAULT_CONTRACT_MOUNT'] ?? 'secret';

const enabled = typeof ADDR === 'string' && ADDR !== '' && typeof TOKEN === 'string' && TOKEN !== '';
const describeReal = enabled ? describe : describe.skip;

// One random path prefix per run so repeated runs never collide.
const RUN = randomBytes(6).toString('hex');
const paths: string[] = [];
const pathFor = (name: string): string => {
  const path = `sessions/contract-${RUN}-${name}/rdp`;
  paths.push(path);
  return path;
};

describeReal('REAL Vault — KV v2 write / wrapped read contract', () => {
  const client = enabled ? new HttpVaultClient({ addr: ADDR!, token: TOKEN!, mount: MOUNT }) : null;

  afterAll(async () => {
    // Best-effort cleanup; a dev server is disposable either way.
    for (const path of paths) await client?.revoke(path).catch(() => undefined);
  });

  it('write returns version metadata; read returns the stored secret', async () => {
    const path = pathFor('basic');
    const secret = { username: `u-${RUN}`, password: randomBytes(24).toString('base64url') };

    const written = await client!.writeSecret(path, secret);
    expect(written.version).toBe(1);
    expect(JSON.stringify(written)).not.toContain(secret.password);

    await expect(client!.read(path)).resolves.toEqual(secret);
  });

  it('wrapped READ: no plaintext returns to the caller; unwrap yields the exact stored secret', async () => {
    const path = pathFor('wrap-read');
    const secret = { username: `u-${RUN}`, password: randomBytes(24).toString('base64url') };
    await client!.writeSecret(path, secret);

    const wrapped = await client!.wrapExistingSecret(path, 60);
    expect(wrapped).not.toBeNull();
    expect(wrapped!.wrapToken.length).toBeGreaterThan(10);
    expect(wrapped!.expiresAt.getTime()).toBeGreaterThan(Date.now());
    // The handle response must not carry the credential.
    expect(JSON.stringify(wrapped)).not.toContain(secret.password);
    expect(JSON.stringify(wrapped)).not.toContain(secret.username);

    const unwrapped = await client!.unwrap(wrapped!.wrapToken);
    expect(unwrapped.data).toEqual(secret);
    // Single-use: the second unwrap is refused.
    await expect(client!.unwrap(wrapped!.wrapToken)).rejects.toBeInstanceOf(WrapTokenConsumedError);
  });

  it('proves the old flow was wrong: a wrapped WRITE unwraps to metadata, not the credential', async () => {
    const path = pathFor('wrap-write');
    const secret = { username: `u-${RUN}`, password: randomBytes(24).toString('base64url') };

    const res = await fetch(`${ADDR}/v1/${MOUNT}/data/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Vault-Token': TOKEN!,
        'X-Vault-Wrap-TTL': '60',
      },
      body: JSON.stringify({ data: secret }),
    });
    expect(res.ok).toBe(true);
    const body = (await res.json()) as { wrap_info?: { token?: string } };
    const token = body.wrap_info?.token;
    expect(token).toBeTruthy();

    const unwrapped = await client!.unwrap(token!);
    expect(unwrapped.data).not.toHaveProperty('username');
    expect(unwrapped.data).not.toHaveProperty('password');
    expect(unwrapped.data['created_time']).toBeTruthy();
  });

  it('revoke destroys all versions; no further handle can be minted', async () => {
    const path = pathFor('revoke');
    await client!.writeSecret(path, { username: `u-${RUN}`, password: 'to-be-destroyed' });

    await client!.revoke(path);
    await expect(client!.read(path)).resolves.toBeNull();
    await expect(client!.wrapExistingSecret(path, 60)).resolves.toBeNull();
    // Idempotent.
    await expect(client!.revoke(path)).resolves.toBeUndefined();
  });
});

describeReal('REAL Vault — full control-plane composition (create → initial capability → reconnect handle)', () => {
  const client = enabled ? new HttpVaultClient({ addr: ADDR!, token: TOKEN!, mount: MOUNT }) : null;

  afterAll(async () => {
    for (const path of paths) await client?.revoke(path).catch(() => undefined);
  });

  it('createSession stages the credential and its initial capability unwraps to it', async () => {
    const rows = new Map<string, SessionRecord>();
    let seq = 0;
    const sessions = {
      create: async (data: Parameters<SessionRepo['create']>[0]): Promise<SessionRecord> => {
        const id = `ses_contract_${RUN}_${++seq}`;
        const row: SessionRecord = {
          id,
          orgId: data.orgId,
          userId: data.userId,
          templateId: data.templateId,
          instanceId: null,
          licenseId: null,
          state: data.state,
          requestedAt: new Date(),
          readyAt: null,
          firstPixelAt: null,
          connectedAt: null,
          disconnectedAt: null,
          disconnectDeadlineAt: null,
          endedAt: null,
          endReason: null,
          billableSeconds: null,
          vaultCredPath: null,
          clientIp: null,
          clientUa: null,
        };
        rows.set(id, row);
        return { ...row };
      },
      update: async (id: string, patch: Parameters<SessionRepo['update']>[1]): Promise<SessionRecord> => {
        const row = rows.get(id);
        if (!row) throw new Error('no row');
        Object.assign(row, patch);
        return { ...row };
      },
      findById: async (id: string): Promise<SessionRecord | null> => {
        const row = rows.get(id);
        return row ? { ...row } : null;
      },
    } as SessionRepo;

    const template = {
      id: 'tpl_contract',
      orgId: 'org_contract',
      os: 'linux' as const,
      connectionProtocol: 'rdp' as const,
      guacParams: { width: 1280, height: 720, dpi: 96 },
      idleTimeoutS: 900,
      maxSessionS: 3600,
      recordingEnabled: false,
      gpu: false,
      active: true,
    };
    const keyring: Keyring = { keys: new Map([['k_contract', randomBytes(32)]]), signingKid: 'k_contract' };
    const wrapCache = new InMemoryWrapTokenCache();
    const credentialIssuer = new VaultCredentialIssuer(client!);
    const now = (): Date => new Date();

    const deps: CreateSessionDeps = {
      sessions,
      templates: { findActiveById: async (id) => (id === template.id ? template : null) },
      quota: {
        countActiveSessions: async () => 0,
        getLimits: async () => ({ maxConcurrent: 5, includedSeatSeconds: 1_000_000, overagePriceCents: 10 }),
        getUsedSeatSecondsThisPeriod: async () => 0,
      },
      pool: {
        claim: async (templateId) => ({
          coldLaunched: false,
          instance: {
            id: `pi_${RUN}`,
            cloudInstanceId: `i-${RUN}`,
            templateId,
            region: 'us-east-1',
            az: 'us-east-1a',
            privateIp: '10.0.0.9',
            state: 'running',
            expiresAt: new Date(Date.now() + 3_600_000),
            hourlyCostUsd: 0.02,
          },
        }),
      },
      credentialIssuer,
      wrapCache,
      events: { record: async () => undefined },
      audit: { record: async () => undefined },
      keyring,
      config: { brokerUrl: 'wss://broker.test/tunnel', connectTokenTtlS: 60, credentialTtlS: 900 },
      now,
    };

    const services = {
      authenticator: {
        authenticate: async () => ({ userId: 'usr_contract', orgId: 'org_contract', role: 'member' as const }),
      },
      createSession: (caller: CallerPrincipal, input: CreateSessionInput) => createSession(caller, input, deps),
      getSession: (sid: string) => sessions.findById(sid),
      issueConnectHandle: (row: SessionRecord) =>
        issueConnectHandle(row, {
          credentialIssuer,
          wrapCache,
          keyring,
          brokerUrl: deps.config.brokerUrl,
          connectTokenTtlS: deps.config.connectTokenTtlS,
          credentialTtlS: deps.config.credentialTtlS,
          now,
        }),
      endSession: async () => {
        throw new Error('unused');
      },
      handleWebhook: async () => ({ received: true, duplicate: false, type: 'noop' as const }),
    } as unknown as ApiServices;
    const app = buildApp(services, { rateLimits: false });

    try {
      // The real HTTP route, real Vault, real session creation.
      const created = await app.inject({
        method: 'POST',
        url: '/api/sessions',
        payload: { templateId: template.id },
      });
      expect(created.statusCode).toBe(201);
      const result = created.json() as { sessionId: string; token: string };
      const path = `sessions/${result.sessionId}/rdp`;
      paths.push(path);

      // The real Vault holds the generated credential.
      const stored = await client!.read(path);
      expect(stored?.username).toBe('dfap-user');
      expect(stored?.password).toBeTruthy();

      // The browser response carries the capability only.
      const createWire = JSON.stringify(result);
      expect(createWire).toMatch(/^\{.*DFAP1\./);
      expect(createWire).not.toContain(stored!.password!);
      expect(createWire).not.toContain(stored!.username);
      expect(createWire).not.toMatch(/wrapToken|wrap_info|s\.[A-Za-z0-9]{8,}/);

      // The INITIAL capability redeems once to the credential in Vault.
      const jti = (JSON.parse(Buffer.from(result.token.split('.')[2]!, 'base64url').toString('utf8')) as { jti: string })
        .jti;
      const initialWrap = wrapCache.take(result.sessionId, jti);
      expect(initialWrap).toBeTruthy();
      const provider = new VaultCredentialProvider(client!);
      await expect(provider.fetch(result.sessionId, initialWrap!)).resolves.toEqual({
        username: stored!.username,
        password: stored!.password,
      });

      // A later authorized GET reissues a fresh, independently usable handle.
      const read = await app.inject({ method: 'GET', url: `/api/sessions/${result.sessionId}` });
      expect(read.statusCode).toBe(200);
      const view = read.json() as { connect?: { token?: string } };
      expect(view.connect?.token).toMatch(/^DFAP1\./);
      const readWire = JSON.stringify(view);
      expect(readWire).not.toContain(stored!.password!);
      expect(readWire).not.toContain(stored!.username);
      expect(readWire).not.toMatch(/wrapToken|wrap_info|s\.[A-Za-z0-9]{8,}/);

      const reconnectJti = (
        JSON.parse(Buffer.from(view.connect!.token!.split('.')[2]!, 'base64url').toString('utf8')) as { jti: string }
      ).jti;
      const reconnectWrap = wrapCache.take(result.sessionId, reconnectJti);
      expect(reconnectWrap).toBeTruthy();
      await expect(provider.fetch(result.sessionId, reconnectWrap!)).resolves.toEqual({
        username: stored!.username,
        password: stored!.password,
      });
    } finally {
      await app.close();
    }
  });
});
