import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { UnifiedMarketplace } from '../src/local/UnifiedMarketplace.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

it('keeps AWS behind an explicit start and ends a provisioning session in the new marketplace', async () => {
  const writes: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      if (init.method && init.method !== 'GET') writes.push(init.method + ' ' + path);
      if (path === '/api/marketplace/licenses')
        return Response.json([
          {
            id: 'writer',
            softwareName: 'LibreOffice Writer',
            os: 'linux',
            maxDurationHours: 1,
            hourlyRateUsd: 0.05,
            status: 'available',
            version: 'Ubuntu',
          },
        ]);
      if (path === '/api/marketplace/rent') {
        expect(JSON.parse(String(init.body))).toEqual({ licenseId: 'writer', hoursRequested: 1 });
        return Response.json({ sessionId: 'test123' });
      }
      if (path === '/api/sessions/test123') return Response.json({ state: 'allocating' });
      if (path === '/api/templates') return Response.json([{ name: 'Ubuntu', id: 'ubuntu', os: 'linux' }]);
      return Response.json({ user: null, offers: [], listings: [] });
    }),
  );
  render(<UnifiedMarketplace />);
  fireEvent.click(screen.getByText('Explore software'));
  fireEvent.click(await screen.findByRole('button', { name: 'Open LibreOffice Writer' }));
  expect(writes).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: /Start (AWS )?session/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'End session' }));
  await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
  expect(writes).toEqual(['POST /api/marketplace/rent', 'DELETE /api/sessions/test123']);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Compute' }));
  });
  expect(screen.getByRole('button', { name: 'Open Ubuntu' })).toBeTruthy();
  expect(screen.queryByText('LibreOffice Writer')).toBeNull();
});
