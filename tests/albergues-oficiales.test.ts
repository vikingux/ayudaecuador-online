import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { describe, it } from 'node:test';
import { ALBERGUES_OFICIALES, INFORME_ALBERGUES } from '../server/alberguesOficiales.ts';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

const YA_ESTABAN = ['a-18', 'a-19', 'a-23', 'a-29', 'a-36', 'a-37', 'a-42'];
const plano = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

describe('albergues abiertos del informe oficial', { timeout: 60000 }, () => {
  it('los 30 que faltaban llevan la fuente oficial, y un id que no se repite', () => {
    assert.equal(ALBERGUES_OFICIALES.length, 30);
    const ids = EL_NINO_2026_RECORDS.map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const r of ALBERGUES_OFICIALES) {
      assert.equal(r.source_uri, INFORME_ALBERGUES.source_uri, r.id);
      assert.equal(r.public_contact, null, r.id);
      assert.deepEqual(r.help_types, ['techo'], r.id);
    }
  });

  it('las personas suman lo mismo que el informe', () => {
    const personas = (id: string) => Number(/a (\d+) personas de \d+ familias/.exec(EL_NINO_2026_RECORDS.find((r) => r.id === id)!.summary)![1]);
    const total = [...ALBERGUES_OFICIALES.map((r) => r.id), ...YA_ESTABAN].reduce((n, id) => n + personas(id), 0);
    // El informe cuenta 2.043: faltan aquí la Escuela Margarita Cortés (8) y el exgeriátrico de Manta (106).
    assert.equal(total, 2043 - 8 - 106);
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
      for (const id of [...ALBERGUES_OFICIALES.map((r) => r.id), ...YA_ESTABAN]) {
        const item = publicos.get(`in_seed_${id}`);
        assert.equal(item?.operational_status, 'activo', id);
        assert.equal(Date.parse(item.last_confirmed_at ?? item.created_at), Date.parse(INFORME_ALBERGUES.published_at), id);
        assert.equal(item.verification_tier, 'oficial', id);
      }
      const conPunto = ALBERGUES_OFICIALES.filter((r) => publicos.get(`in_seed_${r.id}`).latitude !== null).map((r) => r.id);
      assert.deepEqual(conPunto, ['a-54', 'a-65', 'a-72']);
    } finally {
      await server.stop();
    }
  });
});
