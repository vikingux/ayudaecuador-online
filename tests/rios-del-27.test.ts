import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

const registro = (id: string) => EL_NINO_2026_RECORDS.find((r) => r.id === id)!;

describe('ríos desbordados, informe oficial del 27 de diciembre', { timeout: 60000 }, () => {
  it('Daule entra y Milagro sale, y el número del título coincide con la lista', () => {
    const { title, summary, city } = registro('v-36');
    assert.match(summary, /Daule: río Pula, en Laurel/);
    assert.doesNotMatch(`${summary} ${city}`, /Milagro/);
    // Un desbordamiento por cada río o estero que nombra el texto
    const lista = summary.split(' No cruces')[0];
    const total = lista.split('. ').reduce((n, canton) => n + canton.split(/: |, y /).slice(1)
      .reduce((m, tramo) => m + (/^ríos /.test(tramo) ? tramo.split(/, | y /).length : 1), 0), 0);
    assert.equal(total, Number(/(\d+) desbordamientos/.exec(title)![1]));
  });

  it('las dos alertas salen como oficiales y guardan el aviso del 24', async () => {
    const server = await startTestServer();
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
      const publicas = new Map((body.items as any[]).map((i) => [i.id, i]));
      for (const id of ['v-36', 'v-37']) {
        const item = publicas.get(`in_seed_${id}`);
        assert.equal(item.operational_status, 'vigente', id);
        assert.equal(item.verification_tier, 'oficial', id);
        assert.equal(registro(id).earlier![0].source_name, 'Teleamazonas', id);
      }
    } finally {
      await server.stop();
    }
  });
});
