/**
 * Prisma adapter for owner-funded AI provider keys (`ai_provider_keys`).
 *
 * Only the sealed payload is stored. Reads return the ciphertext; decryption is
 * the caller's job and stays inside the control plane.
 */

import type { PrismaClient } from '@prisma/client';

import type { EncryptedCredentialPayload } from '../crypto/hsm-rsa.js';
import type { AiProvider } from '../marketplace/license-store.js';
import { AI_PROVIDERS, type AiProviderKeyRecord, type AiProviderKeyStore } from './key-store.js';

function providerOf(value: string): AiProvider {
  if (!AI_PROVIDERS.includes(value as AiProvider)) {
    throw new Error(`unexpected AI provider in storage: ${value}`);
  }
  return value as AiProvider;
}

// The generated row type is structurally compatible; this keeps the mapping
// explicit so a new column is added in one place.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toRecord(row: any): AiProviderKeyRecord {
  return {
    provider: providerOf(row.provider),
    encryptedKey: row.encryptedKey as EncryptedCredentialPayload,
    keyFingerprint: row.keyFingerprint,
    updatedAt: row.updatedAt,
  };
}

export class PrismaAiProviderKeyStore implements AiProviderKeyStore {
  constructor(private readonly db: PrismaClient) {}

  async upsert(
    ownerId: string,
    provider: AiProvider,
    encryptedKey: EncryptedCredentialPayload,
    keyFingerprint: string,
  ): Promise<void> {
    await this.db.aiProviderKey.upsert({
      where: { ownerId_provider: { ownerId, provider } },
      create: {
        ownerId,
        provider,
        encryptedKey: encryptedKey as unknown as object,
        keyFingerprint,
      },
      update: {
        encryptedKey: encryptedKey as unknown as object,
        keyFingerprint,
      },
    });
  }

  async get(ownerId: string, provider: AiProvider): Promise<AiProviderKeyRecord | null> {
    const row = await this.db.aiProviderKey.findUnique({
      where: { ownerId_provider: { ownerId, provider } },
    });
    return row ? toRecord(row) : null;
  }

  async list(ownerId: string): Promise<AiProviderKeyRecord[]> {
    const rows = await this.db.aiProviderKey.findMany({ where: { ownerId } });
    return rows.map(toRecord);
  }

  async delete(ownerId: string, provider: AiProvider): Promise<boolean> {
    const result = await this.db.aiProviderKey.deleteMany({ where: { ownerId, provider } });
    return result.count > 0;
  }
}
