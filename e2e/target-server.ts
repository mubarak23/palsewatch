/**
 * Fake monitoring target (spec §13.3).
 *   GET  /health                 -> 200 {"status":"ok"} or 503 {"status":"down"}
 *   POST /__toggle               -> flips between 200 and 503
 *   POST /__toggle?status=503    -> sets it; responds {"status":503}
 */
import { createServer, type ServerResponse } from 'node:http';
import { TARGET_PORT } from './stack';

let status = 200;

const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://target');
  if (url.pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
    return json(res, status, { status: status === 200 ? 'ok' : 'down' });
  }
  if (url.pathname === '/__toggle' && req.method === 'POST') {
    const wanted = url.searchParams.get('status');
    if (wanted !== null && wanted !== '200' && wanted !== '503') {
      return json(res, 400, { error: 'status must be 200 or 503' });
    }
    status = wanted ? Number(wanted) : status === 200 ? 503 : 200;
    return json(res, 200, { status });
  }
  return json(res, 404, { error: 'not found' });
});

server.listen(TARGET_PORT, '127.0.0.1', () => {
  console.log(`target server on http://127.0.0.1:${TARGET_PORT} (health: ${status})`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
