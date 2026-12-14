/**
 * A minimal, local mock of the pieces of Vault's HTTP API the control plane
 * uses: KV v2 write/read (with optional response wrapping), `sys/wrapping/unwrap`
 * (single-use), and metadata delete.
 *
 * It follows the documented KV v2 wire format precisely, because an
 * over-friendly mock is how the write-wrapping bug reached production-shaped
 * code in the first place:
 *
 *   POST /v1/<mount>/data/<path>  → `{ data: { created_time, version, … } }`
 *                                   (VERSION METADATA — never the secret)
 *   GET  /v1/<mount>/data/<path>  → `{ data: { data: <secret>, metadata: … } }`
 *   + X-Vault-Wrap-TTL            → `{ wrap_info: { token, ttl } }`; unwrapping
 *                                   returns the original response's `data`
 *   POST /v1/sys/wrapping/unwrap  → `{ data: <original response data> }`
 *
 * It exists so `HttpVaultClient` can be exercised over real HTTP without a
 * Vault cluster. It is NOT Vault: do not mistake passing against it for real
 * Vault integration. (See `vault-real.contract.test.ts` for the gated check.)
 */

import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

interface StoredSecret {
  data: Record<string, string>;
  version: number;
  createdTime: string;
}

interface WrapEntry {
  /** The `data` field of the original response, as Vault's cubbyhole holds it. */
  responseData: Record<string, unknown>;
  creationPath: string;
  expiresAtMs: number;
  used: boolean;
}

export interface SeenRequest {
  method: string;
  path: string;
  token?: string;
  namespace?: string;
  wrapTtl?: string;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class MockVaultServer {
  private readonly server: Server;
  private readonly wraps = new Map<string, WrapEntry>();
  private readonly kv = new Map<string, StoredSecret>();
  readonly seen: SeenRequest[] = [];

  /** Token the client must present for write/read/revoke (the API's own). */
  requiredToken = 'root-token';
  /** When set, every response is this status (a forced failure). */
  failStatus: number | null = null;
  /** Artificial latency before responding, for timeout tests. */
  delayMs = 0;
  addr = '';

  constructor() {
    this.server = createServer((req, res) => {
      // A client that times out aborts its socket while the handler may still
      // be sleeping. That is expected (see the timeout test): swallow the
      // resulting write/abort rejection instead of failing the whole suite
      // with Vitest's unhandled-error check.
      req.on('error', () => undefined);
      res.on('error', () => undefined);
      void this.handle(req, res).catch(() => undefined);
    });
    this.server.on('clientError', (_err, socket) => socket.destroy());
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    const { port } = this.server.address() as AddressInfo;
    this.addr = `http://127.0.0.1:${port}`;
    return this.addr;
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  has(path: string): boolean {
    return this.kv.has(path);
  }

  /** Force every outstanding wrap token to look expired. */
  expireAll(): void {
    for (const entry of this.wraps.values()) entry.expiresAtMs = 0;
  }

  private async readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    if (chunks.length === 0) return {};
    try {
      const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  private send(res: ServerResponse, status: number, body: unknown): void {
    // The requester may have aborted during the artificial delay.
    if (res.destroyed || res.writableEnded) return;
    try {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body ?? {}));
    } catch {
      /* client went away mid-response */
    }
  }

  /** Version metadata, the KV v2 write response (and read metadata) shape. */
  private metadataFor(entry: StoredSecret): Record<string, unknown> {
    return {
      created_time: entry.createdTime,
      custom_metadata: null,
      deletion_time: '',
      destroyed: false,
      version: entry.version,
    };
  }

  private wrap(data: Record<string, unknown>, path: string, ttlSeconds: number): string {
    const wrapToken = `s.mock.${randomBytes(8).toString('hex')}`;
    this.wraps.set(wrapToken, {
      responseData: data,
      creationPath: path,
      expiresAtMs: Date.now() + ttlSeconds * 1000,
      used: false,
    });
    return wrapToken;
  }

  private sendWrapped(res: ServerResponse, token: string, ttl: number, creationPath: string): void {
    this.send(res, 200, { wrap_info: { token, ttl, creation_path: creationPath, wrapped_accessor: '' } });
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://vault');
    const token = req.headers['x-vault-token'] as string | undefined;
    const namespace = req.headers['x-vault-namespace'] as string | undefined;
    const wrapTtl = req.headers['x-vault-wrap-ttl'] as string | undefined;
    this.seen.push({
      method: req.method ?? '',
      path: url.pathname,
      ...(token !== undefined ? { token } : {}),
      ...(namespace !== undefined ? { namespace } : {}),
      ...(wrapTtl !== undefined ? { wrapTtl } : {}),
    });

    if (this.delayMs > 0) await sleep(this.delayMs);
    if (this.failStatus !== null) {
      this.send(res, this.failStatus, { errors: ['forced failure'] });
      return;
    }

    // POST /v1/sys/wrapping/unwrap — authenticated by the wrap token itself.
    if (req.method === 'POST' && url.pathname === '/v1/sys/wrapping/unwrap') {
      const entry = token ? this.wraps.get(token) : undefined;
      if (!entry || entry.used || entry.expiresAtMs <= Date.now()) {
        this.send(res, 403, { errors: ['permission denied'] });
        return;
      }
      entry.used = true;
      // Vault returns the original wire-format response; only its `data` is
      // consumed by HttpVaultClient.
      this.send(res, 200, { data: entry.responseData });
      return;
    }

    // Everything else requires the API's own token.
    if (token !== this.requiredToken) {
      this.send(res, 403, { errors: ['permission denied'] });
      return;
    }

    const segs = url.pathname.split('/').filter(Boolean);

    // POST /v1/<mount>/data/<path...> — KV v2 write.
    if (req.method === 'POST' && segs[0] === 'v1' && segs[2] === 'data') {
      const path = segs.slice(3).join('/');
      const payload = await this.readBody(req);
      const data = (typeof payload['data'] === 'object' && payload['data'] !== null
        ? (payload['data'] as Record<string, string>)
        : {});
      const previous = this.kv.get(path);
      const entry: StoredSecret = {
        data: { ...data },
        version: (previous?.version ?? 0) + 1,
        createdTime: new Date().toISOString(),
      };
      this.kv.set(path, entry);
      const metadata = this.metadataFor(entry);

      if (wrapTtl !== undefined) {
        // Vault can wrap ANY response, including a write. What it wraps here is
        // metadata, not the secret — callers must not use this as a handle.
        const ttl = Number(wrapTtl);
        if (!Number.isFinite(ttl) || ttl <= 0) {
          this.send(res, 400, { errors: ['invalid wrap ttl'] });
          return;
        }
        this.sendWrapped(res, this.wrap(metadata, path, ttl), ttl, `${segs[1]}/data/${path}`);
        return;
      }

      this.send(res, 200, { data: metadata });
      return;
    }

    // DELETE /v1/<mount>/metadata/<path...> — destroy metadata + versions.
    // Outstanding wrap tokens are NOT invalidated: Vault already serialized the
    // response into the token's cubbyhole. (The app drops its in-memory handles
    // separately on teardown.)
    if (req.method === 'DELETE' && segs[0] === 'v1' && segs[2] === 'metadata') {
      this.kv.delete(segs.slice(3).join('/'));
      res.writeHead(204);
      res.end();
      return;
    }

    // GET /v1/<mount>/data/<path...> — KV v2 read.
    // With `X-Vault-Wrap-TTL`, Vault returns a response-wrapped READ handle and
    // no plaintext at all (the credential issuance/re-issuance path).
    if (req.method === 'GET' && segs[0] === 'v1' && segs[2] === 'data') {
      const path = segs.slice(3).join('/');
      const entry = this.kv.get(path);
      if (!entry) {
        this.send(res, 404, { errors: ['not found'] });
        return;
      }
      const readPayload = {
        data: { ...entry.data },
        metadata: this.metadataFor(entry),
      };

      if (wrapTtl !== undefined) {
        const ttl = Number(wrapTtl);
        if (!Number.isFinite(ttl) || ttl <= 0) {
          this.send(res, 400, { errors: ['invalid wrap ttl'] });
          return;
        }
        this.sendWrapped(res, this.wrap(readPayload, path, ttl), ttl, `${segs[1]}/data/${path}`);
        return;
      }

      this.send(res, 200, { data: readPayload });
      return;
    }

    this.send(res, 404, { errors: ['not found'] });
  }
}
