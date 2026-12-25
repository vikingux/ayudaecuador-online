import assert from 'node:assert/strict';
import { it } from 'node:test';
import { startTestServer } from './helpers.ts';

it('en producción la página solo ejecuta scripts propios y solo carga mapas de OpenStreetMap', async () => {
  const server = await startTestServer({ NODE_ENV: 'production' });
  try {
    const response = await fetch(`${server.baseUrl}/api/health`);
    const csp = response.headers.get('content-security-policy') ?? '';
    const rule = (name: string) => csp.split('; ').find((part) => part.startsWith(`${name} `));
    assert.equal(rule('script-src'), "script-src 'self'");
    assert.equal(rule('connect-src'), "connect-src 'self'");
    assert.equal(rule('img-src'), "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org");
  } finally {
    await server.stop();
  }
});
