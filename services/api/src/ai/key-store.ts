/**
 * Port + in-memory store for owner-funded AI provider keys.
 *
 * The API key is sealed with the same credential-key provider used for software
 * credentials (RSA-OAEP) before it reaches the database. The store only ever
 * sees the sealed payload; the plaintext exists inside `AiService` for the
 * duration of one provider call.
 */

import type { EncryptedCredentialPayload } from '../crypto/hsm-rsa.js';
import type { AiProvider } from '../marketplace/license-store.js';

export const AI_PROVIDERS: readonly AiProvider[] = ['chatgpt', 'gemini', 'claude'];

export interface AiProviderKeyRecord {
  provider: AiProvider;
  encryptedKey: EncryptedCredentialPayload;
  /** Key id of the sealing key (public), never the provider key. */
  keyFingerprint: string;
  updatedAt: Date;
}

export interface AiProviderKeyStore {
  upsert(
    ownerId: string,
    provider: AiProvider,
    encryptedKey: EncryptedCredentialPayload,
    keyFingerprint: string,
  ): Promise<void>;
  get(ownerId: string, provider: AiProvider): Promise<AiProviderKeyRecord | null>;
  list(ownerId: string): Promise<AiProviderKeyRecord[]>;
  delete(ownerId: string, provider: AiProvider): Promise<boolean>;
}

export class InMemoryAiProviderKeyStore implements AiProviderKeyStore {
  private readonly keys = new Map<string, AiProviderKeyRecord>();

  private id(ownerId: string, provider: AiProvider): string {
    return `${ownerId}|${provider}`;
  }

  async upsert(
    ownerId: string,
    provider: AiProvider,
    encryptedKey: EncryptedCredentialPayload,
    keyFingerprint: string,
  ): Promise<void> {
    this.keys.set(this.id(ownerId, provider), {
      provider,
      encryptedKey,
      keyFingerprint,
      updatedAt: new Date(),
    });
  }

  async get(ownerId: string, provider: AiProvider): Promise<AiProviderKeyRecord | null> {
    return this.keys.get(this.id(ownerId, provider)) ?? null;
  }

  async list(ownerId: string): Promise<AiProviderKeyRecord[]> {
    const prefix = `${ownerId}|`;
    const out: AiProviderKeyRecord[] = [];
    for (const [key, value] of this.keys) {
      if (key.startsWith(prefix)) out.push(value);
    }
    return out;
  }

  async delete(ownerId: string, provider: AiProvider): Promise<boolean> {
    return this.keys.delete(this.id(ownerId, provider));
  }
}
