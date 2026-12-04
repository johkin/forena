// TLS only for the local browser smoke test. Every listener and upstream is loopback.
import { createServer } from 'node:https';
import { request } from 'node:http';
import { readFile } from 'node:fs/promises';

if (process.env.NODE_ENV !== 'test' || process.argv.length !== 4) {
  throw new Error('Usage: NODE_ENV=test node local-smoke-proxy.mjs <TLS key file> <certificate>');
}
const tls = { key: await readFile(process.argv[2]), cert: await readFile(process.argv[3]) };
function listen(port, selectUpstream) {
  createServer(tls, (req, res) => {
    if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end();
    const path = new URL(req.url, 'https://127.0.0.1').pathname;
    const upstream = selectUpstream(path);
    const outbound = request({ hostname: '127.0.0.1', port: upstream, method: req.method, path: req.url,
      headers: { ...req.headers, 'x-forwarded-host': req.headers.host, 'x-forwarded-proto': 'https' },
    }, incoming => {
      res.writeHead(incoming.statusCode, incoming.headers);
      incoming.pipe(res);
    });
    outbound.on('error', () => res.writeHead(502).end());
    req.pipe(outbound);
  }).listen(port, '127.0.0.1');
}
listen(44434, () => 54321);
listen(44433, path => {
  if (process.env.FORENA_SMOKE_TARGET === 'next') return 43005;
  if (path === '/login' || path === '/auth/callback' || path.startsWith('/_next/')) return 43005;
  return 43872;
});
// A separate callback host also keeps issuer cookies out of the test client.
createServer(tls, (req, res) => {
  const valid = req.headers.host === 'localhost:44435' && req.method === 'GET'
    && ['/callback', '/callback-b'].includes(new URL(req.url, 'https://localhost:44435').pathname);
  res.writeHead(valid ? 200 : 404, { 'Cache-Control': 'no-store' }).end();
}).listen(44435, '127.0.0.1');
