import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS, type CuratedTimelineRecord } from '../server/elNino2026Seed.ts';
import { PROVINCES, readBoundaries, readZone, type Parish } from '../src/public/boundaries.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

/**
 * 72 horas antes de abrir el cambio, el 24 de diciembre a las 09:00. Es una fecha escrita, no el reloj: la
 * prueba da lo mismo cualquier día. Lo anterior a esta fecha no entra.
 */
const CORTE = '2026-12-21T09:00:00-05:00';
/** Un rescate o una evacuación envejece rápido: solo entra si es de las últimas 24 horas. */
const RESCATE_DESDE = new Date(new Date(CORTE).getTime() + 48 * 3_600_000);

const NUEVOS = { 'v-31': 'paso_parcial', 'v-32': 'cerrada_total', 'v-33': 'paso_parcial', 'v-34': 'vigente' } as const;

const byId = new Map(EL_NINO_2026_RECORDS.map((r) => [r.id, r]));
const nuevos = Object.keys(NUEVOS).map((id) => byId.get(id)!);
const textos = (r: CuratedTimelineRecord) => [r.title, r.summary, r.address_or_ref, r.items_or_capacity, r.verification_note, ...(r.earlier ?? []).map((e) => e.title)].filter(Boolean) as string[];

const GEO = path.resolve(import.meta.dirname, '..', 'public', 'geo', 'parroquias');
/** Como en el mapa: sin las zonas en estudio, que no son de ningún cantón (Chimborazo tiene una). */
const parroquias = (province: string): Parish[] =>
  readBoundaries(JSON.parse(fs.readFileSync(path.join(GEO, `${PROVINCES[province].code}.geojson`), 'utf8')).features).parishes;

describe('vías y avisos del corte del 24 de diciembre', { timeout: 60000 }, () => {
  it('cada registro nuevo existe una sola vez, con su fuente, su fecha y su estado', () => {
    assert.equal(nuevos.filter(Boolean).length, Object.keys(NUEVOS).length);
    assert.equal(new Set(EL_NINO_2026_RECORDS.map((r) => r.id)).size, EL_NINO_2026_RECORDS.length);
    for (const r of nuevos) {
      assert.equal(r.source_name, 'Polimétrica', r.id);
      assert.match(r.source_uri, /^https:\/\/[^#]+$/, r.id);
      assert.match(r.published_at, /^2026-12-\d\dT\d\d:\d\d:\d\d-05:00$/, r.id);
      assert.equal(r.needs_verification, false, r.id);
      assert.equal(r.is_public, true, r.id);
      assert.equal(r.operational_status, NUEVOS[r.id as keyof typeof NUEVOS], r.id);
      assert.equal(r.category, r.id === 'v-34' ? 'alerta' : 'via', r.id);
      for (const e of r.earlier ?? []) {
        assert.equal(e.source_name, 'Polimétrica', r.id);
        assert.ok(e.published_at <= r.published_at, `${r.id}: el historial va antes de la fuente`);
      }
    }
  });

  it('nada de lo nuevo es anterior al corte', () => {
    for (const r of nuevos) {
      for (const at of [r.published_at, ...(r.earlier ?? []).map((e) => e.published_at)]) {
        assert.ok(new Date(at) >= new Date(CORTE), `${r.id}: ${at} es anterior al corte`);
      }
    }
  });

  it('ningún rescate ni evacuación tiene más de 24 horas', () => {
    const conRescate = nuevos.filter((r) => textos(r).some((t) => /rescat|evacu/i.test(t)));
    assert.deepEqual(conRescate.map((r) => r.id), ['v-34']);
    for (const r of conRescate) assert.ok(new Date(r.published_at) >= RESCATE_DESDE, r.id);
  });

  it('no repite una fuente que ya está en otro registro', () => {
    const otras = new Set(EL_NINO_2026_RECORDS.filter((r) => !(r.id in NUEVOS)).flatMap((r) => [r.source_uri, ...(r.earlier ?? []).map((e) => e.source_uri)]));
    for (const r of nuevos) {
      for (const uri of [r.source_uri, ...(r.earlier ?? []).map((e) => e.source_uri)]) assert.ok(!otras.has(uri), `${r.id}: ${uri}`);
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

  it('ninguno lleva punto: las fuentes nombran el tramo o la comunidad, no un lugar exacto', () => {
    for (const r of nuevos) {
      assert.equal(r.location_precision, 'ciudad', r.id);
      assert.equal(r.latitude, undefined, r.id);
      assert.equal(r.longitude, undefined, r.id);
    }
  });

  it('la ciudad es un cantón o una parroquia oficial, con sus códigos del DPA', () => {
    for (const r of nuevos) {
      const parishes = parroquias(r.province);
      const painted = readZone({ provinces: [r.province], text: r.city }, [{ province: r.province, parishes }]);
      assert.equal(painted.whole, false, `${r.id}: «${r.city}» no es un cantón ni una parroquia de ${r.province}`);
      const found = painted.areas.flatMap((a) => a.parishes);
      assert.ok(found.every((p) => p.properties.dpa_canton === r.dpa_canton), `${r.id}: ${r.city} no es del cantón ${r.dpa_canton}`);
      if (r.dpa_parroquia) {
        assert.ok(r.dpa_parroquia.startsWith(r.dpa_canton!), r.id);
        assert.ok(found.some((p) => p.properties.dpa_parroquia === r.dpa_parroquia), `${r.id}: ${r.dpa_parroquia} no es de ${r.city}`);
      }
    }
    // La Ruta del Spondylus cruza Manglaralto y Colonche: lleva el cantón y no una sola parroquia.
    assert.equal(byId.get('v-31')!.dpa_parroquia, undefined);
    // La alerta nombra su parroquia rural, así el mapa pinta solo esa zona y no todo Machala.
    const retiro = readZone({ provinces: ['El Oro'], text: 'El Retiro' }, [{ province: 'El Oro', parishes: parroquias('El Oro') }]);
    assert.deepEqual(retiro.areas.flatMap((a) => a.parishes.map((p) => p.properties.dpa_parroquia)), ['070152']);
  });

  it('sale en la lista pública con su estado y sin punto', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicos = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const r of nuevos) {
        const item = publicos.get(`in_seed_${r.id}`);
        assert.ok(item, `${r.id} no sale en la lista pública`);
        assert.equal(item.operational_status, r.operational_status, r.id);
        assert.equal(item.latitude, null, r.id);
      }
    } finally {
      await server.stop();
    }
  });
});
