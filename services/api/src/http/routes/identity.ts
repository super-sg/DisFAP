import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { ApiServices } from '../contracts.js';

/** Return the authenticated caller's server-resolved role. Never accept a role from the browser. */
export function registerIdentityRoutes(app: FastifyInstance, services: ApiServices): void {
  app.get('/identity/me', async (req: FastifyRequest) => {
    const principal = await services.authenticator.authenticate(req);
    return {
      userId: principal.userId,
      orgId: principal.orgId,
      role: principal.role,
    };
  });
}
