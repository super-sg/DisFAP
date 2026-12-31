import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { AiService } from '../src/ai/ai-service.js';
import { InMemoryAiProviderKeyStore } from '../src/ai/key-store.js';
import { AiProviderError, type AiProviderAdapter, type AiChatRequest, type AiChatResult } from '../src/ai/providers.js';
import { generateEphemeralHsm } from '../src/crypto/hsm-rsa.js';
import { InMemoryMarketplaceStore } from '../src/marketplace/license-store.js';
import type { SessionRecord, SessionRepo } from '../src/ports.js';

const OWNER = 'owner_1';
const RENTEE = 'rentee_1';
const TOKEN = `tok_${'a'.repeat(48)}`;
const NOW = new Date('2026-12-10T12:00:00Z');

function hashOf(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function sessionRow(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: 'ses_ai_1',
    orgId: 'org_1',
    userId: RENTEE,
    templateId: 'tpl_1',
    instanceId: 'pi_1',
    licenseId: 'lic_1',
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
    ...overrides,
  };
}

async function setup(options: { maxRequestsPerMinute?: number } = {}) {
  const hsm = generateEphemeralHsm();
  const keys = new InMemoryAiProviderKeyStore();
  const marketplace = new InMemoryMarketplaceStore();
  const license = await marketplace.create(OWNER, {
    softwareName: 'Native AI',
    version: '1',
    category: 'productivity',
    description: 'Owner-funded native AI',
    listingKind: 'ai-native',
    aiProvider: 'chatgpt',
    aiModel: 'gpt-test',
    os: 'linux',
    hourlyRateUsd: 1,
    encryptedCredentials: hsm.encrypt(JSON.stringify({ appProfile: 'web-browser' })),
  });
  await marketplace.markRented(license.id, RENTEE);

  const calls: Array<{ key: string; request: AiChatRequest }> = [];
  const makeAdapter = (id: 'chatgpt' | 'gemini' | 'claude'): AiProviderAdapter => ({
    id,
    defaultModel: `${id}-default`,
    chat: vi.fn(async (key: string, request: AiChatRequest): Promise<AiChatResult> => {
      calls.push({ key, request });
      return { content: `reply from ${id}`, model: request.model };
    }),
  });
  const adapters = {
    chatgpt: makeAdapter('chatgpt'),
    gemini: makeAdapter('gemini'),
    claude: makeAdapter('claude'),
  };

  let current = sessionRow({ licenseId: license.id });
  const sessions = {
    findById: async () => current,
    findByAiTokenHash: async (hash: string) => (hash === current.aiTokenHash ? current : null),
  } as unknown as SessionRepo;

  const service = new AiService({
    keys,
    hsm,
    sessions,
    marketplace,
    adapters,
    now: () => NOW,
    ...(options.maxRequestsPerMinute !== undefined
      ? { maxRequestsPerMinute: options.maxRequestsPerMinute }
      : {}),
  });

  return {
    hsm,
    keys,
    marketplace,
    license,
    calls,
    adapters,
    service,
    setSession: (next: SessionRecord) => {
      current = next;
    },
  };
}

describe('AiService key management', () => {
  it('seals a provider key at rest and never returns the plaintext', async () => {
    const { service, keys } = await setup();

    const summary = await service.setKey(OWNER, 'chatgpt', '  sk-test-1234567890  ');
    expect(summary).toMatchObject({ provider: 'chatgpt', keyFingerprint: expect.any(String) });

    const record = await keys.get(OWNER, 'chatgpt');
    expect(record).not.toBeNull();
    expect(JSON.stringify(record)).not.toContain('sk-test-1234567890');

    const listed = await service.listKeys(OWNER);
    expect(listed.map((entry) => entry.provider)).toEqual(['chatgpt']);
    expect(JSON.stringify(listed)).not.toContain('sk-test-1234567890');

    await expect(service.deleteKey(OWNER, 'chatgpt')).resolves.toBe(true);
    await expect(keys.get(OWNER, 'chatgpt')).resolves.toBeNull();
  });

  it('rejects an unknown provider and an empty/whitespace key', async () => {
    const { service } = await setup();
    await expect(service.setKey(OWNER, 'openai', 'sk-test-1234567890')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.setKey(OWNER, 'chatgpt', 'sk-milepost-retired')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.setKey(OWNER, 'chatgpt', '')).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.setKey(OWNER, 'chatgpt', 'sk-test with space')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('keeps keys scoped to the owner', async () => {
    const { service, keys } = await setup();
    await service.setKey(OWNER, 'gemini', 'gm-test-1234567890');
    await expect(keys.get('someone_else', 'gemini')).resolves.toBeNull();
  });
});

describe('AiService chat', () => {
  it('decrypts the owner key, uses the listing model, and returns the provider result', async () => {
    const { service, calls } = await setup();
    await service.setKey(OWNER, 'chatgpt', 'sk-test-1234567890');

    const result = await service.chat(TOKEN, [{ role: 'user', content: 'hello' }]);

    expect(result).toEqual({ content: 'reply from chatgpt', model: 'gpt-test' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.key).toBe('sk-test-1234567890');
    expect(calls[0]!.request.model).toBe('gpt-test');
    expect(calls[0]!.request.messages).toEqual([{ role: 'user', content: 'hello' }]);
  });

  it('falls back to the adapter default model when the listing pins none', async () => {
    const ctx = await setup();
    await ctx.service.setKey(OWNER, 'chatgpt', 'sk-test-1234567890');
    // Recreate a license without aiModel by creating the session through a
    // second marketplace entry: simpler is to mutate the store's record.
    const license = await ctx.marketplace.findById(ctx.license.id);
    if (!license) throw new Error('expected license');
    // InMemory store returns a copy; create a fresh listing and re-point.
    const noModel = await ctx.marketplace.create(OWNER, {
      softwareName: 'Native AI (default model)',
      version: '1',
      category: 'productivity',
      description: '',
      listingKind: 'ai-native',
      aiProvider: 'chatgpt',
      os: 'linux',
      hourlyRateUsd: 1,
      encryptedCredentials: ctx.hsm.encrypt(JSON.stringify({ appProfile: 'web-browser' })),
    });
    await ctx.marketplace.markRented(noModel.id, RENTEE);
    ctx.setSession(sessionRow({ licenseId: noModel.id }));

    await ctx.service.chat(TOKEN, [{ role: 'user', content: 'hello' }]);
    expect(ctx.calls[0]!.request.model).toBe('chatgpt-default');
    ctx.adapters.chatgpt.alternatives = vi.fn(async () => ['chatgpt-default', 'other-model']);
    vi.mocked(ctx.adapters.chatgpt.chat).mockRejectedValueOnce(new AiProviderError('chatgpt', 404, undefined, true));
    const retry = await ctx.service.chat(TOKEN, [{ role: 'user', content: 'hi again' }]);
    expect(retry.model).toBe('other-model');
  });

  it('rejects an unknown token without touching the provider', async () => {
    const { service, calls } = await setup();
    await expect(service.chat(`tok_${'b'.repeat(48)}`, [{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(calls).toHaveLength(0);
  });

  it('rejects an expired capability', async () => {
    const ctx = await setup();
    ctx.setSession(sessionRow({ aiTokenExpiresAt: new Date(NOW.getTime() - 1) }));
    await expect(ctx.service.chat(TOKEN, [{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('rejects a terminal session even with a live capability', async () => {
    const ctx = await setup();
    ctx.setSession(sessionRow({ state: 'terminating' }));
    await expect(ctx.service.chat(TOKEN, [{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('rejects a session whose rental no longer names the renter', async () => {
    const ctx = await setup();
    await ctx.marketplace.markRented(ctx.license.id, 'someone_else');
    await expect(ctx.service.chat(TOKEN, [{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('answers 503 when the owner key is missing', async () => {
    const ctx = await setup();
    await expect(ctx.service.chat(TOKEN, [{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      statusCode: 503,
    });
  });

  it('validates message shape, size, and the presence of a user turn', async () => {
    const { service } = await setup();
    await service.setKey(OWNER, 'chatgpt', 'sk-test-1234567890');

    await expect(service.chat(TOKEN, [])).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.chat(TOKEN, [{ role: 'system', content: 'only system' }])).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.chat(TOKEN, [{ role: 'user', content: '' }])).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      service.chat(TOKEN, [{ role: 'user', content: 'x'.repeat(20_001) }]),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rate-limits a single session token', async () => {
    const { service } = await setup({ maxRequestsPerMinute: 2 });
    await service.setKey(OWNER, 'chatgpt', 'sk-test-1234567890');

    await service.chat(TOKEN, [{ role: 'user', content: 'one' }]);
    await service.chat(TOKEN, [{ role: 'user', content: 'two' }]);
    await expect(service.chat(TOKEN, [{ role: 'user', content: 'three' }])).rejects.toMatchObject({
      statusCode: 429,
    });
  });
});
