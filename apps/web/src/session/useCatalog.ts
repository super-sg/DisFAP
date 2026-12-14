import { useCallback, useEffect, useState } from 'react';

import type { MarketplaceLicense, WorkspaceTemplate } from '../api/client.js';
import type { ApiClient } from '../api/client.js';

/**
 * The catalog the launch page browses: rentable licenses and base workspaces.
 *
 * Both fetches are independent and non-fatal: an empty marketplace must not
 * stop someone launching a base workspace (and vice versa), so a failed load
 * degrades to `[]` for that list rather than blanking the page.
 */
export interface Catalog {
  licenses: MarketplaceLicense[] | null;
  templates: WorkspaceTemplate[] | null;
  loadError: string | null;
  /** Re-read the license list (e.g. after publishing a listing). */
  refreshLicenses: () => Promise<void>;
}

export function useCatalog(api: ApiClient): Catalog {
  const [licenses, setLicenses] = useState<MarketplaceLicense[] | null>(null);
  const [templates, setTemplates] = useState<WorkspaceTemplate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([api.listLicenses(), api.listTemplates()])
      .then(([licensesResult, templatesResult]) => {
        if (cancelled) return;
        setLicenses(licensesResult.status === 'fulfilled' ? licensesResult.value : []);
        setTemplates(templatesResult.status === 'fulfilled' ? templatesResult.value : []);
        const errors = [licensesResult, templatesResult]
          .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
          .map((result) => result.reason instanceof Error ? result.reason.message : 'Marketplace service unavailable');
        setLoadError(errors.length ? `Could not connect to the marketplace API: ${errors.join('; ')}` : null);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const refreshLicenses = useCallback(async () => {
    try {
      setLicenses(await api.listLicenses());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? `Could not refresh marketplace: ${err.message}` : 'Could not refresh marketplace');
    }
  }, [api]);

  return { licenses, templates, loadError, refreshLicenses };
}
