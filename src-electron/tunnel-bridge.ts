import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RemoteTunnelRouteRule } from '@nimiplatform/kit/shell/electron/main';
import { NOTEBOOK_ROUTES, findNotebookRoute } from './notebook-contract.js';

export type OpenNotebookManifestTunnelRoute = {
  readonly path: string;
  readonly methods: readonly string[];
  readonly kind: 'http';
};

export interface TunnelAuthForwarderOptions {
  readonly targetOrigin: string;
  readonly token: string;
  readonly routes?: readonly RemoteTunnelRouteRule[];
}

export interface TunnelAuthForwarder {
  readonly baseUrl: string;
  close(): Promise<void>;
}

const FORBIDDEN_REQUEST_HEADERS = new Set([
  'origin',
  'referer',
  'cookie',
  'authorization',
]);

const STRIPPED_UPSTREAM_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'cookie',
  'authorization',
  'origin',
  'referer',
  'x-notebook-process',
]);

function buildManifestTunnelRoutes(): readonly OpenNotebookManifestTunnelRoute[] {
  const byPath = new Map<string, string[]>();
  for (const entry of NOTEBOOK_ROUTES) {
    const tunnelPath = `/api${entry.path.replace(/\{(\w+)\}/g, ':$1')}`;
    const methods = byPath.get(tunnelPath) ?? [];
    if (!methods.includes(entry.method)) {
      methods.push(entry.method);
    }
    byPath.set(tunnelPath, methods);
  }
  return Array.from(byPath.entries(), ([routePath, methods]) => ({
    path: routePath,
    methods,
    kind: 'http' as const,
  }));
}

export const OPEN_NOTEBOOK_MANIFEST_TUNNEL_ROUTES: readonly OpenNotebookManifestTunnelRoute[] = buildManifestTunnelRoutes();

export const OPEN_NOTEBOOK_TUNNEL_ROUTES: readonly RemoteTunnelRouteRule[] =
  OPEN_NOTEBOOK_MANIFEST_TUNNEL_ROUTES.map((route) => ({
    path: route.path,
    methods: route.methods,
    websocket: false,
  }));

function hasForbiddenBrowserHeader(headers: http.IncomingHttpHeaders): boolean {
  for (const name of Object.keys(headers)) {
    const lower = name.toLowerCase();
    if (FORBIDDEN_REQUEST_HEADERS.has(lower) || lower.startsWith('sec-fetch-')) {
      return true;
    }
  }
  return false;
}

function hasPathTraversal(rawPath: string): boolean {
  if (rawPath.includes('\\') || rawPath.includes('\0')) return true;
  const lowered = rawPath.toLowerCase();
  if (lowered.includes('%2e') || lowered.includes('%2f') || lowered.includes('%5c')) {
    return true;
  }
  const segments = rawPath.split('/');
  return segments.some((segment) => segment === '.' || segment === '..');
}

function buildForwardHeaders(
  incoming: http.IncomingHttpHeaders,
  token: string,
  targetHost: string,
): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (STRIPPED_UPSTREAM_HEADERS.has(lower) || lower.startsWith('sec-') || lower.startsWith('x-nimi-')) {
      continue;
    }
    headers[lower] = value;
  }
  headers.host = targetHost;
  headers['x-notebook-process'] = token;
  return headers;
}

function writeJsonError(res: http.ServerResponse, statusCode: number, code: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = JSON.stringify({ error: code });
  res.writeHead(statusCode, {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(body)),
    'cache-control': 'no-store',
  });
  res.end(body);
}

/**
 * Localhost-only bridge between Kit's `startLocalAppTunnel` proxy and the
 * private Open Notebook Python FastAPI backend. Enforces exact Host, rejects
 * browser CSRF headers and path traversal, checks the closed route allowlist,
 * injects `x-notebook-process`, and strips `set-cookie` from responses.
 */
export async function createTunnelAuthForwarder(
  options: TunnelAuthForwarderOptions,
): Promise<TunnelAuthForwarder> {
  const { REMOTE_TUNNEL_STREAM_KIND, matchTunnelRoute } = await import('@nimiplatform/kit/shell/electron/main');
  const target = new URL(options.targetOrigin);
  if (
    target.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(target.hostname.toLowerCase())
  ) {
    throw new Error('OPEN_NOTEBOOK_TUNNEL_TARGET_MUST_BE_LOOPBACK');
  }
  const routes = options.routes ?? OPEN_NOTEBOOK_TUNNEL_ROUTES;
  let expectedHost = '';

  const server = http.createServer((req, res) => {
    const incomingHost = String(req.headers.host || '').toLowerCase();
    if (!expectedHost || incomingHost !== expectedHost) {
      writeJsonError(res, 403, 'NOTEBOOK_TUNNEL_HOST_DENIED');
      return;
    }
    if (hasForbiddenBrowserHeader(req.headers)) {
      writeJsonError(res, 403, 'NOTEBOOK_TUNNEL_FORBIDDEN_HEADER');
      return;
    }
    const rawUrl = req.url || '/';
    const queryIndex = rawUrl.indexOf('?');
    const rawPath = queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
    if (hasPathTraversal(rawPath)) {
      writeJsonError(res, 403, 'NOTEBOOK_TUNNEL_INVALID_PATH');
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl, 'http://127.0.0.1');
    } catch {
      writeJsonError(res, 400, 'NOTEBOOK_TUNNEL_INVALID_URL');
      return;
    }
    const method = (req.method || 'GET').toUpperCase();
    if (!matchTunnelRoute(routes, REMOTE_TUNNEL_STREAM_KIND.HTTP, method, parsed.pathname)) {
      writeJsonError(res, 403, 'NOTEBOOK_TUNNEL_ROUTE_DENIED');
      return;
    }
    try {
      if (!parsed.pathname.startsWith('/api/')) {
        throw new Error('NOTEBOOK_OPERATION_UNAVAILABLE');
      }
      findNotebookRoute(method, parsed.pathname.slice(4));
    } catch {
      writeJsonError(res, 403, 'NOTEBOOK_TUNNEL_ROUTE_DENIED');
      return;
    }

    const upstreamReq = http.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        method,
        path: `${parsed.pathname}${parsed.search}`,
        headers: buildForwardHeaders(req.headers, options.token, target.host),
      },
      (upstreamRes) => {
        const responseHeaders: http.OutgoingHttpHeaders = {};
        for (const [key, value] of Object.entries(upstreamRes.headers)) {
          if (value === undefined) continue;
          const lower = key.toLowerCase();
          if (lower === 'set-cookie' || lower === 'connection' || lower === 'keep-alive') {
            continue;
          }
          responseHeaders[lower] = value;
        }
        res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders);
        upstreamRes.pipe(res);
      },
    );

    upstreamReq.on('error', () => {
      writeJsonError(res, 502, 'NOTEBOOK_TUNNEL_UPSTREAM_UNAVAILABLE');
    });

    res.on('close', () => {
      if (!res.writableEnded) {
        upstreamReq.destroy();
      }
    });

    req.pipe(upstreamReq);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  expectedHost = `127.0.0.1:${address.port}`;
  const baseUrl = `http://${expectedHost}`;

  return {
    baseUrl,
    close() {
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}
