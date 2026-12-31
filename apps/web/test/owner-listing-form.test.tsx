import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ApiClient, CreateLicenseRequest } from '../src/api/client.js';
import { OwnerListingForm } from '../src/session/OwnerListingForm.js';

describe('OwnerListingForm custom AI app', () => {
  it('publishes a selected desktop without account secrets or AI settings', async () => {
    const createLicense = vi.fn(async (_input: CreateLicenseRequest) => ({ id: 'desktop' }));
    render(<OwnerListingForm api={{ createLicense } as unknown as ApiClient} onPublished={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /List another app/i }));
    fireEvent.change(screen.getByLabelText('Application profile'), { target: { value: 'gimp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish Listing' }));
    await waitFor(() => expect(createLicense).toHaveBeenCalledOnce());
    const request = createLicense.mock.calls[0]![0];
    expect(request).toMatchObject({ softwareName: 'GIMP', applicationProfile: 'gimp', os: 'linux' });
    expect(request).not.toHaveProperty('credentials');
    expect(request).not.toHaveProperty('aiProvider');
    expect(request).not.toHaveProperty('applicationUrl');
  });

  it('requires an HTTPS app URL and publishes the app launch settings', async () => {
    const createLicense = vi.fn(async (_input: CreateLicenseRequest) => ({
      id: 'lic_1',
      softwareName: 'Custom AI research app',
      version: 'Custom app',
      category: 'productivity',
      hourlyRateUsd: 2.5,
      status: 'available',
      hsmKeyFingerprint: 'fingerprint',
    }));
    const onPublished = vi.fn();

    render(
      <OwnerListingForm
        api={{ createLicense, listAiKeys: vi.fn(async () => []) } as unknown as ApiClient}
        onPublished={onPublished}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /List another app/i }));

    // The owner-hosted option names a concrete, runnable app (see the LibreChat runbook).
    expect(screen.getByRole('option', { name: /LibreChat/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Publish Listing' }));
    expect((await screen.findByRole('alert')).textContent).toContain('valid HTTPS URL');
    expect(createLicense).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Your custom AI app URL'), {
      target: { value: 'https://research.example/app' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish Listing' }));

    await waitFor(() => {
      expect(createLicense).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationProfile: 'web-browser',
          applicationUrl: 'https://research.example/app',
        }),
      );
    });
    await waitFor(() => expect(onPublished).toHaveBeenCalledWith('lic_1'));
  });

  it('publishes a provider seat without collecting account credentials', async () => {
    const createLicense = vi.fn(async (_input: CreateLicenseRequest) => ({
      id: 'lic_gemini',
      softwareName: 'Gemini research seat',
      version: '1',
      category: 'productivity',
      hourlyRateUsd: 2.5,
      status: 'available',
      hsmKeyFingerprint: 'fingerprint',
    }));

    render(
      <OwnerListingForm
        api={{ createLicense, listAiKeys: vi.fn(async () => []) } as unknown as ApiClient}
        onPublished={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /List another app/i }));
    fireEvent.change(screen.getByLabelText('AI access type'), { target: { value: 'gemini' } });
    expect(screen.getByText(/invite that renter/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Publish Listing' }));

    await waitFor(() => {
      expect(createLicense).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationProfile: 'web-browser',
          aiProvider: 'gemini',
        }),
      );
    });
    expect(createLicense.mock.calls[0]![0]).not.toHaveProperty('credentials');
    expect(createLicense.mock.calls[0]![0]).not.toHaveProperty('applicationUrl');
  });

  it('publishes a native AI listing with just the provider and no model, URL or credentials', async () => {
    const createLicense = vi.fn(async (_input: CreateLicenseRequest) => ({
      id: 'lic_native',
      softwareName: 'Native AI',
      version: '1',
      category: 'productivity',
      hourlyRateUsd: 2.5,
      status: 'available',
      hsmKeyFingerprint: 'fingerprint',
    }));
    const listAiKeys = vi.fn(async () => [
      { provider: 'chatgpt' as const, keyFingerprint: 'fp', updatedAt: new Date().toISOString() },
    ]);

    render(
      <OwnerListingForm
        api={{ createLicense, listAiKeys } as unknown as ApiClient}
        onPublished={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Create an AI agent/i }));
    expect(screen.queryByLabelText(/Model/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Publish AI agent' }));

    await waitFor(() => {
      expect(createLicense).toHaveBeenCalledWith(
        expect.objectContaining({
          native: true,
          aiProvider: 'chatgpt',
          applicationProfile: 'web-browser',
        }),
      );
    });
    expect(createLicense.mock.calls[0]![0]).not.toHaveProperty('aiModel');
    expect(createLicense.mock.calls[0]![0]).not.toHaveProperty('applicationUrl');
    expect(createLicense.mock.calls[0]![0]).not.toHaveProperty('credentials');
  });
});
