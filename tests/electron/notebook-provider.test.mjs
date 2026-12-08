import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { findNotebookRoute } from '../../dist-electron/notebook-contract.js';
import {
  OPEN_NOTEBOOK_MANIFEST_TUNNEL_ROUTES,
  OPEN_NOTEBOOK_TUNNEL_ROUTES,
  createTunnelAuthForwarder,
} from '../../dist-electron/tunnel-bridge.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function httpRequest(baseUrl, reqPath, options = {}) {
  const url = new URL(reqPath, baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port,
        method: options.method || 'GET',
        path: `${url.pathname}${url.search}`,
        headers: options.headers || {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function fixture(t) {
  const requests = [];
  let streamClosed = false;
  const server = http.createServer(async (req, res) => {
    requests.push(req.url);
    assert.equal(req.headers['x-notebook-process'], 'private-test-transport');
    if (req.url === '/api/search/ask') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'set-cookie': 'session=secret' });
      res.write('data: {"step":"started"}\n\n');
      res.on('close', () => { streamClosed = true; });
    } else if (req.url === '/api/notes') {
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'session=secret' });
      res.end(JSON.stringify({ text: '真实中文边界 '.repeat(30000) }));
    } else if (req.url === '/api/sources') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ bytes: Buffer.concat(chunks).length, contentType: req.headers['content-type'] }));
    } else {
      res.writeHead(404);
      res.end('missing');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const targetOrigin = `http://127.0.0.1:${server.address().port}`;
  const forwarder = await createTunnelAuthForwarder({
    targetOrigin,
    token: 'private-test-transport',
    routes: OPEN_NOTEBOOK_TUNNEL_ROUTES,
  });
  t.after(async () => {
    await forwarder.close();
    await new Promise((r) => server.close(r));
  });
  return { forwarder, requests, isStreamClosed: () => streamClosed };
}

test('nimi.app.yaml remote_access.routes stays 1:1 with OPEN_NOTEBOOK_MANIFEST_TUNNEL_ROUTES', async () => {
  const manifest = YAML.parse(await readFile(path.join(repoRoot, 'nimi.app.yaml'), 'utf8'));
  assert.equal(manifest.remote_access?.mode, 'pc-app-tunnel');
  assert.deepEqual(manifest.remote_access?.routes, OPEN_NOTEBOOK_MANIFEST_TUNNEL_ROUTES);
  assert.ok(OPEN_NOTEBOOK_MANIFEST_TUNNEL_ROUTES.length <= 128);
});

test('fixed Notebook route allowlist rejects arbitrary URLs and separates literal paths from records', () => {
  assert.equal(findNotebookRoute('GET', '/models/defaults').route.name, 'notebook.models.defaults');
  assert.equal(findNotebookRoute('POST', '/sources/check-duplicates').route.name, 'notebook.sources.check_duplicates');
  assert.equal(findNotebookRoute('POST', '/sources/source:123/chat/sessions/chat:1/messages').params.session, 'chat:1');
  assert.throws(() => findNotebookRoute('POST', '/runtime/execute'), /UNAVAILABLE/);
});

test('tunnel forwarder injects private x-notebook-process token, preserves UTF-8 bytes, and strips set-cookie', async (t) => {
  const { forwarder } = await fixture(t);
  const res = await httpRequest(forwarder.baseUrl, '/api/notes');
  assert.equal(res.status, 200);
  assert.equal(res.headers['set-cookie'], undefined);
  assert.equal(JSON.parse(res.body.toString('utf8')).text, '真实中文边界 '.repeat(30000));
});

test('tunnel forwarder streams large multipart uploads to the private backend', async (t) => {
  const { forwarder } = await fixture(t);
  const payload = Buffer.from('文件📚'.repeat(20000));
  const boundary = '----NotebookBoundaryTest';
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="type"\r\n\r\nupload\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="research.txt"\r\nContent-Type: text/plain\r\n\r\n`),
    payload,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await httpRequest(forwarder.baseUrl, '/api/sources', {
    method: 'POST',
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': String(body.length) },
    body,
  });
  assert.equal(res.status, 200);
  const parsed = JSON.parse(res.body.toString('utf8'));
  assert.ok(parsed.bytes > payload.length);
  assert.match(parsed.contentType, /^multipart\/form-data; boundary=/);
});

test('tunnel forwarder rejects path traversal, browser CSRF headers, and disallowed routes', async (t) => {
  const { forwarder, requests } = await fixture(t);
  const traversal = await httpRequest(forwarder.baseUrl, '/api/notes/..%2Fconfig');
  assert.equal(traversal.status, 403);
  const csrfOrigin = await httpRequest(forwarder.baseUrl, '/api/notes', { headers: { origin: 'https://evil.example' } });
  assert.equal(csrfOrigin.status, 403);
  const csrfSecFetch = await httpRequest(forwarder.baseUrl, '/api/notes', { headers: { 'sec-fetch-mode': 'cors' } });
  assert.equal(csrfSecFetch.status, 403);
  const deniedRoute = await httpRequest(forwarder.baseUrl, '/api/system/status');
  assert.equal(deniedRoute.status, 403);
  assert.deepEqual(requests, []);
});

test('closing a tunneled streaming request aborts the upstream FastAPI stream', async (t) => {
  const { forwarder, requests, isStreamClosed } = await fixture(t);
  const url = new URL('/api/search/ask', forwarder.baseUrl);
  await new Promise((resolve, reject) => {
    const req = http.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port,
        method: 'POST',
        path: url.pathname,
        headers: { 'content-type': 'application/json' },
      },
      (res) => {
        assert.equal(res.statusCode, 200);
        assert.equal(res.headers['set-cookie'], undefined);
        res.once('data', () => {
          req.destroy();
          resolve();
        });
      },
    );
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    req.end(JSON.stringify({ question: 'Synthetic cancellation transport test' }));
  });
  for (let i = 0; i < 100 && !isStreamClosed(); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.equal(isStreamClosed(), true);
  assert.deepEqual(requests, ['/api/search/ask']);
});
