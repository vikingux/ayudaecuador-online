import assert from 'node:assert/strict';
import { it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

it('la E25 en Loja da la ruta alterna y el derrame no dice más de lo confirmado', { timeout: 60000 }, async () => {
  const server = await startTestServer();
  try {
    const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
    const publicos = new Map((body.items as any[]).map((i) => [i.id, i]));
    const via = publicos.get('in_seed_v-82');
    assert.equal(via.operational_status, 'paso_parcial');
    assert.equal(via.alternate_route, 'Balsas – Chaguarpamba – Velacruz');
    const derrame = publicos.get('in_seed_v-83');
    assert.equal(derrame.operational_status, 'vigente');
    assert.match(derrame.summary, /Ministerio de Ambiente y Energía dijo que contuvo el derrame en el río Teaone/);
    assert.match(derrame.title, /río Teaone/);
    assert.deepEqual(EL_NINO_2026_RECORDS.find((r) => r.id === 'v-83')!.earlier!.map((e) => e.source_name), ['Primicias']);
    for (const i of [via, derrame]) assert.equal(i.latitude, null);
  } finally {
    await server.stop();
  }
});
