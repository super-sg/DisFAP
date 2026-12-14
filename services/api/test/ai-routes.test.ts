import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { buildApp, type ApiServices } from '../src/app.js';
import { AiService } from '../src/ai/ai-service.js';
import { InMemoryAiProviderKeyStore } from '../src/ai/key-store.js';
import { AiProviderError, type AiChatResult, type AiProviderAdapter } from '../src/ai/providers.js';
import { generateEphemeralHsm } from '../src/crypto/hsm-rsa.js';
import { InMemoryMarketplaceStore } from '../src/marketplace/license-store.js';
import type { SessionRecord, SessionRepo } from '../src/ports.js';

const OWNER = 'usr_owner';
const RENTEE = 'usr_rentee';
const TOKEN = `tok_${'c'.repeat(48)}`;
const NOW = new Date('2026-12-10T12:00:00Z');

function hashOf(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function sessionRow(licenseId: string): SessionRecord {
  return {
    id: 'ses_ai_route',
    orgId: 'org_1',
    userId: RENTEE,
    templateId: 'tpl_1',
    instanceId: 'pi_1',
    licenseId,
    aiTokenHash: hashOf(TOKEN),
    aiTokenExpiresAt: new Date(NOW.getTime() + 60 * 60_000),
    state: 'connected',
    requestedAt: NOW,
    readyAt: NOW,
    firstPixelAt: NOW,
    connectedAt: NOW,
    disconnectedAt: null,
    disconnectDeadlineAt: null,
    endedAt: null,
    endReason: null,
    billableSeconds: null,
    vaultCredPath: null,
    clientIp: null,
    clientUa: null,
  };
}

async function harness() {
  const hsm = generateEphemeralHsm();
  const keys = new InMemoryAiProviderKeyStore();
  const marketplace = new InMemoryMarketplaceStore();
  const license = await marketplace.create(OWNER, {
    softwareName: 'Native AI',
    version: '1',
    category: 'productivity',
    description: '',
    listingKind: 'ai-native',
    aiProvider: 'chatgpt',
    os: 'linux',
    hourlyRateUsd: 1,
    encryptedCredentials: hsm.encrypt(JSON.stringify({ appProfile: 'web-browser' })),
  });
  await marketplace.markRented(license.id, RENTEE);

  let providerFails = false;
  const chat = vi.fn(async (key: string): Promise<AiChatResult> => {
    if (providerFails) throw new AiProviderError('chatgpt', 500);
    void key;
    return { content: 'provider reply', model: 'gpt-test' };
  });
  const adapter: AiProviderAdapter = { id: 'chatgpt', defaultModel: 'gpt-default', chat };
  const adapters = {
    chatgpt: adapter,
    gemini: { ...adapter, id: 'gemini' as const },
    claude: { ...adapter, id: 'claude' as const },
  };

  const row = sessionRow(license.id);
  const sessions = {
    findById: async () => row,
    findByAiTokenHash: async (hash: string) => (hash === row.aiTokenHash ? row : null),
  } as unknown as SessionRepo;

  const ai = new AiService({ keys, hsm, sessions, marketplace, adapters, now: () => NOW });

  let currentUser = OWNER;
  const services = {
    authenticator: {
      authenticate: async () => ({ userId: currentUser, orgId: 'org_1', role: 'member' }),
    },
    createSession: async () => {
      throw new Error('unused');
    },
    endSession: async () => {
      throw new Error('unused');
    },
    getSession: async () => null,
    handleWebhook: async () => ({ received: true, duplicate: false, type: 'noop' }),
    marketplace,
    hsm,
    ai,
  } as unknown as ApiServices;

  const app = buildApp(services, { rateLimits: false });
  return {
    app,
    chat,
    license,
    setUser: (userId: string) => {
      currentUser = userId;
    },
    failProvider: () => {
      providerFails = true;
    },
  };
}

describe('native AI routes', () => {
  it('stores, lists, and deletes an owner key without echoing it', async () => {
    const h = await harness();
    try {
      const put = await h.app.inject({
        method: 'PUT',
        url: '/api/ai/keys/chatgpt',
        payload: { apiKey: 'sk-route-test-1234567890' },
      });
      expect(put.statusCode).toBe(200);
      expect(put.json()).toMatchObject({ provider: 'chatgpt', configured: true });
      expect(put.body).not.toContain('sk-route-test-1234567890');

      const list = await h.app.inject({ method: 'GET', url: '/api/ai/keys' });
      expect(list.statusCode).toBe(200);
      expect(list.json()).toMatchObject({ keys: [{ provider: 'chatgpt' }] });
      expect(list.body).not.toContain('sk-route-test-1234567890');

      // Another principal sees no keys of their own.
      h.setUser('usr_other');
      const other = await h.app.inject({ method: 'GET', url: '/api/ai/keys' });
      expect(other.json()).toEqual({ keys: [] });

      h.setUser(OWNER);
      const del = await h.app.inject({ method: 'DELETE', url: '/api/ai/keys/chatgpt' });
      expect(del.statusCode).toBe(200);
      expect(del.json()).toEqual({ provider: 'chatgpt', deleted: true });
    } finally {
      await h.app.close();
    }
  });

  it('rejects an unknown provider on key storage', async () => {
    const h = await harness();
    try {
      const res = await h.app.inject({
        method: 'PUT',
        url: '/api/ai/keys/openai',
        payload: { apiKey: 'sk-route-test-1234567890' },
      });
      expect(res.statusCode).toBe(400);
    } finally {
      await h.app.close();
    }
  });

  it('requires the session capability on the chat route', async () => {
    const h = await harness();
    try {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/ai/chat',
        payload: { messages: [{ role: 'user', content: 'hi' }] },
      });
      expect(res.statusCode).toBe(401);
    } finally {
      await h.app.close();
    }
  });

  it('serves a chat with the session capability and no OIDC principal', async () => {
    const h = await harness();
    try {
      await h.app.inject({
        method: 'PUT',
        url: '/api/ai/keys/chatgpt',
        payload: { apiKey: 'sk-route-test-1234567890' },
      });
      // Pretend there is no user session at all: the AI page has none.
      h.setUser('usr_nobody');
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/ai/chat',
        headers: { authorization: `Bearer ${TOKEN}` },
        payload: { messages: [{ role: 'user', content: 'hello' }] },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ content: 'provider reply' });
      expect(h.chat.mock.calls[0]![0]).toBe('sk-route-test-1234567890');
      expect(res.body).not.toContain('sk-route-test-1234567890');
    } finally {
      await h.app.close();
    }
  });

  it('returns a stable 503 when the owner has not stored a provider key', async () => {
    const h = await harness();
    try {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/ai/chat',
        headers: { authorization: `Bearer ${TOKEN}` },
        payload: { messages: [{ role: 'user', content: 'hello' }] },
      });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({
        error: 'the owner has not configured an API key for this provider',
      });
      expect(h.chat).not.toHaveBeenCalled();
    } finally {
      await h.app.close();
    }
  });

  it('maps an upstream provider failure to a generic 502', async () => {
    const h = await harness();
    try {
      await h.app.inject({
        method: 'PUT',
        url: '/api/ai/keys/chatgpt',
        payload: { apiKey: 'sk-route-test-1234567890' },
      });
      h.failProvider();
      const res = await h.app.inject({
        method: 'POST',
        url: '/ai/chat',
        headers: { 'x-dfap-ai-token': TOKEN },
        payload: { messages: [{ role: 'user', content: 'hello' }] },
      });
      expect(res.statusCode).toBe(502);
      expect(res.json()).toEqual({ error: 'ai_provider_unavailable' });
      expect(res.body).not.toContain('sk-route-test-1234567890');
    } finally {
      await h.app.close();
    }
  });

  it('publishes an ai-native listing only after the owner stores a provider key', async () => {
    const h = await harness();
    const payload = {
      softwareName: 'Owner-funded AI',
      version: '1',
      category: 'productivity',
      description: '',
      os: 'linux',
      applicationProfile: 'web-browser',
      native: true,
      aiProvider: 'chatgpt',
      aiModel: 'gpt-4o-mini',
      hourlyRateUsd: 2.5,
      maxDurationHours: 4,
    };
    try {
      const missing = await h.app.inject({
        method: 'POST',
        url: '/api/marketplace/licenses',
        payload,
      });
      expect(missing.statusCode).toBe(400);
      expect(missing.json()).toMatchObject({
        error: expect.stringContaining('configure the provider API key'),
      });

      await h.app.inject({
        method: 'PUT',
        url: '/api/ai/keys/chatgpt',
        payload: { apiKey: 'sk-route-test-1234567890' },
      });
      const created = await h.app.inject({
        method: 'POST',
        url: '/api/marketplace/licenses',
        payload,
      });
      expect(created.statusCode).toBe(201);
      expect(created.json()).toMatchObject({
        listingKind: 'ai-native',
        aiProvider: 'chatgpt',
        aiModel: 'gpt-4o-mini',
      });
      expect(created.json()).not.toHaveProperty('applicationUrl');
    } finally {
      await h.app.close();
    }
  });
});
