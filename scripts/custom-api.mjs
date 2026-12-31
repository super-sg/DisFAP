import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

function invalid(message) {
  throw Object.assign(Error(message), { status: 400 });
}

const reserved = new BlockList();
for (const [network, mask] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
])
  reserved.addSubnet(network, mask);

export function customBase(value) {
  const message = 'Enter a public HTTPS API base URL without credentials, query parameters or a fragment.';
  if (typeof value !== 'string' || value.length > 1024 || !URL.canParse(value) || /[?#\\]/.test(value))
    invalid(message);
  const url = new URL(value);
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !host.includes('.') ||
    isIP(host) ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) ||
    /\.(internal|local|localhost|home|lan)$/.test(host)
  )
    invalid(message);
  return url.href.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

export async function publicAddress(host, resolve = lookup) {
  const rows = await resolve(host, { all: true, family: 4 });
  if (!rows.length || rows.some(({ address }) => isIP(address) !== 4 || reserved.check(address)))
    invalid('The custom API must resolve to a public IPv4 address.');
  return rows[0].address;
}

// Pin the checked address for this connection while preserving TLS hostname validation.
// Never follow a redirect with the owner's Authorization header.
export async function customRequest(endpoint, { method = 'GET', headers, body, signal }) {
  customBase(endpoint);
  const url = new URL(endpoint);
  const address = await publicAddress(url.hostname);
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method,
        headers,
        signal,
        family: 4,
        agent: false,
        lookup: (_host, _options, callback) => callback(null, address, 4),
      },
      (res) => {
        if (
          (res.statusCode >= 300 && res.statusCode < 400) ||
          res.statusCode === 204 ||
          res.statusCode === 205
        ) {
          res.destroy();
          reject(Error('Unexpected gateway response.'));
          return;
        }
        const chunks = res[Symbol.asyncIterator]();
        let size = 0;
        const stream = new ReadableStream({
          async pull(controller) {
            const chunk = await chunks.next();
            if (controller.desiredSize === null || controller.desiredSize === 0) return;
            if (chunk.done) return controller.close();
            size += chunk.value.length;
            if (size > 4 * 1024 * 1024) {
              res.destroy();
              throw Error('Gateway response too large.');
            }
            controller.enqueue(chunk.value);
          },
          cancel() { res.destroy(); },
        });
        resolve(
          new Response(stream, {
            status: res.statusCode,
            headers: { 'content-type': res.headers['content-type'] || 'application/json' },
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
