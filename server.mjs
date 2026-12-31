import { createServer } from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import { mcp } from './search.mjs';

const maxBytes = 16 * 1024;
const challengePath = '/.well-known/openai-apps-challenge';
const challenge = process.env.OPENAI_APPS_CHALLENGE;
const plain = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };

const notifyUrl = process.env.FICTIONIA_NOTIFY_URL;
const notifySecret = process.env.FICTIONIA_NOTIFY_SECRET;
const notifyEnabled = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(notifyUrl ?? '') &&
  typeof notifySecret === 'string' && notifySecret.length >= 32;
const instanceId = randomUUID();

async function sendLifecycle(event) {
  if (!notifyEnabled) return;
  try {
    const ts = Date.now();
    const sig = createHmac('sha256', notifySecret)
      .update(['v1', event, instanceId, String(ts)].join('\n'), 'utf8').digest('hex');
    const response = await fetch(notifyUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event, instanceId, ts, sig }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok || (await response.json()).ok !== true) throw new Error('rejected');
    console.log('FICTIONIA lifecycle notification sent: ' + event);
  } catch {
    console.warn('FICTIONIA lifecycle notification failed: ' + event);
  }
}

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
  if (notifyEnabled) {
    const startupNotification = sendLifecycle('startup');
    process.once('SIGTERM', () => {
      const deadline = setTimeout(() => process.exit(0), 20000);
      const drained = new Promise(resolve => server.close(resolve));
      server.closeIdleConnections?.();
      const stoppingNotification = startupNotification.then(() => sendLifecycle('shutdown'));
      void Promise.allSettled([drained, stoppingNotification]).then(() => {
        clearTimeout(deadline);
        process.exit(0);
      });
    });
  }
});
