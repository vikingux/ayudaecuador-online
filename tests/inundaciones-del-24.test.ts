import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { alertZone } from '../src/public/alertZone.ts';
import { PROVINCES, readBoundaries, readZone } from '../src/public/boundaries.ts';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { readReviewed } from '../src/public/data.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

const registro = (id: string) => EL_NINO_2026_RECORDS.find((r) => r.id === id)!;
const GEO = path.resolve(import.meta.dirname, '..', 'public', 'geo', 'parroquias');
const parroquias = (provincia: string) =>
  readBoundaries(JSON.parse(fs.readFileSync(path.join(GEO, `${PROVINCES[provincia].code}.geojson`), 'utf8')).features).parishes;
const ALERTAS = ['v-36', 'v-37', 'v-38'].map(registro);
const VIAS = ['v-05', 'v-15', 'v-17'].map(registro);

describe('inundaciones y vías cerradas del 24 de diciembre', { timeout: 60000 }, () => {
  it('las alertas nacen el 24, sin punto en el mapa y sin pendientes', () => {
    for (const r of ALERTAS) {
      assert.equal(r.category, 'alerta', r.id);
      assert.match((r.earlier?.at(-1) ?? r).published_at, /^2026-12-24T/, r.id);
      assert.equal(r.needs_verification, false, r.id);
      assert.equal(r.latitude, undefined, r.id);
    }
  });

  it('la zona nombra todos los cantones del reporte y ninguno queda fuera', () => {
    for (const [id, cantones] of [['v-36', 7], ['v-37', 2]] as const) {
      const r = registro(id);
      assert.equal(r.city.split(', ').length, cantones, id);
      const pintado = readZone(alertZone(r.province, r.city)!, [{ province: r.province, parishes: parroquias(r.province) }]);
      assert.equal(pintado.whole, false, id);
      assert.deepEqual(pintado.areas.map((a) => a.name), r.city.split(', ').map((c) => `Cantón ${c}`), id);
      for (const canton of r.city.split(', ')) assert.ok(r.summary.includes(canton), `${id}: ${canton}`);
    }
  });

  it('la vía que sigue cerrada guarda lo que decía antes', () => {
    const r = registro('v-17');
    assert.equal(r.operational_status, 'cerrada_total');
    assert.match(r.published_at, /^2026-12-24T/);
    assert.match(r.earlier![0].published_at, /^2026-12-23T/);
  });

  it('las dos que ya tienen paso guardan el cierre del 24 y el del 23', () => {
    for (const r of ['v-05', 'v-15'].map(registro)) {
      assert.equal(r.operational_status, 'paso_parcial', r.id);
      assert.match(r.earlier![0].published_at, /^2026-12-24T/, r.id);
      assert.match(r.earlier![0].title, /^Vía cerrada/, r.id);
      assert.match(r.earlier![1].published_at, /^2026-12-23T/, r.id);
    }
  });

  it('la lista pública entrega los seis registros', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicas = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const r of [...ALERTAS, ...VIAS]) {
        assert.equal(publicas.get(`in_seed_${r.id}`)?.operational_status, r.operational_status, r.id);
      }
    } finally {
      await server.stop();
    }
  });

  it('la página de alertas recibe las que no son una emergencia, sin repetir las que sí', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/public/reviewed`);
      const ids = (body.items as any[]).filter((i) => i.category === 'alerta').map((i) => i.id);
      for (const r of ALERTAS) assert.ok(ids.includes(`in_seed_${r.id}`), r.id);
      const { body: otras } = await jsonFetch(`${server.baseUrl}/api/v1/emergencies`);
      for (const e of otras.emergencies as any[]) assert.ok(!ids.includes(e.id.replace(/^emg_/, 'in_')), e.id);

      const vistas = new Map(readReviewed(body).alertas.map((i) => [i.id, i]));
      const mareas = vistas.get('in_seed_v-38')!;
      assert.deepEqual(mareas.provinces, ['Guayas']);
      for (const marea of [/4,72 metros el 27 a las 22:07/, /4,74 el 28 a las 22:52/, /4,73 el 29 a las 23:39/]) assert.match(mareas.text!, marea);
      assert.deepEqual(vistas.get('in_seed_v-36')!.provinces, ['Guayas']);
      assert.ok(vistas.get('in_seed_v-36')!.zone);
    } finally {
      await server.stop();
    }
  });
});
