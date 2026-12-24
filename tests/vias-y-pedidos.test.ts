import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS, type CuratedTimelineRecord } from '../server/elNino2026Seed.ts';
import { placeAt, PROVINCES, readZone, type Parish } from '../src/public/boundaries.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

/**
 * 72 horas antes de abrir el cambio. Es una fecha escrita, no el reloj: la prueba da lo mismo cualquier día.
 * Lo que la fuente dijo antes de esta fecha solo puede ir al historial (earlier) de un registro que ya existía.
 */
const CORTE = '2026-12-21T00:00:00-05:00';
/** Un pedido de rescate o evacuación envejece rápido: solo entra si es de las últimas 24 horas. */
const RESCATE_DESDE = new Date(new Date(CORTE).getTime() + 48 * 3_600_000);

const NUEVOS = ['v-29', 'v-30', 'n-12', 'n-13', 'n-14', 'n-15', 'n-16', 'n-17', 'n-18', 'n-19', 'n-20', 'n-21'];
const HISTORIAL = { 'v-22': 'https://www.facebook.com/161513970536994/posts/1654331133375929' };

const byId = new Map(EL_NINO_2026_RECORDS.map((r) => [r.id, r]));
const nuevos = NUEVOS.map((id) => byId.get(id)!);
const textos = (r: CuratedTimelineRecord) => [r.title, r.summary, r.address_or_ref, r.items_or_capacity, r.verification_note, ...(r.earlier ?? []).map((e) => e.title)].filter(Boolean) as string[];

const GEO = path.resolve(import.meta.dirname, '..', 'public', 'geo', 'parroquias');
const parroquias = (province: string): Parish[] => JSON.parse(fs.readFileSync(path.join(GEO, `${PROVINCES[province].code}.geojson`), 'utf8')).features;

describe('vías cerradas y pedidos de Manabí, Guayas y Santa Elena', { timeout: 60000 }, () => {
  it('cada registro nuevo existe una sola vez, con su fuente, su fecha y su estado', () => {
    assert.equal(nuevos.filter(Boolean).length, NUEVOS.length);
    assert.equal(new Set(EL_NINO_2026_RECORDS.map((r) => r.id)).size, EL_NINO_2026_RECORDS.length);
    for (const r of nuevos) {
      assert.equal(r.source_name, 'Polimétrica', r.id);
      assert.match(r.source_uri, /^https:\/\//, r.id);
      assert.match(r.published_at, /^2026-12-\d\dT\d\d:\d\d:\d\d-05:00$/, r.id);
      assert.equal(r.needs_verification, false, r.id);
      for (const e of r.earlier ?? []) {
        assert.equal(e.source_name, 'Polimétrica', r.id);
        assert.ok(e.published_at <= r.published_at, `${r.id}: el historial va antes de la fuente`);
      }
    }
    assert.deepEqual(nuevos.filter((r) => r.category === 'via').map((r) => [r.id, r.operational_status]), [['v-29', 'cerrada_total'], ['v-30', 'cerrada_total']]);
    for (const r of nuevos.filter((x) => x.category === 'necesidad')) assert.equal(r.operational_status, 'abierta', r.id);
  });

  it('nada de lo nuevo es anterior al corte', () => {
    for (const r of nuevos) {
      for (const at of [r.published_at, ...(r.earlier ?? []).map((e) => e.published_at)]) {
        assert.ok(new Date(at) >= new Date(CORTE), `${r.id}: ${at} es anterior al corte`);
      }
    }
  });

  it('ningún rescate ni evacuación tiene más de 24 horas', () => {
    for (const r of nuevos) {
      if (textos(r).some((t) => /rescat|evacu/i.test(t))) assert.ok(new Date(r.published_at) >= RESCATE_DESDE, r.id);
    }
  });

  it('a los registros que ya existían solo se les suma historial', () => {
    for (const [id, url] of Object.entries(HISTORIAL)) {
      const r = byId.get(id)!;
      assert.ok(r.earlier?.some((e) => e.source_uri === url && e.source_name === 'Polimétrica'), id);
    }
  });

  it('no trae contactos, cuentas, menores ni títulos genéricos', () => {
    for (const r of nuevos) {
      assert.equal(r.public_contact, null, r.id);
      for (const t of textos(r)) {
        assert.doesNotMatch(t, /\d[\d\s.-]{6,}\d/, `${r.id}: ${t}`);
        assert.doesNotMatch(t, /[\w.+-]+@[\w-]+\.\w/, `${r.id}: ${t}`);
        assert.doesNotMatch(t, /\b(cuenta|ahorros|corriente|transferencia)\b/i, `${r.id}: ${t}`);
        assert.doesNotMatch(t, /\b(niñ[oa]s?|menor(es)? de edad|embarazada)\b/i, `${r.id}: ${t}`);
      }
      assert.doesNotMatch(r.title, /^piden\b/i, r.id);
      assert.doesNotMatch(r.title, /reportad[oa] el|\d+ dic/i, r.id);
    }
  });

  it('la ciudad es el cantón oficial, y cada punto cae en su cantón y su parroquia', () => {
    for (const r of nuevos) {
      assert.ok(r.dpa_canton && r.dpa_parroquia?.startsWith(r.dpa_canton), r.id);
      const parishes = parroquias(r.province);
      const painted = readZone({ provinces: [r.province], text: r.city }, [{ province: r.province, parishes }]);
      assert.equal(painted.whole, false, `${r.id}: «${r.city}» no es un cantón de ${r.province}`);
      assert.ok(painted.areas[0].parishes.some((p) => p.properties.dpa_parroquia === r.dpa_parroquia), `${r.id}: ${r.dpa_parroquia} no es de ${r.city}`);
      if (r.location_precision === 'ciudad') assert.equal(r.latitude, undefined, `${r.id}: lo que solo tiene la ciudad no lleva punto`);
      if (r.latitude === undefined) continue;
      const parroquia = parishes.find((p) => p.properties.dpa_parroquia === r.dpa_parroquia)!;
      assert.ok(placeAt([parroquia], { lat: r.latitude!, lng: r.longitude! }), `${r.id} fuera de ${r.dpa_parroquia}`);
    }
  });

  it('lo que sale como alerta no lleva punto: el mapa pinta su zona', () => {
    // Solo n-17 pide cosas que se pueden donar; el resto de necesidades sale como alerta.
    const alertas = nuevos.filter((r) => r.category === 'necesidad' && r.id !== 'n-17');
    assert.equal(alertas.length, 9);
    for (const r of alertas) assert.equal(r.latitude, undefined, r.id);
  });

  it('sale en la lista pública, y lo que no tiene punto exacto, sin punto', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicos = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const r of nuevos) {
        const item = publicos.get(`in_seed_${r.id}`);
        assert.ok(item, `${r.id} no sale en la lista pública`);
        assert.equal(item.operational_status, r.operational_status, r.id);
        assert.equal(item.latitude, r.latitude ?? null, r.id);
      }
    } finally {
      await server.stop();
    }
  });
});
