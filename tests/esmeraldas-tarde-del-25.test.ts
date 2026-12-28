import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { PROVINCES, readBoundaries, readZone } from '../src/public/boundaries.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

/** Estado, cantón, medio y hora de la nota de cada registro. La hora es del 25; si cambió después, va con su día. */
const ESPERADO: Record<string, [estado: string, canton: string, medio: string, hora: string]> = {
  'v-60': ['cerrada_total', '0801', 'El Universo', '14:09'],
  'v-61': ['cerrada_total', '0801', 'El Universo', '14:09'],
  'v-62': ['vigente', '0804', 'El Universo', '14:09'],
  'v-63': ['escalada', '0801', 'Secretaría Nacional de Gestión de Riesgos', '2026-12-26T18:48'],
  'v-64': ['paso_parcial', '0806', 'El Comercio', '2026-12-28T11:58'],
  'v-65': ['en_monitoreo', '0801', 'Teleamazonas', '15:56'],
  'v-66': ['paso_parcial', '0801', 'El Universo', '16:31'],
  'v-67': ['escalada', '0806', 'El Universo', '17:13'],
  'v-68': ['cerrada_total', '0806', 'Extra', '2026-12-28T10:16'],
  'v-69': ['vigente', '0806', 'El Universo', '16:31'],
  'v-70': ['cerrada_total', '0807', 'Teleamazonas', '20:19'],
  'v-71': ['vigente', '0804', 'Teleamazonas', '20:19'],
  'v-72': ['escalada', '0801', 'Teleamazonas', '20:19'],
  'v-73': ['vigente', '0802', 'Teleamazonas', '20:19'],
};
const registros = new Map(EL_NINO_2026_RECORDS.map((r) => [r.id, r]));
const mapa = path.resolve(import.meta.dirname, '../public/geo/parroquias', `${PROVINCES.Esmeraldas.code}.geojson`);
const { parishes } = readBoundaries(JSON.parse(fs.readFileSync(mapa, 'utf8')).features);

describe('cierres de Esmeraldas, tarde del 25 de diciembre', { timeout: 60000 }, () => {
  it('salen en público con su estado, su fuente y sin punto', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicos = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const [id, [estado, , medio, hora]] of Object.entries(ESPERADO)) {
        const item = publicos.get(`in_seed_${id}`);
        assert.equal(item?.operational_status, estado, id);
        assert.equal(item.latitude, null, id);
        assert.equal(registros.get(id)!.source_name, medio, id);
        assert.ok(registros.get(id)!.published_at.startsWith(hora.includes('T') ? hora : `2026-12-25T${hora}`), id);
      }
    } finally {
      await server.stop();
    }
  });

  it('las alertas con víctimas orientan a la gente y no identifican a nadie', () => {
    for (const id of ['v-63', 'v-67', 'v-72']) {
      const { summary, address_or_ref: lugar } = registros.get(id)!;
      assert.match(summary, /911/, id);
      assert.doesNotMatch(summary, /niñ|menor|familia/i, id);
      assert.equal(lugar, null, id);
    }
  });

  it('la cifra de fallecidos es la última confirmada, y la anterior queda en el historial', () => {
    const { title, summary, earlier } = registros.get('v-63')!;
    assert.match(title, /18 personas fallecidas/);
    assert.doesNotMatch(summary, /ocho/);
    assert.deepEqual(earlier?.map((e) => e.published_at), ['2026-12-25T20:26:12-05:00', '2026-12-25T12:52:33-05:00']);
  });

  it('el mapa pinta el cantón del reporte, y solo la parroquia si la nota la nombra', () => {
    for (const [id, [, canton]] of Object.entries(ESPERADO)) {
      const r = registros.get(id)!;
      assert.equal(r.dpa_canton, canton, id);
      const zona = readZone({ provinces: [r.province], text: r.city }, [{ province: r.province, parishes }]);
      assert.equal(zona.whole, false, `${id}: «${r.city}» pinta toda la provincia`);
      const pintadas = zona.areas.flatMap((a) => a.parishes);
      assert.ok(pintadas.length > 0 && pintadas.every((p) => p.properties.dpa_canton === canton), id);
      if (r.dpa_parroquia) assert.deepEqual(pintadas.map((p) => p.properties.dpa_parroquia), [r.dpa_parroquia], id);
    }
  });

  it('Súa – Same tiene paso y Atacames – Súa sigue cerrada, sin contradecirse', () => {
    const [same, atacames] = ['v-64', 'v-68'].map((id) => registros.get(id)!);
    assert.match(same.title, /Súa – Same.*ya hay paso/);
    assert.match(same.summary, /Falta confirmar Same – Tonchigüe/);
    assert.match(atacames.title, /^Vía cerrada: E15 Atacames – Súa/);
    assert.match(atacames.summary, /ya se entra desde Same/);
    for (const r of [same, atacames]) assert.match(r.earlier![0].title, /^Vía cerrada/, r.id);
  });
});
