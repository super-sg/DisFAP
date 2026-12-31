export type User = { id: string; name: string; email: string };

// Prevent a stale tab from acting under a replacement session cookie.
let accountId: string | undefined;
export function setAccountId(id: string | undefined) {
  accountId = id;
}

export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    ...(signal && { signal }),
    headers: {
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(accountId && path !== '/api/local/me' && { 'x-disfap-account': accountId }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!response.ok) throw new Error(data.message || data.error || 'Request failed (' + response.status + ')');
  return data as T;
}
