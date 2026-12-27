import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { PROVINCES, readBoundaries, readZone } from '../src/public/boundaries.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

/** Estado de cada vía según el reporte del ECU 911 del 27 de diciembre. */
const ESPERADO: Record<string, string> = {
  'v-05': 'paso_parcial', 'v-15': 'paso_parcial', 'v-60': 'paso_parcial', 'v-82': 'paso_parcial', 'v-88': 'paso_parcial',
  'v-43': 'cerrada_total', 'v-51': 'cerrada_total',
};
const registro = (id: string) => EL_NINO_2026_RECORDS.find((r) => r.id === id)!;

describe('vías del 27 de diciembre', { timeout: 60000 }, () => {
  it('salen en público con su estado, y el título dice lo mismo', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicas = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const [id, estado] of Object.entries(ESPERADO)) {
        const via = publicas.get(`in_seed_${id}`);
        assert.equal(via?.operational_status, estado, id);
        assert.equal(/^Vía cerrada/.test(via.title), estado === 'cerrada_total', `${id}: ${via.title}`);
      }
    } finally {
      await server.stop();
    }
  });

  it('lo que cambió guarda el aviso anterior con su medio', () => {
    for (const id of Object.keys(ESPERADO).filter((i) => i !== 'v-88')) {
      const r = registro(id);
      assert.ok(r.earlier?.length, id);
      assert.ok(r.earlier!.every((e) => e.published_at < r.published_at), id);
      assert.ok(!r.earlier!.some((e) => e.source_uri === r.source_uri), id);
    }
  });

  it('Pines conserva la fecha del cierre, porque el reporte del 27 no lo nombra', () => {
    assert.match(registro('v-51').summary, /Pines: cerrada[^.]*25 de diciembre\. Colope: ya hay paso/);
  });

  it('de Chamanga a Pedernales no sale como cerrada', () => {
    const { title, address_or_ref: lugar, summary } = registro('v-43');
    assert.doesNotMatch(`${title} ${lugar}`, /Pedernales/);
    assert.match(summary, /De Chamanga a Pedernales hay paso parcial/);
  });

  it('el mapa pinta los diez cantones de Loja que nombra el aviso, no toda la provincia', () => {
    const r = registro('v-88');
    const mapa = path.resolve(import.meta.dirname, '../public/geo/parroquias', `${PROVINCES.Loja.code}.geojson`);
    const { parishes } = readBoundaries(JSON.parse(fs.readFileSync(mapa, 'utf8')).features);
    const zona = readZone({ provinces: ['Loja'], text: r.city }, [{ province: 'Loja', parishes }]);
    assert.equal(zona.whole, false);
    assert.deepEqual(zona.areas.map((a) => a.name).sort(), r.city.split(/, | y /).map((c) => `Cantón ${c}`).sort());
  });
});
