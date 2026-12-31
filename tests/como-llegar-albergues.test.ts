import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { hasExactPoint } from '../server/intakeStore.ts';
import { readReviewed } from '../src/public/data.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

describe('cómo llegar a un albergue', { timeout: 60000 }, () => {
  it('abre la ruta solo si el punto marca el edificio; si no, busca la dirección', async () => {
    const server = await startTestServer();
    try {
      const { albergues } = readReviewed((await jsonFetch(`${server.baseUrl}/api/public/reviewed`)).body);
      const accion = new Map(albergues.map((a) => [a.id, a.action!]));
      assert.deepEqual(accion.get('in_seed_a-89'), {
        label: 'Cómo llegar', href: 'https://www.google.com/maps/dir/?api=1&destination=0.9547403%2C-79.6525688',
      });
      for (const r of EL_NINO_2026_RECORDS.filter((x) => accion.has(`in_seed_${x.id}`))) {
        const exacto = r.location_precision === 'lugar';
        assert.equal(accion.get(`in_seed_${r.id}`)!.label, exacto ? 'Cómo llegar' : 'Buscar en Google Maps', r.id);
      }
      // La cuadra, el recinto y el que no tiene punto siguen con la búsqueda.
      for (const id of ['a-19', 'a-37', 'a-90']) assert.match(accion.get(`in_seed_${id}`)!.href, /\/maps\/search\//, id);
    } finally {
      await server.stop();
    }
  });

  it('un punto movido en el panel deja de contar como comprobado', () => {
    const { latitude, longitude } = EL_NINO_2026_RECORDS.find((r) => r.id === 'a-89')!;
    assert.equal(hasExactPoint({ id: 'in_seed_a-89', latitude: latitude!, longitude: longitude! }), true);
    assert.equal(hasExactPoint({ id: 'in_seed_a-89', latitude: latitude! + 0.001, longitude: longitude! }), false);
    assert.equal(hasExactPoint({ id: 'in_otro', latitude: latitude!, longitude: longitude! }), false);
  });
});
