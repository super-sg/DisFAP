/**
 * DisFAP-native AI service.
 *
 * Trust model:
 *  - The renter never holds a provider key or a provider login. The guest
 *    browser opens a DisFAP page with a short-lived, session-scoped token (in
 *    the URL fragment, so it is not sent to the web server).
 *  - The token hashes to a column on the exact `sessions` row. A request is
 *    accepted only while that session is non-terminal and its rental still names
 *    the session's user.
 *  - The owner's provider key is sealed at rest with the credential-key provider
 *    and decrypted only for the duration of one provider call. It is never sent
 *    to the renter.
 */

import { createHash } from 'node:crypto';

import type { HsmService } from '../crypto/hsm-rsa.js';
import type { MarketplaceStore } from '../marketplace/license-store.js';
import type { AiProvider } from '../marketplace/license-store.js';
import type { SessionRepo } from '../ports.js';
import { isTerminal } from '../state-machine.js';
import { AI_PROVIDERS, type AiProviderKeyStore } from './key-store.js';
import { AiProviderError, type AiChatMessage, type AiChatResult, type AiProviderAdapter } from './providers.js';

export class AiError extends Error {
  /**
   * The message is written for the caller (no upstream body, key, or internal
   * detail), so the HTTP layer may return it even for a 5xx such as “owner key
   * missing”. Other 5xx errors stay generic.
   */
  readonly exposeMessage = true;

  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

export interface AiKeySummary {
  provider: AiProvider;
  keyFingerprint: string;
  updatedAt: string;
}

export interface AiServiceDeps {
  keys: AiProviderKeyStore;
  hsm: HsmService;
  sessions: SessionRepo;
  marketplace: MarketplaceStore;
  adapters: Record<AiProvider, AiProviderAdapter>;
  now?: () => Date;
  /** Per-session request budget in a rolling minute. Default 30. */
  maxRequestsPerMinute?: number;
  /** Output cap sent to the provider. Default 1024. */
  maxOutputTokens?: number;
}

const MAX_MESSAGES = 50;
const MAX_MESSAGE_CHARS = 20_000;
const MAX_TOTAL_CHARS = 100_000;
const TOKEN_MIN_CHARS = 20;
const TOKEN_MAX_CHARS = 200;

export function isAiProvider(value: unknown): value is AiProvider {
  return typeof value === 'string' && (AI_PROVIDERS as readonly string[]).includes(value);
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function validateMessages(input: unknown): AiChatMessage[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_MESSAGES) {
    throw new AiError(400, `messages must be a non-empty array of at most ${MAX_MESSAGES} entries`);
  }
  let total = 0;
  let userMessages = 0;
  const out: AiChatMessage[] = [];
  for (const entry of input) {
    if (typeof entry !== 'object' || entry === null) {
      throw new AiError(400, 'each message must be an object');
    }
    const { role, content } = entry as { role?: unknown; content?: unknown };
    if (role !== 'system' && role !== 'user' && role !== 'assistant') {
      throw new AiError(400, 'message role must be system, user, or assistant');
    }
    if (typeof content !== 'string' || content.length === 0 || content.length > MAX_MESSAGE_CHARS) {
      throw new AiError(400, `message content must be a string of 1..${MAX_MESSAGE_CHARS} characters`);
    }
    total += content.length;
    if (total > MAX_TOTAL_CHARS) throw new AiError(400, 'conversation is too large');
    if (role === 'user') userMessages++;
    out.push({ role, content });
  }
  if (userMessages === 0) throw new AiError(400, 'at least one user message is required');
  return out;
}

export class AiService {
  private readonly now: () => Date;
  private readonly maxRequestsPerMinute: number;
  private readonly maxOutputTokens: number;
  /** token hash → request timestamps (ms) inside the current rolling minute. */
  private readonly requestLog = new Map<string, number[]>();

  constructor(private readonly deps: AiServiceDeps) {
    this.now = deps.now ?? (() => new Date());
    this.maxRequestsPerMinute = deps.maxRequestsPerMinute ?? 30;
    this.maxOutputTokens = deps.maxOutputTokens ?? 1024;
  }

  async setKey(ownerId: string, provider: unknown, apiKey: unknown): Promise<AiKeySummary> {
    if (!isAiProvider(provider)) {
      throw new AiError(400, 'provider must be chatgpt, gemini, or claude');
    }
    if (typeof apiKey !== 'string') throw new AiError(400, 'apiKey is required');
    const trimmed = apiKey.trim();
    if (trimmed.startsWith('sk-milepost-')) {
      throw new AiError(400, 'Replace this retired gateway key with a provider API key.');
    }
    if (trimmed.length < 8 || trimmed.length > 4096) {
      throw new AiError(400, 'apiKey must be between 8 and 4096 characters');
    }
    if (!/^[\x21-\x7e]+$/.test(trimmed)) {
      throw new AiError(400, 'apiKey must not contain whitespace or control characters');
    }
    const sealed = this.deps.hsm.encrypt(JSON.stringify({ apiKey: trimmed }));
    await this.deps.keys.upsert(ownerId, provider, sealed, sealed.keyFingerprint);
    return {
      provider,
      keyFingerprint: sealed.keyFingerprint,
      updatedAt: this.now().toISOString(),
    };
  }

  async listKeys(ownerId: string): Promise<AiKeySummary[]> {
    const records = await this.deps.keys.list(ownerId);
    return records.map((record) => ({
      provider: record.provider,
      keyFingerprint: record.keyFingerprint,
      updatedAt: record.updatedAt.toISOString(),
    }));
  }

  async deleteKey(ownerId: string, provider: unknown): Promise<boolean> {
    if (!isAiProvider(provider)) {
      throw new AiError(400, 'provider must be chatgpt, gemini, or claude');
    }
    return this.deps.keys.delete(ownerId, provider);
  }

  async chat(rawToken: unknown, messagesInput: unknown): Promise<AiChatResult> {
    if (
      typeof rawToken !== 'string' ||
      rawToken.length < TOKEN_MIN_CHARS ||
      rawToken.length > TOKEN_MAX_CHARS
    ) {
      throw new AiError(401, 'invalid or expired AI session token');
    }
    const messages = validateMessages(messagesInput);
    const tokenHash = sha256(rawToken);
    this.enforceRateLimit(tokenHash);

    if (!this.deps.sessions.findByAiTokenHash) {
      throw new AiError(503, 'AI sessions are not available on this deployment');
    }
    const session = await this.deps.sessions.findByAiTokenHash(tokenHash);
    const now = this.now();
    if (
      !session ||
      !session.aiTokenExpiresAt ||
      session.aiTokenExpiresAt.getTime() <= now.getTime() ||
      isTerminal(session.state) ||
      session.state === 'terminating'
    ) {
      throw new AiError(401, 'invalid or expired AI session token');
    }
    if (!session.licenseId) {
      throw new AiError(403, 'this session is not linked to an AI listing');
    }

    const license = await this.deps.marketplace.findById(session.licenseId);
    if (
      !license ||
      license.listingKind !== 'ai-native' ||
      !license.aiProvider ||
      license.status !== 'rented' ||
      license.currentRenteeId !== session.userId
    ) {
      throw new AiError(403, 'this AI listing is not active for this session');
    }

    const keyRecord = await this.deps.keys.get(license.ownerId, license.aiProvider);
    if (!keyRecord) {
      throw new AiError(503, 'the owner has not configured an API key for this provider');
    }
    let apiKey: string;
    try {
      const parsed = JSON.parse(this.deps.hsm.decrypt(keyRecord.encryptedKey)) as { apiKey?: unknown };
      if (typeof parsed.apiKey !== 'string' || parsed.apiKey === '') throw new Error('missing key');
      apiKey = parsed.apiKey;
    } catch {
      throw new AiError(503, 'the owner API key could not be opened');
    }

    const adapter = this.deps.adapters[license.aiProvider];
    const run = (model: string) => adapter.chat(apiKey, {
      model,
      messages,
      maxOutputTokens: this.maxOutputTokens,
    });
    if (license.aiModel) return run(license.aiModel);
    try {
      return await run(adapter.defaultModel);
    } catch (err) {
      if (!(err instanceof AiProviderError) || !err.unavailableModel || !adapter.alternatives) throw err;
      const models = await adapter.alternatives(apiKey);
      const next = models.find((id) => id !== adapter.defaultModel);
      if (!next) throw err;
      return run(next);
    }
  }

  private enforceRateLimit(tokenHash: string): void {
    const nowMs = this.now().getTime();
    const cutoff = nowMs - 60_000;
    const recent = (this.requestLog.get(tokenHash) ?? []).filter((at) => at > cutoff);
    if (recent.length >= this.maxRequestsPerMinute) {
      this.requestLog.set(tokenHash, recent);
      throw new AiError(429, 'too many AI requests; wait a moment and retry');
    }
    recent.push(nowMs);
    this.requestLog.set(tokenHash, recent);
    // Bound the map in a long-lived process. A token is short-lived, so entries
    // that fall out of the window are simply dropped.
    if (this.requestLog.size > 10_000) {
      for (const [key, timestamps] of this.requestLog) {
        if (timestamps.every((at) => at <= cutoff)) this.requestLog.delete(key);
      }
    }
  }
}
