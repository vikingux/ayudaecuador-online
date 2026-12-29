import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { describe, it } from 'node:test';
import { ALBERGUES_OFICIALES, INFORME_ALBERGUES } from '../server/alberguesOficiales.ts';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

const YA_ESTABAN = ['a-18', 'a-19', 'a-23', 'a-29', 'a-36', 'a-37', 'a-42', 'a-43', 'a-75', 'a-88', 'a-89', 'a-90'];
const CERRADO = 'a-50';
const ABIERTOS = ALBERGUES_OFICIALES.filter((r) => r.id !== CERRADO);
const plano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

describe('albergues abiertos del informe oficial', { timeout: 60000 }, () => {
  it('los de la tabla llevan la fuente oficial, y un id que no se repite', () => {
    assert.equal(ALBERGUES_OFICIALES.length, 34);
    const ids = EL_NINO_2026_RECORDS.map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const r of ALBERGUES_OFICIALES) {
      assert.equal(r.source_uri, INFORME_ALBERGUES.source_uri, r.id);
      assert.equal(r.public_contact, null, r.id);
      assert.deepEqual(r.help_types, ['techo'], r.id);
    }
  });

  it('los albergues, las familias y las personas suman lo mismo que el informe', () => {
    const abiertos = [...ABIERTOS.map((r) => r.id), ...YA_ESTABAN];
    const suma = [0, 0];
    for (const id of abiertos) {
      const [, personas, familias] = /a (\d+) personas de (\d+) familias/.exec(EL_NINO_2026_RECORDS.find((r) => r.id === id)!.summary)!;
      suma[0] += Number(familias);
      suma[1] += Number(personas);
    }
    assert.deepEqual([abiertos.length, ...suma], [45, 812, 2439]);
  });

  it('la cifra corta de cada albergue es la misma que la de su resumen', () => {
    for (const id of [...ABIERTOS.map((r) => r.id), ...YA_ESTABAN]) {
      const { summary, items_or_capacity } = EL_NINO_2026_RECORDS.find((r) => r.id === id)!;
      const personas = /a (\d+) personas de \d+ familias/.exec(summary)![1];
      assert.match(items_or_capacity!, new RegExp(`(\\(|; )${personas} (personas\\) )?el 28 de diciembre$`), id);
    }
  });

  it('el que tiene más personas que cupo pide preguntar antes de ir', () => {
    for (const id of ['a-43', 'a-75']) {
      const { summary } = EL_NINO_2026_RECORDS.find((r) => r.id === id)!;
      const [, cupo, personas] = /capacidad para (\d+) personas\. .* acogía a (\d+) personas .* Pregunta si hay cupo antes de ir\.$/.exec(summary)!;
      assert.ok(Number(personas) > Number(cupo), id);
    }
  });

  it('lo que está listo sin abrir pide preguntar antes, y lo cerrado no sale como activo', async () => {
    const server = await startTestServer();
    try {
      const items = (await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`)).body.items as any[];
      const publico = (id: string) => items.find((i) => i.id === `in_seed_${id}`);
      for (const id of ['a-20', 'a-21', 'a-31']) {
        assert.equal(publico(id).verification_tier, 'por_confirmar', id);
        assert.match(publico(id).summary, /no lo da por abierto\. Pregunta en el municipio antes de ir/, id);
      }
      for (const id of ['a-28', 'a-32', CERRADO]) assert.notEqual(publico(id)?.operational_status, 'activo', id);
      const chamanga = EL_NINO_2026_RECORDS.find((r) => r.id === CERRADO)!;
      assert.match(chamanga.summary, /^Cerrado, .* cerró el 26 de diciembre\.$/);
      assert.equal(chamanga.items_or_capacity, null);
    } finally {
      await server.stop();
    }
  });

  it('cada parroquia existe y es de su provincia', async () => {
    for (const r of ALBERGUES_OFICIALES) {
      const { features } = JSON.parse(await fs.readFile(`public/geo/parroquias/${r.dpa_canton!.slice(0, 2)}.geojson`, 'utf8'));
      const p = features.find((f: any) => f.properties.dpa_parroquia === r.dpa_parroquia)?.properties;
      assert.ok(p, `${r.id}: ${r.dpa_parroquia}`);
      assert.equal(plano(p.provincia), plano(r.province), r.id);
      assert.equal(plano(p.canton), plano(r.city), r.id);
    }
  });

  it('salen en la lista pública con la fecha del informe, y sin punto cuando no hay uno seguro', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicos = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const id of [...ABIERTOS.map((r) => r.id), ...YA_ESTABAN]) {
        const item = publicos.get(`in_seed_${id}`);
        assert.equal(item?.operational_status, 'activo', id);
        assert.equal(Date.parse(item.last_confirmed_at ?? item.created_at), Date.parse(INFORME_ALBERGUES.published_at), id);
        assert.equal(item.verification_tier, 'oficial', id);
      }
      const conPunto = ABIERTOS.filter((r) => publicos.get(`in_seed_${r.id}`).latitude !== null).map((r) => r.id);
      assert.deepEqual(conPunto, ['a-54', 'a-65', 'a-72']);
    } finally {
      await server.stop();
    }
  });
});
