/** Normalize an owner-provided app URL without accepting credentials or non-HTTPS destinations. */
export function normalizeApplicationUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2_048) return null;

  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
    const normalized = url.href;
    return normalized.length <= 2_048 ? normalized : null;
  } catch {
    return null;
  }
}
