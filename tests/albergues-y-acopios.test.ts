import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS, type CuratedTimelineRecord } from '../server/elNino2026Seed.ts';
import { OFFICIAL_ASAMBLEA_CENTERS } from '../src/data/officialAsambleaCenters.ts';
import { MTDH_2026_GOODS, OFFICIAL_MTDH_CENTERS } from '../src/data/officialMtdhCenters.ts';
import { asShelter } from '../src/public/help.ts';
import type { Item } from '../src/public/data.ts';
import { TEST_CURATOR_TOKEN, curatorTokenHeader, jsonFetch, startTestServer } from './helpers.ts';

type Ring = [number, number][];
type Feature = { properties: Record<string, string | null>; geometry: { type: string; coordinates: any } };

const LUGARES = EL_NINO_2026_RECORDS.filter((r) => r.category === 'acopio' || r.category === 'albergue');
/** Los que recopiló Polimétrica: de a-26 a a-44, y a-75. */
const NUESTROS = LUGARES.filter((r) => /^a-(2[6-9]|3\d|4[0-4]|75)$/.test(r.id));
const geo = (file: string) => fs.readFile(path.join('public', 'geo', file), 'utf8').then((t) => JSON.parse(t).features as Feature[]);

const plano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const palabras = (t: string) => plano(t).split(' ').filter((w) => w.length >= 3 && !/^(calle|calles|entre|los|las|del|avenida|esquina|centro|acopio|albergue)$/.test(w));

/** Punto dentro de un polígono (con huecos) o de un multipolígono. */
function adentro([lng, lat]: [number, number], geometry: Feature['geometry']): boolean {
  const enAnillo = (ring: Ring) => {
    let dentro = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  };
  const poligonos: Ring[][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return poligonos.some(([borde, ...huecos]) => enAnillo(borde) && !huecos.some(enAnillo));
}

const textos = (r: CuratedTimelineRecord) => [r.title, r.summary, r.address_or_ref, r.items_or_capacity, r.operating_hours, r.verification_note, r.public_contact, ...(r.earlier ?? []).map((e) => e.title)];

describe('albergues y acopios de «Dónde hay ayuda»', { timeout: 60000 }, () => {
  it('suma los lugares nuevos con fuente, fecha y estado', () => {
    assert.equal(NUESTROS.filter((r) => r.category === 'albergue').length, 16);
    assert.equal(NUESTROS.filter((r) => r.category === 'acopio').length, 4);
    for (const r of NUESTROS) {
      assert.match(r.source_uri, /^https:\/\//, r.id);
      assert.match(r.published_at, /^2026-12-\d\dT\d\d:\d\d:\d\d-05:00$/, r.id);
      assert.ok(r.operational_status, r.id);
    }
    assert.equal(LUGARES.find((r) => r.title.includes('exgeriátrico'))?.operational_status, 'saturado');
  });

  it('no repite un lugar: ni entre los registros ni con los puntos oficiales', () => {
    const vistos = new Map<string, string>();
    for (const r of LUGARES) {
      const clave = `${r.category}|${plano(r.city)}|${plano(r.title)}`;
      assert.ok(!vistos.has(clave), `${r.id} repite ${vistos.get(clave)}`);
      vistos.set(clave, r.id);
    }
    const oficiales = [...OFFICIAL_MTDH_CENTERS, ...OFFICIAL_ASAMBLEA_CENTERS];
    for (const r of NUESTROS.filter((x) => x.category === 'acopio')) {
      const nuevas = palabras(r.address_or_ref ?? '');
      for (const c of oficiales.filter((o) => o.province === r.province)) {
        const conocidas = new Set(palabras(c.address_line));
        assert.ok(nuevas.filter((w) => conocidas.has(w)).length / nuevas.length < 0.7, `${r.id} ya es ${c.slug}`);
      }
    }
  });

  it('solo dice que un punto oficial recibe algo si lo dijo una fuente', () => {
    assert.deepEqual([...MTDH_2026_GOODS], ['Alimentos no perecibles', 'Agua', 'Botas', 'Repelente', 'Toldos', 'Bombas de agua']);
    for (const c of OFFICIAL_MTDH_CENTERS) assert.deepEqual(c.accepted_items, [...MTDH_2026_GOODS], c.slug);
    // El afiche de la Asamblea no lo dice
    for (const c of OFFICIAL_ASAMBLEA_CENTERS) assert.deepEqual(c.accepted_items, [], c.slug);
  });

  it('no trae teléfonos, correos ni cuentas en el texto', () => {
    for (const r of NUESTROS) {
      assert.equal(r.public_contact, null, r.id);
      for (const t of textos(r)) {
        if (!t) continue;
        assert.doesNotMatch(t, /\d[\d\s.-]{6,}\d/, `${r.id}: ${t}`);
        assert.doesNotMatch(t, /[\w.+-]+@[\w-]+\.\w/, `${r.id}: ${t}`);
        assert.doesNotMatch(t, /\b(cuenta|ahorros|corriente|transferencia)\b/i, `${r.id}: ${t}`);
      }
    }
  });

  it('los nombres no repiten la ciudad ni llevan la fecha', () => {
    for (const r of NUESTROS) {
      assert.doesNotMatch(r.title, /\)\s*\(/, r.id);
      assert.doesNotMatch(r.title, /reportad[oa] el|\d+ dic/i, r.id);
      assert.doesNotMatch(r.address_or_ref ?? '', /^(el|la|los|las) /i, r.id);
    }
  });

  it('lo que entrega cada albergue llega a «Dónde hay ayuda», y siempre da techo', () => {
    const camis = NUESTROS.filter((r) => /CAMI|Polifuncional/.test(r.title));
    assert.equal(camis.length, 4);
    for (const r of camis) assert.deepEqual(r.help_types, ['techo', 'salud'], r.id);
    for (const r of NUESTROS) if (r.help_types) assert.ok(r.category === 'albergue' && r.help_types.includes('techo'), r.id);
    const item = { id: 'x', title: 'Albergue', sub: '', provinces: ['Guayas'], point: null, facts: [], at: new Date().toISOString(), freshHours: 48, source: null } as unknown as Item;
    assert.deepEqual(asShelter({ ...item, gives: ['salud'] }).gives, ['techo', 'salud']);
    assert.deepEqual(asShelter(item).gives, ['techo']);
  });

  it('cada punto cae en su cantón y su parroquia', async () => {
    const cantones = await geo('cantones.geojson');
    const parroquias = new Map<string, Feature[]>();
    const conPunto = LUGARES.filter((r) => r.latitude !== undefined);
    assert.equal(conPunto.length, 27);
    for (const r of conPunto) {
      assert.ok(Number.isFinite(r.longitude) && r.location_precision && r.dpa_canton && r.dpa_parroquia, r.id);
      const p: [number, number] = [r.longitude!, r.latitude!];
      const canton = cantones.find((f) => f.properties.dpa_canton === r.dpa_canton);
      assert.ok(canton && adentro(p, canton.geometry), `${r.id} fuera de ${r.dpa_canton}`);
      const prov = r.dpa_canton!.slice(0, 2);
      if (!parroquias.has(prov)) parroquias.set(prov, await geo(`parroquias/${prov}.geojson`));
      const parroquia = parroquias.get(prov)!.find((f) => f.properties.dpa_parroquia === r.dpa_parroquia);
      assert.ok(parroquia && adentro(p, parroquia.geometry), `${r.id} fuera de ${r.dpa_parroquia}`);
    }
  });

  it('lo que solo tiene el centro de la ciudad sale en la lista, sin punto en el mapa', async () => {
    const ciudad = LUGARES.filter((r) => r.location_precision === 'ciudad').map((r) => r.id).sort();
    assert.deepEqual(ciudad, ['a-23', 'a-43', 'a-44']);
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicos = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const id of ciudad) {
        const item = publicos.get(`in_seed_${id}`);
        assert.ok(item, `${id} no sale en la lista pública`);
        assert.equal(item.latitude, null, id);
        assert.equal(item.longitude, null, id);
        assert.ok(item.address_or_ref, id);
      }
      for (const r of LUGARES.filter((l) => l.latitude !== undefined && l.location_precision !== 'ciudad' && !l.merged_into)) {
        assert.equal(publicos.get(`in_seed_${r.id}`)?.latitude, r.latitude, r.id);
      }
    } finally {
      await server.stop();
    }
  });

  it('un lugar repetido queda en el historial del equipo y no sale dos veces en público', async () => {
    const repetidos = LUGARES.filter((r) => r.merged_into);
    assert.deepEqual(repetidos.map((r) => r.id), ['a-30']);
    const server = await startTestServer();
    try {
      const publicos = (await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`)).body.items as any[];
      const equipo = (await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=descartado`, { headers: curatorTokenHeader(TEST_CURATOR_TOKEN) })).body.items as any[];
      const sinSesion = (await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=descartado`)).body.items as any[];
      assert.ok(sinSesion.every((i) => i.curation_state === 'aprobado'), 'sin sesión no se ve lo descartado');
      for (const r of repetidos) {
        const queda = publicos.find((i) => i.id === `in_seed_${r.merged_into}`);
        assert.ok(queda.sources.some((s: { url: string }) => s.url === r.source_uri), 'conserva la fuente del repetido');
        assert.ok(!publicos.some((i) => i.id === `in_seed_${r.id}`));
        assert.equal(equipo.find((i) => i.id === `in_seed_${r.id}`)?.curation_state, 'descartado');
      }
    } finally {
      await server.stop();
    }
  });

  it('el punto llega al servidor y un registro completado reemplaza lo guardado que nadie tocó', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-'));
    const env = { PERSISTENCE_DIR: dir, UPLOADS_DIR: path.join(dir, 'u') };
    const intake = async (base: string) => (await jsonFetch(`${base}/api/v1/intake`, { headers: curatorTokenHeader(TEST_CURATOR_TOKEN) })).body.items as any[];
    let server = await startTestServer(env);
    try {
      const now = await intake(server.baseUrl);
      const coliseo = now.find((i) => i.id === 'in_seed_a-31');
      assert.equal(coliseo.latitude, -3.25578);
      assert.equal(coliseo.curation_state, 'aprobado');
      assert.deepEqual(now.find((i) => i.id === 'in_seed_a-32').help_types, ['techo', 'salud']);
      await server.stop();
      const viejo = { ...now.find((i) => i.id === 'in_seed_a-23'), city: 'San Vicente', created_at: '2026-12-23T13:42:10-05:00', updated_at: '2026-12-23T13:42:10-05:00' };
      await fs.writeFile(path.join(dir, 'intake.json'), JSON.stringify({ version: 1, saved_at: viejo.created_at, data: [viejo] }));
      server = await startTestServer(env);
      assert.equal((await intake(server.baseUrl)).find((i) => i.id === 'in_seed_a-23').city, 'Bahía de Caráquez');
    } finally {
      await server.stop();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
