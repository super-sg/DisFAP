import type { PrismaClient } from '../db/client.js';

export const pilotDurationMs = 60 * 60_000;
export const bootBudgetMs = 8 * 60_000;

export async function pilotUsage(db: PrismaClient, orgId: string) {
  const select = {
    id: true,
    licenseId: true,
    userId: true,
    state: true,
    requestedAt: true,
    readyAt: true,
    connectedAt: true,
    endedAt: true,
    billableSeconds: true,
    endReason: true,
    template: { select: { name: true } },
  } as const;
  const [active, history] = await Promise.all([
    db.session.findMany({ where: { orgId, endedAt: null }, select, orderBy: { requestedAt: 'desc' } }),
    db.session.findMany({
      where: { orgId, endedAt: { not: null } },
      select,
      orderBy: { requestedAt: 'desc' },
      take: 50,
    }),
  ]);
  const rows = [...active, ...history];
  const names = await db.softwareLicense.findMany({
    where: { id: { in: rows.flatMap((s) => (s.licenseId ? [s.licenseId] : [])) } },
    select: { id: true, softwareName: true },
  });
  return rows.map(({ licenseId, template, ...s }) => ({
    ...s,
    name: names.find((n) => n.id === licenseId)?.softwareName ?? template.name,
    expiresAt: new Date(s.requestedAt.getTime() + pilotDurationMs),
    bootUntil: new Date(s.requestedAt.getTime() + bootBudgetMs),
  }));
}

export async function expirePilot(db: PrismaClient, end: (id: string) => Promise<unknown>, now = Date.now()) {
  const expired = await db.session.findMany({
    where: {
      state: { notIn: ['ended', 'failed', 'terminating'] },
      requestedAt: { lte: new Date(now - pilotDurationMs) },
    },
    select: { id: true },
  });
  await Promise.all(expired.map((s) => end(s.id)));
}
