import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { joinAlerts, joinRoads, reviewedStatus } from '../src/lib/reviewedSituation.ts';
import { filterByProvince, type SituationRoad } from '../src/lib/situation.ts';
import { buildProvinceSheet, sheetToText } from '../src/lib/provinceSheet.ts';
import { readReviewed } from '../src/public/data.ts';

const registro = (extra: Record<string, unknown>) => ({
  curation_state: 'aprobado', city: 'Esmeraldas', province: 'Esmeraldas', address_or_ref: '', summary: 'Texto de la fuente.',
  latitude: null, longitude: null, verification_tier: 'medio', last_confirmed_at: '2026-12-25T14:09:07-05:00', ttl_hours: 6,
  sources: [{ url: 'https://example.com/nota' }], ...extra,
});
const revisados = readReviewed({
  items: [
    registro({ id: 'in_seed_a', category: 'via', operational_status: 'paso_parcial', title: 'Paso con problemas: Atacames', alternate_route: 'por Tonsupa' }),
    registro({ id: 'in_seed_b', category: 'via', operational_status: 'cerrada_total', title: 'Camarones – Esmeraldas', verification_tier: 'por_confirmar', last_confirmed_at: '2026-12-24T08:00:00-05:00' }),
    registro({ id: 'in_seed_c', category: 'via', operational_status: 'cerrada_total', title: 'Repetida' }),
    registro({ id: 'in_seed_d', category: 'alerta', operational_status: 'activa', title: 'Inundación en Esmeraldas' }),
  ],
});
const deSiempre: SituationRoad = {
  id: 'inf_seed_c', title: 'Vía cerrada: E15', detail: 'Sin paso.', alternateRoute: null, status: 'en_evaluacion', urgency: 'alta',
  province: 'Esmeraldas', latitude: 0.9, longitude: -79.6, approximateLocation: false, sourceUrl: null, updatedAt: '2026-12-23T08:00:00-05:00',
};
const estado = { data: revisados, failed: false, savedAt: null, generatedAt: null, fromCache: false, storageFailed: false, refreshing: false };
const sinVias = { ...revisados, vias: [], alertas: [] };

describe('Tu provincia con los registros revisados', () => {
  it('suma las vías revisadas sin repetirlas, con las cerradas primero', () => {
    const vias = filterByProvince(joinRoads([deSiempre], revisados.vias), 'Esmeraldas');
    assert.deepEqual(vias.map((v) => v.id), ['in_seed_b', 'inf_seed_c', 'in_seed_a']);
    assert.equal(vias[0].status, 'reportado');
    assert.equal(vias[2].alternateRoute, 'por Tonsupa');
  });

  it('no inventa un punto ni un nivel de alerta', () => {
    assert.equal(joinRoads([], revisados.vias)[0].latitude, null);
    const [alerta] = joinAlerts([], revisados.alertas);
    assert.equal(alerta.title, 'Inundación en Esmeraldas');
    assert.equal(alerta.level, null);
  });

  it('sin respuesta del servidor no dice que no haya cierres', () => {
    assert.equal(reviewedStatus(estado), 'ready');
    assert.equal(reviewedStatus({ ...estado, data: sinVias }), 'ready');
    assert.equal(reviewedStatus({ ...estado, data: null, refreshing: true }), 'loading');
    assert.equal(reviewedStatus({ ...estado, data: null, failed: true }), 'error');
    // La copia guardada en el teléfono no trae vías
    assert.equal(reviewedStatus({ ...estado, data: sinVias, fromCache: true }), 'error');
  });

  it('la hoja para compartir lleva las mismas vías y dice si le falta una parte', () => {
    const datos = {
      province: 'Esmeraldas', now: new Date('2026-12-25T18:00:00-05:00'), siteUrl: 'https://app.ejemplo.org', centers: [],
      roads: joinRoads([deSiempre], revisados.vias), alerts: joinAlerts([], revisados.alertas),
    };
    const hoja = sheetToText(buildProvinceSheet(datos));
    assert.match(hoja, /• Camarones – Esmeraldas: cerrada \(por confirmar\)\. Dato del 24 dic, 08:00\./);
    assert.match(hoja, /• Inundación en Esmeraldas\. Dato del 25 dic, 14:09\./);
    const aMedias = sheetToText(buildProvinceSheet({ ...datos, partial: { roads: true, alerts: false } }));
    assert.match(aMedias, /No pudimos consultar todas las vías\. Puede haber más cierres\./);
  });
});
