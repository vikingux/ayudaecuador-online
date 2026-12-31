import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { PROVINCES, readBoundaries, readZone } from '../src/public/boundaries.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

const CERRADAS = ['v-40', 'v-41'];
const PARCIALES = ['v-42', 'v-44', 'v-45', 'v-46', 'v-47', 'v-48', 'v-49', 'v-50'];
const NUEVAS = [...CERRADAS, ...PARCIALES];
const ACTUALIZADAS = ['v-04', 'v-10', 'v-12', 'v-16'];
const vias = new Map(EL_NINO_2026_RECORDS.map((r) => [r.id, r]));

describe('vías del feriado de Navidad', { timeout: 60000 }, () => {
  it('las nuevas salen en público con su estado, su fuente y sin punto', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicas = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const id of NUEVAS) {
        const item = publicas.get(`in_seed_${id}`);
        assert.equal(item?.operational_status, CERRADAS.includes(id) ? 'cerrada_total' : 'paso_parcial', id);
        assert.equal(item.latitude, null, id);
        assert.equal(vias.get(id)!.public_contact, null, id);
      }
    } finally {
      await server.stop();
    }
  });

  it('la fuente que se muestra es el medio al que lleva el enlace', () => {
    const medios: Record<string, string> = { 'www.vistazo.com': 'Vistazo', 'www.extra.ec': 'Extra', 'www.teleamazonas.com': 'Teleamazonas', 'www.metroecuador.com.ec': 'Metro Ecuador' };
    for (const id of [...NUEVAS, ...ACTUALIZADAS]) {
      const r = vias.get(id)!;
      assert.equal(r.source_name, medios[new URL(r.source_uri).hostname], id);
    }
  });

  it('cada una nombra cantones o parroquias oficiales, con su código', () => {
    for (const id of NUEVAS) {
      const r = vias.get(id)!;
      const file = path.resolve(import.meta.dirname, '../public/geo/parroquias', `${PROVINCES[r.province].code}.geojson`);
      const { parishes } = readBoundaries(JSON.parse(fs.readFileSync(file, 'utf8')).features);
      const zona = readZone({ provinces: [r.province], text: r.city }, [{ province: r.province, parishes }]);
      assert.equal(zona.whole, false, `${id}: «${r.city}» no es un cantón ni una parroquia de ${r.province}`);
      if (r.dpa_canton) assert.ok(zona.areas.flatMap((a) => a.parishes).every((p) => p.properties.dpa_canton === r.dpa_canton), id);
    }
  });

  it('las actualizadas son del 24 y conservan lo que decían antes, de lo más nuevo a lo más viejo', () => {
    for (const id of ACTUALIZADAS) {
      const r = vias.get(id)!;
      assert.match(r.published_at, /^2026-12-24T/, id);
      const fechas = [r.published_at, ...r.earlier!.map((e) => e.published_at)];
      assert.ok(fechas.length > 1, id);
      assert.deepEqual(fechas, [...fechas].sort().reverse(), id);
    }
  });
});
