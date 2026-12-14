import { createServer } from 'node:http';
import { mcp } from './search.mjs';

const maxBytes = 16 * 1024;
const challengePath = '/.well-known/openai-apps-challenge';
const challenge = process.env.OPENAI_APPS_CHALLENGE;
const plain = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };

const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (path === '/healthz' || (path === challengePath && challenge)) {
      res.writeHead(200, plain).end(req.method === 'HEAD' ? undefined : path === '/healthz' ? 'ok' : challenge);
      return;
    }
  }
  if (path !== '/mcp') {
    res.writeHead(404, plain).end('Not found');
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST' }).end();
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    const hosts = [req.headers.host, process.env.RENDER_EXTERNAL_HOSTNAME].filter(Boolean);
    if (!hosts.some(host => origin === 'https://' + host || (host.startsWith('localhost:') && origin === 'http://' + host))) {
      res.writeHead(403, plain).end('Origin not allowed');
      return;
    }
  }
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    res.writeHead(415, plain).end('Expected application/json');
    return;
  }

  let size = 0;
  const chunks = [];
  req.on('data', chunk => {
    size += chunk.length;
    if (size <= maxBytes) chunks.push(chunk);
    else if (!res.headersSent) res.writeHead(413, { ...plain, connection: 'close' }).end('Request too large');
  });
  req.on('error', () => res.destroy());
  req.on('end', async () => {
    if (res.headersSent || res.destroyed) return;
    let message;
    try {
      message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({
        jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' },
      }));
      return;
    }
    const result = mcp(message);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(result.body ? await result.text() : undefined);
  });
});

server.listen(Number(process.env.PORT ?? 10000), '0.0.0.0', () => {
  console.log('FICTIONIA MCP listening on port ' + server.address().port);
});
