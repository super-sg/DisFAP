import { it, expect, vi } from 'vitest';
import { expirePilot } from '../src/sessions/pilot.js';

it('enforces an absolute one-hour deadline from request, across reconnects', async () => {
  const findMany = vi.fn(async () => [{ id: 'session-a' }]);
  const end = vi.fn(async () => {});
  await expirePilot({ session: { findMany } } as never, end, 7200000);
  expect(findMany).toHaveBeenCalledWith({
    where: { state: { notIn: ['ended', 'failed', 'terminating'] }, requestedAt: { lte: new Date(3600000) } },
    select: { id: true },
  });
  expect(end).toHaveBeenCalledWith('session-a');
});
