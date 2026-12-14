/**
 * Native AI HTTP surface.
 *
 * Two very different auth models share this prefix:
 *  - `/ai/keys*` is the ordinary user-authenticated control plane. A principal
 *    can only see or change THEIR OWN provider keys.
 *  - `/ai/chat` is called by the guest page, which has no OIDC session. It
 *    presents the session-scoped capability minted at rent time. The capability
 *    is validated in `AiService` against the exact session row and rental.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { AiError } from '../../ai/ai-service.js';
import { AiProviderError } from '../../ai/providers.js';
import type { ApiServices } from '../contracts.js';

function aiService(services: ApiServices) {
  if (!services.ai) throw new AiError(503, 'AI service unavailable');
  return services.ai;
}

export function registerAiRoutes(app: FastifyInstance, services: ApiServices): void {
  app.get('/ai/keys', async (req: FastifyRequest) => {
    const principal = await services.authenticator.authenticate(req);
    return { keys: await aiService(services).listKeys(principal.userId) };
  });

  app.put('/ai/keys/:provider', async (req: FastifyRequest, reply: FastifyReply) => {
    const principal = await services.authenticator.authenticate(req);
    const { provider } = req.params as { provider: string };
    const body = (req.body ?? {}) as { apiKey?: unknown };
    const summary = await aiService(services).setKey(principal.userId, provider, body.apiKey);
    return reply.code(200).send({
      provider: summary.provider,
      configured: true,
      keyFingerprint: summary.keyFingerprint,
      updatedAt: summary.updatedAt,
    });
  });

  app.delete('/ai/keys/:provider', async (req: FastifyRequest) => {
    const principal = await services.authenticator.authenticate(req);
    const { provider } = req.params as { provider: string };
    const deleted = await aiService(services).deleteKey(principal.userId, provider);
    return { provider, deleted };
  });

  app.post('/ai/chat', async (req: FastifyRequest, reply: FastifyReply) => {
    const header = req.headers.authorization;
    const bearer =
      typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const alternate = req.headers['x-dfap-ai-token'];
    const token = bearer ?? (typeof alternate === 'string' ? alternate : undefined);
    if (!token) {
      return reply.code(401).send({ error: 'missing AI session token' });
    }
    const body = (req.body ?? {}) as { messages?: unknown };
    try {
      const result = await aiService(services).chat(token, body.messages);
      return reply.code(200).send(result);
    } catch (err) {
      if (err instanceof AiProviderError) {
        // Upstream status/body stays in the log; the renter gets a stable,
        // non-enumerating answer.
        req.log.warn(
          { provider: err.provider, upstreamStatus: err.upstreamStatus },
          'AI provider call failed',
        );
        return reply.code(502).send({ error: 'ai_provider_unavailable' });
      }
      throw err;
    }
  });
}
