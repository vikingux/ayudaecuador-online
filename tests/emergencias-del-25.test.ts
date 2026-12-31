import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { PROVINCES, readBoundaries, readZone } from '../src/public/boundaries.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

/** Estado de cada registro y el cantón donde ocurre, según el reporte del 25 de diciembre. */
const ESPERADO: Record<string, [estado: string, canton: string]> = {
  'v-43': ['cerrada_total', '0803'],
  'v-51': ['cerrada_total', '0801'],
  'v-52': ['cerrada_total', '0806'],
  'v-53': ['paso_parcial', '0801'],
  'v-54': ['cerrada_total', '0807'],
  'v-55': ['paso_parcial', '0807'],
  'v-56': ['vigente', '0801'],
  'v-57': ['vigente', '0806'],
  'v-58': ['vigente', '0803'],
  'v-59': ['en_evaluacion', '0901'],
  'v-74': ['escalada', '1301'],
  'v-75': ['cerrada_total', '1308'],
  'v-76': ['vigente', '0806'],
  'v-77': ['habilitada', '2401'],
  'v-78': ['cerrada_total', '2401'],
  'v-79': ['cerrada_total', '2401'],
  'v-80': ['vigente', '0801'],
};
const registros = new Map(EL_NINO_2026_RECORDS.map((r) => [r.id, r]));
const MEDIO: Record<string, string> = { 'v-43': 'Primicias', 'v-59': 'El Universo', 'v-74': 'Vistazo', 'v-75': 'El Telégrafo', 'v-77': 'El Universo', 'v-78': 'Extra', 'v-79': 'Extra' };
const parroquias = (province: string) => {
  const mapa = path.resolve(import.meta.dirname, '../public/geo/parroquias', `${PROVINCES[province].code}.geojson`);
  return readBoundaries(JSON.parse(fs.readFileSync(mapa, 'utf8')).features).parishes;
};

describe('emergencias del 25 de diciembre', { timeout: 60000 }, () => {
  it('salen en público con su estado, el medio que lo publicó y sin punto', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicos = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const [id, [estado]] of Object.entries(ESPERADO)) {
        const item = publicos.get(`in_seed_${id}`);
        assert.equal(item?.operational_status, estado, id);
        assert.equal(item.latitude, null, id);
        assert.equal(registros.get(id)!.source_name, MEDIO[id] ?? 'Teleamazonas', id);
        assert.equal(registros.get(id)!.public_contact, null, id);
      }
    } finally {
      await server.stop();
    }
  });

  it('el mapa pinta solo el cantón del reporte, nunca la provincia entera', () => {
    for (const [id, [, canton]] of Object.entries(ESPERADO)) {
      const r = registros.get(id)!;
      assert.equal(r.dpa_canton, canton, id);
      const zona = readZone({ provinces: [r.province], text: r.city }, [{ province: r.province, parishes: parroquias(r.province) }]);
      assert.equal(zona.whole, false, `${id}: «${r.city}» pinta toda la provincia`);
      const pintadas = zona.areas.flatMap((a) => a.parishes);
      assert.ok(pintadas.length > 0, id);
      assert.ok(pintadas.every((p) => p.properties.dpa_canton === canton), id);
      if (r.dpa_parroquia) assert.deepEqual(pintadas.map((p) => p.properties.dpa_parroquia), [r.dpa_parroquia], id);
    }
  });

  it('el pedido de evacuar en Portoviejo dice dónde y qué hacer', () => {
    const { title, summary, address_or_ref: lugar } = registros.get('v-74')!;
    for (const sector of [/Miraflores Alto/, /Los Altares/, /La Libertad 2/]) for (const texto of [title, summary, lugar!]) assert.match(texto, sector);
    assert.match(summary, /calle Chimborazo/);
    assert.match(summary, /calle Manuel Moreira/);
    assert.deepEqual(registros.get('v-74')!.earlier!.map((e) => e.source_name), ['El Diario']);
    assert.match(summary, /albergue municipal del complejo La California/);
    assert.match(summary, /911/);
  });

  it('el desbordamiento del 26 en Atacames no borra el del 25', () => {
    const [antes, ahora] = ['v-57', 'v-76'].map((id) => registros.get(id)!);
    assert.ok(antes.published_at < ahora.published_at);
    assert.match(antes.summary, /18 de Febrero/);
    assert.match(ahora.summary, /madrugada del 26 de diciembre/);
    assert.match(ahora.summary, /confirma antes de salir/);
    assert.match(ahora.summary, /Nueva Victoria de Dios y Nueva Esperanza/);
    assert.deepEqual(ahora.earlier!.map((e) => e.source_name), ['Metro Ecuador']);
  });

  it('Playa Bruja sale solo como cerrada, no también con paso por un carril', () => {
    const nombran = EL_NINO_2026_RECORDS.filter((r) => r.category === 'via' && /Playa Bruja/.test(`${r.title} ${r.address_or_ref}`)).map((r) => r.id);
    assert.deepEqual(nombran, ['v-78']);
  });

  it('la E20 suma el tramo de Timbre y conserva lo que ya decía', () => {
    const r = registros.get('v-22')!;
    assert.match(r.summary, /Timbre/);
    assert.match(r.summary, /Winchele, Chinca y el cementerio de Viche/);
    assert.deepEqual(r.earlier!.map((e) => e.source_name), ['El Universo', 'Diario Opinión']);
  });

  it('la «Y» del Salto – Chamanga pasa a cerrada y conserva el paso parcial de antes', () => {
    const r = registros.get('v-43')!;
    assert.match(r.title, /^Vía cerrada/);
    assert.deepEqual(r.earlier!.map((e) => e.source_name), ['Vistazo', 'El Universo']);
    assert.ok(r.earlier!.every((e) => e.published_at < r.published_at));
  });

  it('Guayaquil queda al día y conserva el aviso anterior', () => {
    const r = registros.get('v-26')!;
    assert.match(r.published_at, /^2026-12-26T/);
    assert.match(r.summary, /El 27 la marea alta es a las 09:32 y a las 22:07/);
    assert.doesNotMatch(`${r.title} ${r.summary}`, /21:21|la mayor/, 'la marea del 26 ya pasó y no era la mayor');
    assert.deepEqual(r.earlier!.map((e) => e.source_name), ['El Universo', 'ECU 911']);
    assert.ok(r.earlier![0].published_at < r.published_at);
  });

  it('la vía de Chanduy sale habilitada y conserva los dos avisos anteriores', () => {
    const r = registros.get('v-77')!;
    assert.match(r.title, /^Paso habilitado/);
    assert.match(r.summary, /Todos los carriles están abiertos/);
    assert.deepEqual(r.earlier!.map((e) => e.source_name), ['El Universo', 'Extra']);
    assert.ok(r.earlier!.every((e) => e.published_at < r.published_at));
  });
});
