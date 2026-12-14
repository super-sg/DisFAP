import type { IncomingMessage, ServerResponse } from 'node:http';

/** Same-origin bridge so the browser never needs a separately exposed API URL. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let base: URL;
  try {
    base = new URL(process.env['DFAP_API_ORIGIN'] ?? '');
    if (base.protocol !== 'https:' && base.protocol !== 'http:') throw new Error('scheme');
  } catch {
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'api_not_configured', message: 'The DisFAP API is not connected yet.' }));
    return;
  }

  const path = req.url ?? '/';
  const target = new URL(path, `${base.origin}/`);
  if (target.origin !== base.origin) {
    res.statusCode = 400;
    res.end();
    return;
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (['host', 'connection', 'content-length', 'transfer-encoding'].includes(name) || value === undefined) continue;
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else headers.set(name, value);
  }

  try {
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const body = hasBody ? await readBody(req) : undefined;
    const upstream = await fetch(target, {
      method: req.method ?? 'GET',
      headers,
      redirect: 'manual',
      ...(body ? { body: Uint8Array.from(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    res.statusCode = upstream.status;
    upstream.headers.forEach((value, name) => {
      if (!['transfer-encoding', 'connection'].includes(name)) res.setHeader(name, value);
    });
    const cookies = upstream.headers.getSetCookie();
    if (cookies.length) res.setHeader('set-cookie', cookies);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    res.statusCode = error instanceof RangeError ? 413 : 502;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: error instanceof RangeError ? 'request_too_large' : 'api_unavailable' }));
  }
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += data.length;
    if (size > 128 * 1024) throw new RangeError('body too large');
    chunks.push(data);
  }
  return Buffer.concat(chunks);
}
