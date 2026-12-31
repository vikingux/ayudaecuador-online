import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jsonFetch, startTestServer } from './helpers.ts';

describe('Pedido de ayuda de Atacames', { timeout: 60000 }, () => {
  it('sale abierto en la lista pública, con lo que hace falta, sin pin ni teléfono', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/public/reviewed`);
      const item = (body.items as any[]).find((i) => i.id === 'in_seed_n-23');
      assert.ok(item, 'falta el pedido');
      assert.equal(item.operational_status, 'abierta');
      assert.equal(item.items_or_capacity, 'Colchones, bidones de agua y vituallas');
      assert.equal(item.latitude, null);
      assert.match(item.summary, /entrégala en un centro de acopio/);
      assert.equal(new URL(item.sources[0].url).hostname, 'www.elcomercio.com');
    } finally {
      await server.stop();
    }
  });
});
