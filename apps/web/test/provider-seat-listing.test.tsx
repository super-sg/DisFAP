import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ApiClient } from '../src/api/client.js';
import { LaunchPage } from '../src/session/LaunchPage.js';

describe('provider-seat listing in the renter catalog', () => {
  it('identifies the provider and tells renters to use their own assigned account', async () => {
    const api = {
      listLicenses: vi.fn(async () => [
        {
          id: 'lic_chatgpt',
          softwareName: 'Research ChatGPT seat',
          version: '1',
          category: 'productivity',
          description: 'Organization workspace seat',
          listingKind: 'ai-provider-seat' as const,
          aiProvider: 'chatgpt' as const,
          os: 'linux' as const,
          hourlyRateUsd: 2,
          ownerName: 'Research owner',
          status: 'available' as const,
          hsmKeyFingerprint: 'fingerprint',
        },
      ]),
      listTemplates: vi.fn(async () => []),
    } as unknown as ApiClient;

    render(<LaunchPage api={api} isOwner={false} onReady={vi.fn()} />);

    expect(await screen.findByText('ChatGPT seat')).toBeTruthy();
    expect(screen.getByText(/sign in with your own provider account/i)).toBeTruthy();
    expect(screen.getByText(/owner must assign your individual seat/i)).toBeTruthy();
  });
});
