/**
 * Credential staging contract: write the KV v2 secret first, then obtain a
 * single-use handle by wrapping a READ of that path. Wrapping the write would
 * wrap version metadata, so these tests pin the order and the compensation
 * behaviour for every partial failure.
 */

import { describe, expect, it, vi } from 'vitest';

import {
  VaultCredentialIssuer,
  generateSessionCredential,
  type SessionCredentialMaterial,
} from '../src/credentials/credential-issuer.js';
import { FakeVaultClient, type WrappedSecret } from '../src/vault/vault-client.js';
import { VaultRequestError } from '../src/vault/errors.js';
import { VaultGuestCredentialSource } from '../src/guest/vault-credential-source.js';

const SID = 'ses_cred_1';
const PATH = `sessions/${SID}/rdp`;
const CRED: SessionCredentialMaterial = { username: 'dfap-user', password: 'S3cret-PW' };

class WrapFailsVault extends FakeVaultClient {
  override async wrapExistingSecret(): Promise<WrappedSecret | null> {
    throw new VaultRequestError('vault read failed (500)', 500);
  }
}

class WrapMissingVault extends FakeVaultClient {
  override async wrapExistingSecret(): Promise<WrappedSecret | null> {
    return null;
  }
}

class WriteFailsVault extends FakeVaultClient {
  override async writeSecret(): Promise<never> {
    throw new VaultRequestError('vault write failed (503)', 503);
  }
}

describe('VaultCredentialIssuer — write then wrap a READ', () => {
  it('stores the non-secret guest app profile and URL alongside the session credential', async () => {
    const vault = new FakeVaultClient();
    const issuer = new VaultCredentialIssuer(vault);
    await issuer.issue(
      SID,
      { ...CRED, appProfile: 'web-browser', appUrl: 'https://research.example/app' },
      900,
    );

    await expect(vault.read(PATH)).resolves.toMatchObject({
      username: CRED.username,
      password: CRED.password,
      app_profile: 'web-browser',
      app_url: 'https://research.example/app',
    });
    await expect(new VaultGuestCredentialSource(vault, () => PATH).read(SID)).resolves.toMatchObject({
      appProfile: 'web-browser',
      appUrl: 'https://research.example/app',
    });
  });

  it('stores the credential and returns a handle that unwraps to that exact credential', async () => {
    const vault = new FakeVaultClient();
    const issuer = new VaultCredentialIssuer(vault);

    const issued = await issuer.issue(SID, CRED, 900);
    expect(issued.vaultPath).toBe(PATH);

    // Stored server-side...
    await expect(vault.read(PATH)).resolves.toEqual(CRED);
    // ...and the returned object is a handle, not credential material.
    expect(JSON.stringify(issued)).not.toContain('S3cret-PW');
    expect(JSON.stringify(issued)).not.toContain('dfap-user');

    // The broker consumes the handle exactly once and sees the stored secret.
    await expect(vault.unwrap(issued.wrapToken)).resolves.toMatchObject({ path: PATH, data: CRED });
    await expect(vault.unwrap(issued.wrapToken)).rejects.toBeTruthy();
  });

  it('performs the write BEFORE the wrapped read', async () => {
    const vault = new FakeVaultClient();
    const order: string[] = [];
    const write = vault.writeSecret.bind(vault);
    const wrap = vault.wrapExistingSecret.bind(vault);
    vi.spyOn(vault, 'writeSecret').mockImplementation(async (path, data) => {
      order.push('write');
      return write(path, data);
    });
    vi.spyOn(vault, 'wrapExistingSecret').mockImplementation(async (path, ttl) => {
      order.push('wrap-read');
      return wrap(path, ttl);
    });

    await new VaultCredentialIssuer(vault).issue(SID, CRED, 900);
    expect(order).toEqual(['write', 'wrap-read']);
  });

  it('re-issuing wraps the persisted secret without rewriting it', async () => {
    const vault = new FakeVaultClient();
    const issuer = new VaultCredentialIssuer(vault);
    const first = await issuer.issue(SID, CRED, 900);
    const second = await issuer.reissue(SID, 120);

    expect(second).not.toBeNull();
    expect(second!.wrapToken).not.toBe(first.wrapToken);
    await expect(vault.unwrap(first.wrapToken)).resolves.toMatchObject({ data: CRED });
    await expect(vault.unwrap(second!.wrapToken)).resolves.toMatchObject({ data: CRED });
  });

  it('generated credentials are unique and strong', () => {
    const a = generateSessionCredential();
    const b = generateSessionCredential();
    expect(a.username).toBe('dfap-session');
    expect(a.password).toBeTruthy();
    expect(a.password!.length).toBeGreaterThanOrEqual(30);
    expect(a.password).not.toBe(b.password);
  });
});

describe('VaultCredentialIssuer — partial-failure compensation', () => {
  it('revokes the staged path when the wrapped read fails', async () => {
    const vault = new WrapFailsVault();
    const revoke = vi.spyOn(vault, 'revoke');
    const issuer = new VaultCredentialIssuer(vault);

    await expect(issuer.issue(SID, CRED, 900)).rejects.toBeInstanceOf(VaultRequestError);
    expect(revoke).toHaveBeenCalledWith(PATH);
    // No credential is left behind with no capability able to consume it.
    await expect(vault.read(PATH)).resolves.toBeNull();
  });

  it('revokes when the secret vanishes between write and wrap (null handle)', async () => {
    const vault = new WrapMissingVault();
    const issuer = new VaultCredentialIssuer(vault);

    await expect(issuer.issue(SID, CRED, 900)).rejects.toThrow(/not readable after write/);
    await expect(vault.read(PATH)).resolves.toBeNull();
  });

  it('attempts cleanup when the write itself fails (it may have committed)', async () => {
    const vault = new WriteFailsVault();
    const revoke = vi.spyOn(vault, 'revoke');
    const issuer = new VaultCredentialIssuer(vault);

    await expect(issuer.issue(SID, CRED, 900)).rejects.toThrow(/vault write failed/);
    expect(revoke).toHaveBeenCalledWith(PATH);
  });

  it('does not mask the original error when cleanup also fails', async () => {
    const vault = new WrapFailsVault();
    vi.spyOn(vault, 'revoke').mockRejectedValue(new Error('cleanup down'));
    const issuer = new VaultCredentialIssuer(vault);

    await expect(issuer.issue(SID, CRED, 900)).rejects.toThrow(/vault read failed/);
  });

  it('revoke removes the secret and no further handle can be minted', async () => {
    const vault = new FakeVaultClient();
    const issuer = new VaultCredentialIssuer(vault);
    await issuer.issue(SID, CRED, 900);
    await issuer.revoke(SID);
    await expect(vault.read(PATH)).resolves.toBeNull();
    await expect(issuer.reissue(SID, 120)).resolves.toBeNull();
  });
});
