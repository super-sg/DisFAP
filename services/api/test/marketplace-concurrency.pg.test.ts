/**
 * PostgreSQL rental-generation concurrency checks.
 *
 * These run ONLY against a DISPOSABLE, freshly-migrated database selected by
 * `DFAP_TEST_DATABASE_URL`. Mocks cannot prove row-level CAS, the partial unique
 * index, or transactional rollback, so those guarantees are exercised here.
 *
 *   DFAP_TEST_DATABASE_URL=postgresql://... npx vitest run test/marketplace-concurrency.pg.test.ts
 *
 * Skipped (not failed) when the variable is absent.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Prisma, PrismaClient } from '@prisma/client';

import { buildApp } from '../src/app.js';
import type { ApiServices, SessionView } from '../src/http/contracts.js';
import { PrismaMarketplaceStore } from '../src/marketplace/prisma-license-store.js';

const url = process.env['DFAP_TEST_DATABASE_URL'];
const RUN = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
let seq = 0;
const nextId = (prefix: string): string => `${prefix}_${RUN}_${seq++}`;

describe.skipIf(!url)('PostgreSQL marketplace rental concurrency (disposable DB)', () => {
  let prisma: PrismaClient;
  let store: PrismaMarketplaceStore;

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url as string } } });
    store = new PrismaMarketplaceStore(prisma);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  async function createLicense(id = nextId('lic'), ownerId = nextId('owner')): Promise<string> {
    await prisma.softwareLicense.create({
      data: {
        id,
        ownerId,
        ownerName: 'PG Owner',
        softwareName: 'PG Concurrency App',
        version: '1',
        category: 'engineering',
        description: '',
        os: 'linux',
        hourlyRateUsd: new Prisma.Decimal(1),
        encryptedCredentials: {
          v: 2,
          algorithm: 'RSA-OAEP-SHA256',
          keyBits: 4096,
          keyFingerprint: 'pg-concurrency',
          cipherTextB64: 'x',
          encryptedAt: new Date().toISOString(),
        },
        keyFingerprint: 'pg-concurrency',
        templateId: 'tmpl_linux_dev',
      },
    });
    return id;
  }

  async function rent(licenseId: string, renteeId: string, sessionId: string) {
    expect(await store.claimAvailable(licenseId, renteeId)).toBe(true);
    return store.recordRental({
      licenseId,
      renteeId,
      sessionId,
      hoursRequested: 1,
      totalChargedUsd: 1,
    });
  }

  it('exactly one of many concurrent claims wins under row-level CAS', async () => {
    const licenseId = await createLicense();
    const results = await Promise.all(
      Array.from({ length: 16 }, (_, i) => store.claimAvailable(licenseId, `rentee_${i}`)),
    );

    expect(results.filter(Boolean)).toHaveLength(1);
    const row = await prisma.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } });
    expect(row.status).toBe('rented');
    expect(row.currentRentalId).toBeNull();
    expect(row.currentRenteeId).toMatch(/^rentee_\d+$/);
  });

  it('the partial unique index blocks a second open rental even after a forced release', async () => {
    const licenseId = await createLicense();
    const first = await rent(licenseId, 'rentee_a', nextId('ses'));

    // Simulate the old unsafe release path: status/pointer cleared while the
    // first rental is still open. Renter B can claim, but the DB must refuse a
    // second open rental row.
    await prisma.softwareLicense.update({
      where: { id: licenseId },
      data: { status: 'available', currentRenteeId: null, currentRentalId: null },
    });
    expect(await store.claimAvailable(licenseId, 'rentee_b')).toBe(true);

    await expect(
      store.recordRental({
        licenseId,
        renteeId: 'rentee_b',
        sessionId: nextId('ses'),
        hoursRequested: 1,
        totalChargedUsd: 1,
      }),
    ).rejects.toThrow();

    const open = await prisma.licenseRental.findMany({ where: { licenseId, endedAt: null } });
    expect(open.map((r) => r.id)).toEqual([first.id]);
  });

  it.each([
    ['different renter', 'rentee_a', 'rentee_b'],
    ['same renter', 'rentee_a', 'rentee_a'],
  ])('late completion cannot release a newer generation (%s)', async (_label, oldRenter, newRenter) => {
    const licenseId = await createLicense();
    const oldSession = nextId('ses_old');
    const oldRental = await rent(licenseId, oldRenter, oldSession);
    await store.completeForSession(oldSession);

    const newSession = nextId('ses_new');
    const newRental = await rent(licenseId, newRenter, newSession);
    expect(newRental.id).not.toBe(oldRental.id);

    // The old session's teardown runs again after the new rental exists.
    await store.completeForSession(oldSession);

    const license = await prisma.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } });
    expect(license.status).toBe('rented');
    expect(license.currentRenteeId).toBe(newRenter);
    expect(license.currentRentalId).toBe(newRental.id);
    expect((await prisma.licenseRental.findUniqueOrThrow({ where: { id: newRental.id } })).endedAt).toBeNull();
    expect((await prisma.licenseRental.findUniqueOrThrow({ where: { id: oldRental.id } })).endedAt).not.toBeNull();
  });

  it('concurrent and repeated completion of one session is idempotent', async () => {
    const licenseId = await createLicense();
    const sessionId = nextId('ses');
    await rent(licenseId, 'rentee_a', sessionId);

    await Promise.all(Array.from({ length: 8 }, () => store.completeForSession(sessionId)));
    await store.completeForSession(sessionId);

    const rental = await prisma.licenseRental.findUniqueOrThrow({ where: { sessionId } });
    expect(rental.endedAt).not.toBeNull();
    const license = await prisma.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } });
    expect(license.status).toBe('available');
    expect(license.currentRenteeId).toBeNull();
    expect(license.currentRentalId).toBeNull();
  });

  it('a failed license update rolls the rental completion back atomically', async () => {
    const licenseId = await createLicense();
    const sessionId = nextId('ses');
    const rental = await rent(licenseId, 'rentee_a', sessionId);

    const fn = `dfap_fail_license_${RUN}`;
    const trigger = `dfap_fail_license_${RUN}`;
    await prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION "${fn}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected license update failure'; END; $$`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER "${trigger}" BEFORE UPDATE ON "software_licenses" FOR EACH ROW WHEN (OLD."id" = '${licenseId}') EXECUTE FUNCTION "${fn}"()`,
    );

    try {
      await expect(store.completeForSession(sessionId)).rejects.toThrow(/injected/);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "software_licenses"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fn}"()`);
    }

    // Both writes share one transaction: the rental must NOT be ended when the
    // license release fails.
    const afterRental = await prisma.licenseRental.findUniqueOrThrow({ where: { id: rental.id } });
    expect(afterRental.endedAt).toBeNull();
    const license = await prisma.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } });
    expect(license.status).toBe('rented');
    expect(license.currentRentalId).toBe(rental.id);
  });

  it('owner release refuses a live session and completes only after it is terminal', async () => {
    const ownerId = nextId('owner');
    const renteeId = nextId('rentee');
    const licenseId = await createLicense(nextId('lic'), ownerId);
    const sessionId = nextId('ses');
    await rent(licenseId, renteeId, sessionId);

    let state: 'ready' | 'ended' = 'ready';
    const view: SessionView = {
      id: sessionId,
      orgId: 'org_pg',
      userId: renteeId,
      templateId: 'tmpl_linux_dev',
      instanceId: null,
      state,
      requestedAt: new Date(),
      readyAt: null,
      connectedAt: null,
      disconnectDeadlineAt: null,
      endedAt: null,
      endReason: null,
      billableSeconds: null,
    } as unknown as SessionView;

    const services = {
      authenticator: { authenticate: async () => ({ userId: ownerId, orgId: 'org_pg', role: 'owner' }) },
      createSession: async () => {
        throw new Error('not used');
      },
      endSession: async () => {
        throw new Error('not used');
      },
      getSession: async (sid: string) =>
        sid === sessionId ? ({ ...view, state } as unknown as SessionView) : null,
      handleWebhook: async () => ({ received: true, duplicate: false, type: 'test' }),
      marketplace: store,
    } as unknown as ApiServices;

    const app = buildApp(services, { rateLimits: false });
    try {
      const blocked = await app.inject({
        method: 'POST',
        url: `/api/marketplace/licenses/${licenseId}/release`,
      });
      expect(blocked.statusCode).toBe(409);
      expect((await prisma.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } })).status).toBe('rented');

      state = 'ended';
      const released = await app.inject({
        method: 'POST',
        url: `/api/marketplace/licenses/${licenseId}/release`,
      });
      expect(released.statusCode).toBe(200);
      const row = await prisma.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } });
      expect(row.status).toBe('available');
      expect(row.currentRentalId).toBeNull();
    } finally {
      await app.close();
    }
  });

  it('the reaper conditional release cannot free a freshly claimed license', async () => {
    const licenseId = await createLicense();
    expect(await store.claimAvailable(licenseId, 'rentee_new')).toBe(true);

    // A release planned before this claim must fail its freshness condition.
    expect(await store.releaseStaleClaim(licenseId, new Date(Date.now() - 60_000))).toBe(false);
    const row = await prisma.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } });
    expect(row.status).toBe('rented');
    expect(row.currentRenteeId).toBe('rentee_new');
  });
});
