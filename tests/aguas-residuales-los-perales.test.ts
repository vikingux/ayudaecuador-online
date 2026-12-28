import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jsonFetch, startTestServer } from './helpers.ts';

describe('Aguas residuales en Los Perales, San Vicente', { timeout: 60000 }, () => {
  it('la alerta sale en la lista pública, sin pin y con las dos notas que la cuentan', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const item = (body.items as any[]).find((i) => i.id === 'in_seed_v-89');
      assert.ok(item, 'falta la alerta');
      assert.equal(item.operational_status, 'vigente');
      assert.equal(item.city, 'San Vicente');
      // Ningún medio da el punto exacto
      assert.equal(item.latitude, null);
      const hosts = item.sources.map((s: { url: string }) => new URL(s.url).hostname);
      assert.ok(hosts.includes('manabinoticias.com'));
      assert.ok(hosts.includes('www.eluniverso.com'));
    } finally {
      await server.stop();
    }
  });
});
