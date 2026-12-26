import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { numeros } from '../scripts/rutas-osm.mjs';
import { PROVINCES } from '../src/public/boundaries.ts';
import { readRoute, type RouteFeature } from '../src/public/routes.ts';
import { TEST_CURATOR_TOKEN, curatorTokenHeader, jsonFetch, startTestServer } from './helpers.ts';

const DIR = path.resolve(import.meta.dirname, '..', 'public', 'geo', 'rutas');
const KB = 1024;
const indice = JSON.parse(fs.readFileSync(path.join(DIR, 'indice.json'), 'utf8'));
const archivo = (codigo: string) => fs.readFileSync(path.join(DIR, `${codigo}.geojson`), 'utf8');
const rutasDe = (province: string): RouteFeature[] => JSON.parse(archivo(PROVINCES[province].code)).features;
const CON_TRONCAL = EL_NINO_2026_RECORDS.filter((r) => r.route_ref);
const team = { headers: curatorTokenHeader(TEST_CURATOR_TOKEN) };

describe('troncales con número en el mapa', { timeout: 60000 }, () => {
  it('lee el número de OpenStreetMap, también cuando la vía tiene dos', () => {
    assert.deepEqual(numeros('E15;E40'), ['E15', 'E40']);
    assert.deepEqual(numeros('E35; E25'), ['E35', 'E25']);
    assert.deepEqual(numeros('E 15'), ['E15']);
    assert.deepEqual(numeros('e-28b'), ['E28B']);
    // Las vías de un cantón o una provincia no son de la red estatal
    assert.deepEqual(numeros('MA-12;E30'), ['E30']);
    assert.deepEqual(numeros(undefined), []);
  });

  it('hay un archivo por provincia, con la fuente y solo números de la red estatal', () => {
    assert.deepEqual(indice.provincias.map((p: { dpa_provincia: string }) => p.dpa_provincia).sort(), Object.values(PROVINCES).map((p) => p.code).sort());
    assert.match(indice.fuente, /OpenStreetMap/);
    assert.match(indice.licencia, /ODbL/);
    for (const { dpa_provincia: codigo, rutas } of indice.provincias) {
      const datos = JSON.parse(archivo(codigo));
      assert.match(datos.fuente, /OpenStreetMap/, codigo);
      const refs = datos.features.map((f: RouteFeature) => f.properties.ref);
      assert.deepEqual(refs, rutas, codigo);
      assert.equal(new Set(refs).size, refs.length, codigo);
      for (const f of datos.features as RouteFeature[]) {
        assert.match(f.properties.ref, /^E\d+[A-Z]?$/, codigo);
        assert.deepEqual(Object.keys(f.properties), ['ref'], `${codigo}: solo el número, sin nombre`);
        assert.equal(f.geometry.type, 'MultiLineString', codigo);
      }
    }
  });

  it('cada troncal queda dentro de la caja de su provincia', () => {
    for (const [province, { code, box: [west, south, east, north] }] of Object.entries(PROVINCES)) {
      const margen = 0.01;
      for (const f of JSON.parse(archivo(code)).features as RouteFeature[]) {
        for (const [lng, lat] of f.geometry.coordinates.flat()) {
          assert.ok(lng >= west - margen && lng <= east + margen && lat >= south - margen && lat <= north + margen, `${province} ${f.properties.ref}: ${lat}, ${lng}`);
        }
      }
    }
  });

  it('pesa poco: hasta 100 KB por provincia y menos de 800 KB en total', () => {
    let total = 0;
    for (const { dpa_provincia: codigo } of indice.provincias) {
      const bytes = Buffer.byteLength(archivo(codigo).replace(/\r\n/g, '\n'));
      assert.ok(bytes <= 100 * KB, `${codigo}: ${Math.round(bytes / KB)} KB`);
      total += bytes;
    }
    assert.ok(total < 800 * KB, `${Math.round(total / KB)} KB en total`);
  });

  it('cada vía con troncal la nombra en su texto y la encuentra en su provincia', () => {
    assert.deepEqual(CON_TRONCAL.map((r) => `${r.id} ${r.route_ref}`), ['v-05 E15', 'v-13 E15', 'v-15 E582', 'v-22 E20', 'v-43 E15', 'v-50 E15', 'v-75 E15', 'v-51 E15', 'v-52 E15', 'v-53 E15', 'v-55 E15', 'v-64 E15', 'v-70 E15']);
    for (const r of CON_TRONCAL) {
      assert.equal(r.category, 'via', r.id);
      assert.match(`${r.title} ${r.address_or_ref}`, new RegExp(`\\b${r.route_ref}\\b`), `${r.id}: la fuente no nombra ${r.route_ref}`);
      const trazado = readRoute(rutasDe(r.province), r.route_ref!);
      assert.ok(trazado?.length, `${r.id}: ${r.route_ref} no está en ${r.province}`);
      // Leaflet pide [lat, lng]: en Ecuador la latitud va de -5 a 2 y la longitud de -92 a -75
      const [lat, lng] = trazado![0][0];
      assert.ok(lat > -6 && lat < 2 && lng < -75, `${r.id}: ${lat}, ${lng}`);
    }
    assert.equal(readRoute(rutasDe('Manabí'), 'E999'), null);
  });

  it('el número llega a la respuesta, también a lo que ya estaba guardado', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ayudaec-'));
    const env = { PERSISTENCE_DIR: dir, UPLOADS_DIR: path.join(dir, 'u') };
    let server = await startTestServer(env);
    try {
      const antes = (await jsonFetch(`${server.baseUrl}/api/v1/intake`, team)).body.items as any[];
      await server.stop();
      // Una copia guardada antes de que existiera el número
      const data = antes.filter((i) => i.id === 'in_seed_v-22').map(({ route_ref: _, ...i }) => i);
      await fsp.writeFile(path.join(dir, 'intake.json'), JSON.stringify({ version: 1, saved_at: data[0].created_at, data }));
      server = await startTestServer(env);
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      assert.equal((body.items as any[]).find((i) => i.id === 'in_seed_v-22')?.route_ref, 'E20');
      const vias = (await jsonFetch(`${server.baseUrl}/api/v1/infrastructure`)).body.reports as any[];
      assert.equal(vias.find((r) => r.id === 'inf_seed_v-05')?.route_ref, 'E15');
      // La lista pública lee los registros revisados: cada vía con troncal llega con su número.
      const lista = (await jsonFetch(`${server.baseUrl}/api/public/reviewed`)).body.items as any[];
      const numeros = Object.fromEntries(lista.filter((i) => i.route_ref).map((i) => [i.id, i.route_ref]));
      assert.deepEqual(numeros, { 'in_seed_v-05': 'E15', 'in_seed_v-15': 'E582', 'in_seed_v-22': 'E20', 'in_seed_v-43': 'E15', 'in_seed_v-50': 'E15', 'in_seed_v-51': 'E15', 'in_seed_v-52': 'E15', 'in_seed_v-53': 'E15', 'in_seed_v-55': 'E15', 'in_seed_v-64': 'E15', 'in_seed_v-70': 'E15', 'in_seed_v-75': 'E15' });
    } finally {
      await server.stop();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  });
});
