import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

/** Los reportes viales de la mañana del 24 de diciembre: qué vía cambia y a qué estado. */
const ESTADOS = { 'v-03': 'paso_parcial', 'v-18': 'cerrada_total', 'v-35': 'cerrada_total' } as const;
const vias = Object.keys(ESTADOS).map((id) => EL_NINO_2026_RECORDS.find((r) => r.id === id)!);

describe('estado de las vías en la mañana del 24 de diciembre', { timeout: 60000 }, () => {
  it('cada vía lleva su estado, conserva su fuente del 24 y no tiene pendientes', () => {
    const del24 = vias.map((r) => [r, ...(r.earlier ?? [])].find((x) => x.published_at.startsWith('2026-12-24T')));
    for (const r of vias) {
      assert.equal(r.operational_status, ESTADOS[r.id as keyof typeof ESTADOS], r.id);
      assert.equal(r.needs_verification, false, r.id);
    }
    assert.ok(del24.every(Boolean));
    assert.equal(new Set(del24.map((x) => x!.source_uri)).size, vias.length);
  });

  it('la Alóag – Santo Domingo ya no se anuncia como cerrada y conserva su historial', () => {
    const aloag = vias[0];
    assert.doesNotMatch(aloag.title, /cerrada/i);
    assert.ok(aloag.alternate_route);
    assert.deepEqual(aloag.earlier!.map((e) => e.published_at), [
      '2026-12-25T13:08:40-05:00', '2026-12-25T10:50:02-05:00', '2026-12-24T07:41:16-05:00', '2026-12-23T10:44:52-05:00', '2026-12-22T06:44:00-05:00',
    ]);
  });

  it('con el reporte del 28 pasan todos los vehículos, cada tipo en su horario', () => {
    const [aloag, nanegalito] = vias;
    assert.match(aloag.published_at, /^2026-12-28T/);
    assert.doesNotMatch(`${aloag.summary} ${aloag.items_or_capacity}`, /solo (vehículos )?livianos/i);
    assert.match(aloag.operating_hours!, /Pesados: 06:00 a 12:00\. Livianos y buses: 12:00 a 18:00/);
    assert.match(aloag.summary, /pesados de 06:00 a 12:00; livianos y buses de 12:00 a 18:00/);
    assert.match(nanegalito.published_at, /^2026-12-25T/);
  });

  it('la lista pública las entrega con ese estado, y la vía nueva sin punto', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicas = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const r of vias) {
        const item = publicas.get(`in_seed_${r.id}`);
        assert.ok(item, `${r.id} no sale en la lista pública`);
        assert.equal(item.operational_status, r.operational_status, r.id);
      }
      assert.equal(publicas.get('in_seed_v-35').latitude, null);
    } finally {
      await server.stop();
    }
  });
});
