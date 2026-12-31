import { isDesktopProfile } from '../../cloud/desktop-apps.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { ApiServices } from '../contracts.js';
import { MAX_RENTAL_HOURS } from '../contracts.js';
import type { AiProvider, SoftwareCategory } from '../../marketplace/license-store.js';
import { isTerminal, type SessionState } from '../../state-machine.js';
import { normalizeApplicationUrl } from '../../guest/application-url.js';
import { requestContext } from '../request-context.js';

export function registerMarketplaceRoutes(app: FastifyInstance, services: ApiServices): void {
  const providerApplicationUrls: Record<AiProvider, string> = {
    chatgpt: 'https://chatgpt.com/',
    gemini: 'https://gemini.google.com/',
    claude: 'https://claude.ai/',
  };

  // --- GET /marketplace/licenses -------------------------------------------
  // Authenticated catalog: `ownerName` and availability are tenant-identifying,
  // so browsing requires a valid principal. Credentials are never returned
  // (only the HSM key fingerprint).
  app.get('/marketplace/licenses', async (req: FastifyRequest) => {
    await services.authenticator.authenticate(req);
    const query = (req.query ?? {}) as { category?: string };
    if (!services.marketplace) return [];
    const licenses = await services.marketplace.listAvailable(query.category);
    return licenses.map((lic) => ({
      id: lic.id,
      softwareName: lic.softwareName,
      version: lic.version,
      category: lic.category,
      description: lic.description,
      listingKind: lic.listingKind ?? 'software',
      aiProvider: lic.aiProvider ?? null,
      aiModel: lic.aiModel ?? null,
      os: lic.os,
      hourlyRateUsd: lic.hourlyRateUsd,
      ownerName: lic.ownerName,
      status: lic.status,
      maxDurationHours: lic.maxDurationHours ?? null,
      hsmKeyFingerprint: lic.encryptedCredentials.keyFingerprint,
    }));
  });

  // --- GET /marketplace/licenses/mine --------------------------------------
  // Owner dashboard. Scoped by the authenticated principal; a client cannot ask
  // for another owner's listings. Credentials are never included.
  app.get('/marketplace/licenses/mine', async (req: FastifyRequest) => {
    const principal = await services.authenticator.authenticate(req);
    if (!services.marketplace) return [];
    const [licenses, rentals] = await Promise.all([
      services.marketplace.listByOwner(principal.userId),
      services.marketplace.listRentalsByOwner(principal.userId),
    ]);
    const rentalByLicense = new Map<string, (typeof rentals)[number]>();
    for (const rental of rentals) {
      if (rental.endedAt === null) rentalByLicense.set(rental.licenseId, rental);
    }
    return licenses.map((lic) => {
      const activeRental = rentalByLicense.get(lic.id);
      return {
        id: lic.id,
        softwareName: lic.softwareName,
        version: lic.version,
        category: lic.category,
        description: lic.description,
        listingKind: lic.listingKind ?? 'software',
        aiProvider: lic.aiProvider ?? null,
        aiModel: lic.aiModel ?? null,
        studyId: lic.studyId ?? null,
        os: lic.os,
        hourlyRateUsd: lic.hourlyRateUsd,
        maxDurationHours: lic.maxDurationHours ?? null,
        status: lic.status,
        ownerName: lic.ownerName,
        createdAt: lic.createdAt,
        activeRental: activeRental
          ? {
              id: activeRental.id,
              renteeId: activeRental.renteeId,
              sessionId: activeRental.sessionId,
              hoursRequested: activeRental.hoursRequested,
              totalChargedUsd: activeRental.totalChargedUsd,
              startedAt: activeRental.startedAt,
            }
          : null,
      };
    });
  });

  // --- POST /marketplace/licenses ------------------------------------------
  app.post('/marketplace/licenses', async (req: FastifyRequest, reply: FastifyReply) => {
    const principal = await services.authenticator.authenticate(req);
    if (!services.marketplace || !services.hsm) {
      return reply.code(503).send({ error: 'Marketplace or HSM service unavailable' });
    }
    const body = (req.body ?? {}) as {
      softwareName?: unknown;
      version?: unknown;
      category?: unknown;
      description?: unknown;
      studyId?: unknown;
      os?: unknown;
      hourlyRateUsd?: unknown;
      maxDurationHours?: unknown;
      applicationProfile?: unknown;
      applicationUrl?: unknown;
      aiProvider?: unknown;
      aiModel?: unknown;
      native?: unknown;
      credentials?: { username?: unknown; password?: unknown; privateKey?: unknown; demoOnly?: unknown };
    };

    if (typeof body.softwareName !== 'string' || body.softwareName === '') {
      return reply.code(400).send({ error: 'softwareName is required' });
    }
    if (body.softwareName.length > 200) {
      return reply.code(400).send({ error: 'softwareName is too long' });
    }
    // A negative or non-finite rate would invert or corrupt the rental ledger,
    // so it is rejected rather than coerced to a default.
    if (
      body.hourlyRateUsd !== undefined &&
      (typeof body.hourlyRateUsd !== 'number' ||
        !Number.isFinite(body.hourlyRateUsd) ||
        body.hourlyRateUsd <= 0 ||
        body.hourlyRateUsd > 1_000)
    ) {
      return reply.code(400).send({ error: 'hourlyRateUsd must be a number between 0 and 1000' });
    }
    if (
      body.category !== undefined &&
      !['engineering', 'design', 'development', 'data-science', 'productivity'].includes(body.category as string)
    ) {
      return reply.code(400).send({ error: 'category is not recognised' });
    }
    if (
      body.maxDurationHours !== undefined &&
      (typeof body.maxDurationHours !== 'number' ||
        !Number.isInteger(body.maxDurationHours) ||
        body.maxDurationHours < 1 ||
        body.maxDurationHours > (services.pilotUsage ? 1 : MAX_RENTAL_HOURS))
    ) {
      return reply
        .code(400)
        .send({ error: `maxDurationHours must be an integer between 1 and ${services.pilotUsage ? 1 : MAX_RENTAL_HOURS}` });
    }
    if (body.os !== undefined && body.os !== 'windows' && body.os !== 'linux') {
      return reply.code(400).send({ error: "os must be 'windows' or 'linux'" });
    }
    if (
      body.applicationProfile !== undefined &&
      !isDesktopProfile(body.applicationProfile) && body.applicationProfile !== 'web-browser'
    ) {
      return reply.code(400).send({ error: 'Unsupported applicationProfile' });
    }
    if (
      body.aiProvider !== undefined &&
      body.aiProvider !== 'chatgpt' && body.aiProvider !== 'gemini' && body.aiProvider !== 'claude'
    ) {
      return reply.code(400).send({ error: 'aiProvider must be chatgpt, gemini, or claude' });
    }
    if (body.aiProvider !== undefined && body.applicationProfile !== 'web-browser') {
      return reply.code(400).send({ error: 'aiProvider requires the web-browser application profile' });
    }
    if (body.native !== undefined && typeof body.native !== 'boolean') {
      return reply.code(400).send({ error: 'native must be a boolean' });
    }
    const isNative = body.native === true;
    if (isNative) {
      if (body.applicationProfile !== 'web-browser') {
        return reply.code(400).send({ error: 'native AI listings require the web-browser application profile' });
      }
      if (body.aiProvider === undefined) {
        return reply.code(400).send({ error: 'native AI listings require an aiProvider' });
      }
      if (body.applicationUrl !== undefined) {
        return reply.code(400).send({ error: 'native AI listings do not take an applicationUrl' });
      }
      if (body.credentials !== undefined) {
        return reply.code(400).send({ error: 'native AI listings must not include account credentials' });
      }
    }
    if (
      body.aiModel !== undefined &&
      (typeof body.aiModel !== 'string' ||
        body.aiModel.length === 0 ||
        body.aiModel.length > 128 ||
        !/^[A-Za-z0-9._:/-]+$/.test(body.aiModel))
    ) {
      return reply.code(400).send({ error: 'aiModel must be a model identifier of at most 128 characters' });
    }
    if (body.aiModel !== undefined && !isNative) {
      return reply.code(400).send({ error: 'aiModel is only valid for native AI listings' });
    }
    let applicationUrl: string | undefined;
    if (body.applicationProfile === 'web-browser') {
      if (body.os !== 'linux') {
        return reply.code(400).send({ error: 'web-browser listings must use a linux workspace' });
      }
      if (body.credentials !== undefined) {
        return reply.code(400).send({ error: 'custom AI app listings must not include account credentials' });
      }
      if (body.aiProvider !== undefined && body.applicationUrl !== undefined && !isNative) {
        return reply.code(400).send({ error: 'provider-seat listings use the provider sign-in URL' });
      }
      if (isNative) {
        // The owner must have a stored key before the listing is advertised.
        if (!services.ai) return reply.code(503).send({ error: 'AI service unavailable' });
        const keys = await services.ai.listKeys(principal.userId);
        if (!keys.some((key) => key.provider === body.aiProvider)) {
          return reply
            .code(400)
            .send({ error: 'configure the provider API key before publishing a native AI listing' });
        }
      } else if (body.aiProvider !== undefined) {
        applicationUrl = providerApplicationUrls[body.aiProvider as AiProvider];
      } else {
        const normalizedUrl = normalizeApplicationUrl(body.applicationUrl);
        if (!normalizedUrl) {
          return reply.code(400).send({ error: 'web-browser listings require an applicationUrl' });
        }
        applicationUrl = normalizedUrl;
      }
    } else if (isDesktopProfile(body.applicationProfile)) {
      if (body.credentials !== undefined || body.applicationUrl !== undefined) {
        return reply.code(400).send({ error: 'Desktop apps use a generated login and take no URL' });
      }
    } else {
      if (!body.credentials || typeof body.credentials.username !== 'string' || body.credentials.username === '') {
        return reply.code(400).send({ error: 'credentials with username required' });
      }
      if (body.credentials.username.length > 128) {
        return reply.code(400).send({ error: 'credentials.username is too long' });
      }
      if (typeof body.credentials.password === 'string' && body.credentials.password.length > 1024) {
        return reply.code(400).send({ error: 'credentials.password is too long' });
      }
      if (typeof body.credentials.privateKey === 'string' && body.credentials.privateKey.length > 16_384) {
        return reply.code(400).send({ error: 'credentials.privateKey is too long' });
      }
      if (body.credentials.demoOnly !== undefined && typeof body.credentials.demoOnly !== 'boolean') {
        return reply.code(400).send({ error: 'credentials.demoOnly must be a boolean' });
      }
    }
    if (isDesktopProfile(body.applicationProfile) && body.os !== 'linux') {
      return reply.code(400).send({ error: 'Desktop app listings must use a linux workspace' });
    }
    if (typeof body.description === 'string' && body.description.length > 2_000) {
      return reply.code(400).send({ error: 'description is too long' });
    }
    if (
      body.studyId !== undefined &&
      (typeof body.studyId !== 'string' || body.studyId.trim() === '' || body.studyId.length > 128)
    ) {
      return reply.code(400).send({ error: 'studyId must be a non-empty string of at most 128 characters' });
    }

    // Layer 2: encrypt only guest credentials. Browser listings have no shared
    // provider login; their launch URL and study metadata stay separate.
    const listingSecret =
      body.applicationProfile !== undefined
        ? { appProfile: body.applicationProfile }
        : {
            username: body.credentials!.username as string,
            ...(typeof body.credentials!.password === 'string' ? { password: body.credentials!.password } : {}),
            ...(typeof body.credentials!.privateKey === 'string' ? { privateKey: body.credentials!.privateKey } : {}),
            ...(body.credentials!.demoOnly !== undefined ? { demoOnly: body.credentials!.demoOnly } : {}),
          };
    const encrypted = services.hsm.encrypt(
      JSON.stringify(listingSecret),
    );

    const license = await services.marketplace.create(principal.userId, {
      softwareName: body.softwareName,
      version: typeof body.version === 'string' ? body.version : '1.0',
      category: (body.category as SoftwareCategory) ?? 'productivity',
      description: typeof body.description === 'string' ? body.description : '',
      listingKind:
        isNative
          ? 'ai-native'
          : body.aiProvider !== undefined
            ? 'ai-provider-seat'
            : body.applicationProfile === 'web-browser'
              ? 'custom-ai-app'
              : 'software',
      ...(body.aiProvider !== undefined ? { aiProvider: body.aiProvider as AiProvider } : {}),
      ...(isNative && typeof body.aiModel === 'string' ? { aiModel: body.aiModel } : {}),
      ...(applicationUrl ? { applicationUrl } : {}),
      ...(typeof body.studyId === 'string' ? { studyId: body.studyId.trim() } : {}),
      os: body.os === 'windows' ? 'windows' : 'linux',
      hourlyRateUsd: typeof body.hourlyRateUsd === 'number' ? body.hourlyRateUsd : 5.0,
      ...(services.pilotUsage ? { maxDurationHours: 1 } : typeof body.maxDurationHours === 'number'
        ? { maxDurationHours: body.maxDurationHours }
        : {}),
      ownerName: `Owner (${principal.userId})`,
      encryptedCredentials: encrypted,
    });

    return reply.code(201).send({
      id: license.id,
      softwareName: license.softwareName,
      version: license.version,
      category: license.category,
      hourlyRateUsd: license.hourlyRateUsd,
      status: license.status,
      listingKind: license.listingKind ?? 'software',
      aiProvider: license.aiProvider ?? null,
      aiModel: license.aiModel ?? null,
      hsmKeyFingerprint: encrypted.keyFingerprint,
    });
  });

  // --- POST /marketplace/rent ----------------------------------------------
  app.post('/marketplace/rent', async (req: FastifyRequest, reply: FastifyReply) => {
    const principal = await services.authenticator.authenticate(req);
    if (!services.orchestrator) {
      return reply.code(503).send({ error: 'Two-thread orchestrator unavailable' });
    }
    const body = (req.body ?? {}) as { licenseId?: unknown; hoursRequested?: unknown };
    if (typeof body.licenseId !== 'string' || body.licenseId === '') {
      return reply.code(400).send({ error: 'licenseId is required' });
    }

    // Bounded, integral, finite. A negative or infinite duration previously
    // flowed into the charge (`hourlyRate * hours`) and the lease expiry, so a
    // crafted body could bill an absurd amount or create a lease that never
    // ends. Validate at the trust boundary rather than trusting the UI.
    const hoursRequested = body.hoursRequested === undefined ? 1 : body.hoursRequested;
    if (
      typeof hoursRequested !== 'number' ||
      !Number.isInteger(hoursRequested) ||
      hoursRequested < 1 ||
      hoursRequested > (services.pilotUsage ? 1 : MAX_RENTAL_HOURS)
    ) {
      return reply
        .code(400)
        .send({ error: `hoursRequested must be an integer between 1 and ${services.pilotUsage ? 1 : MAX_RENTAL_HOURS}` });
    }

    // Listing-level cap chosen by the owner. Enforced before the claim/VM so an
    // over-long request is a clean 400, never a session the owner did not offer.
    const listing = services.marketplace ? await services.marketplace.findById(body.licenseId) : null;
    if (
      listing?.maxDurationHours !== null &&
      listing?.maxDurationHours !== undefined &&
      hoursRequested > listing.maxDurationHours
    ) {
      return reply
        .code(400)
        .send({ error: `this listing is available for at most ${listing.maxDurationHours} hour(s)` });
    }

    const result = await services.orchestrator.rentAndOrchestrate(principal, {
      licenseId: body.licenseId,
      hoursRequested,
      ...requestContext(req),
    });

    return reply.code(201).send(result);
  });

  // --- POST /marketplace/licenses/:id/release ------------------------------
  // Object-level authorization: ONLY the license owner may restore a paused
  // listing, or finish cleanup for a rental whose session is already terminal,
  // to `available`. Licenses carry no org, so no admin/owner role from another
  // tenant can be safely scoped to this object.
  //
  // An ACTIVE rental is never released here: doing so would advertise a license
  // whose VM and credentials are still in use. Ending access is an explicit
  // session operation (`DELETE /sessions/:id`), which runs the full VM/Vault/
  // usage/rental teardown. If the session is already terminal, this endpoint
  // completes the exact rental generation as a recovery path.
  app.post('/marketplace/licenses/:id/release', async (req: FastifyRequest, reply: FastifyReply) => {
    const principal = await services.authenticator.authenticate(req);
    if (!services.marketplace) {
      return reply.code(503).send({ error: 'Marketplace unavailable' });
    }
    const { id } = req.params as { id: string };
    const license = await services.marketplace.findById(id);
    if (!license) return reply.code(404).send({ error: 'license not found' });
    if (license.ownerId !== principal.userId) {
      return reply.code(403).send({ error: 'only the license owner can release a license' });
    }

    if (license.status === 'available' && license.currentRentalId === null) {
      return reply.code(200).send({ id, status: 'available' });
    }

    if (license.status === 'paused') {
      if (!(await services.marketplace.releasePaused(id))) {
        return reply.code(409).send({ error: 'license state changed; retry release' });
      }
      return reply.code(200).send({ id, status: 'available' });
    }

    if (license.status === 'available') {
      return reply.code(409).send({
        error: 'license is available but still names a rental generation; refuse inconsistent state',
      });
    }

    // Rented: never flip availability while a claim or live session exists.
    const rental = await services.marketplace.findCurrentRental(id);
    if (!rental) {
      return reply.code(409).send({
        error: 'license has an active claim with no completed rental; wait for session teardown or the rental reaper',
      });
    }
    const session = await services.getSession(rental.sessionId).catch(() => null);
    if (!session || !isTerminal(session.state as SessionState)) {
      return reply.code(409).send({
        error: 'license has an active rental; end its session first with DELETE /sessions/:id',
      });
    }

    // The session is terminal, so closing its exact generation is recovery,
    // not termination. The store only releases when currentRentalId still
    // points at this rental; a newer generation is never touched.
    await services.marketplace.completeForSession(rental.sessionId);
    const current = await services.marketplace.findById(id);
    if (current?.status !== 'available' || current.currentRentalId !== null) {
      return reply.code(409).send({ error: 'a newer rental generation owns this license' });
    }
    return reply.code(200).send({ id, status: 'available' });
  });
}
