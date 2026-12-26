import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { reopenedRoads, readReviewed, type Item } from '../src/public/data.ts';
import { roadPoints } from '../src/public/keyPoints.ts';
import { encodeReviewedSnapshot } from '../src/public/reviewedCache.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();
const NOTA_DEL_CIERRE = 'https://example.org/cierre';
const NOTA_DE_LA_APERTURA = 'https://example.org/apertura';

const via = (id: string, reabierta: string, over: Record<string, unknown> = {}) => ({
  id: `in_prueba_${id}`, code: `AEC-RE-${id}`, category: 'via', flow: 'vias_alertas', operational_status: 'habilitada',
  curation_state: 'aprobado', verification_tier: 'medio', title: 'Vía cerrada: Camarones – Esmeraldas',
  summary: 'No hay paso para ningún vehículo.', raw_text: null, city: 'Esmeraldas', province: 'Esmeraldas',
  address_or_ref: 'Vía Camarones – Esmeraldas', latitude: null, longitude: null, sources: [{ url: NOTA_DEL_CIERRE, label: 'Medio', added_at: hace(60) }],
  relocation_history: [], merged_from_ids: [], ttl_hours: 6, created_at: hace(60), updated_at: reabierta, last_confirmed_at: reabierta, ...over,
});

describe('vías reabiertas', { timeout: 60_000 }, () => {
  it('salen dos días, sin lo no confirmado y sin la nota que contó el cierre', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-reabiertas-'));
    const data = [
      via('NUEVA', hace(2)),
      via('CON_NOTA', hace(3), { sources: [{ url: NOTA_DEL_CIERRE, label: 'Medio', added_at: hace(60) }, { url: NOTA_DE_LA_APERTURA, label: 'Medio', added_at: hace(3) }] }),
      via('VIEJA', hace(49)),
      via('DUDOSA', hace(1), { verification_tier: 'por_confirmar' }),
      via('SIN_APROBAR', hace(1), { curation_state: 'por_confirmar' }),
    ];
    await fs.writeFile(path.join(dir, 'intake.json'), JSON.stringify({ version: 1, saved_at: hace(0), data }));
    const server = await startTestServer({ PERSISTENCE_DIR: dir, PERSISTENCE_DISABLED: '', LOPDP_HMAC_KEY: '' });
    try {
      const { body } = await jsonFetch(`${server.baseUrl}/api/public/reviewed`);
      const abiertas = (body.items as any[]).filter((i) => i.id.startsWith('in_prueba_'));
      assert.deepEqual(abiertas.map((i) => i.id).sort(), ['in_prueba_CON_NOTA', 'in_prueba_NUEVA']);
      assert.deepEqual(abiertas.find((i) => i.id === 'in_prueba_NUEVA').sources, []);
      assert.deepEqual(abiertas.find((i) => i.id === 'in_prueba_CON_NOTA').sources, [{ url: NOTA_DE_LA_APERTURA }]);
    } finally {
      await server.stop();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('no repiten que está cerrada ni cuentan como vía afectada', () => {
    const { vias, reabiertas } = readReviewed({ items: [via('A', hace(2)), via('B', hace(2), { address_or_ref: null, title: 'Paso habilitado: San Vicente – San Isidro' })] });
    assert.deepEqual(vias, []);
    assert.deepEqual(reabiertas!.map((i) => [i.title, i.text]), [['Vía Camarones – Esmeraldas', ''], ['San Vicente – San Isidro', '']]);
    assert.doesNotMatch(JSON.stringify(reabiertas), /cerrada|No hay paso/i);
  });

  it('si otra lista todavía la da por afectada, no se dice que hay paso', () => {
    const r = (id: string, at: string) => ({ id, at }) as Item;
    const abiertas = [r('in_seed_v-01', hace(5)), r('in_seed_v-02', hace(1)), r('in_abc', hace(3))];
    assert.deepEqual(reopenedRoads(abiertas, [r('inf_seed_v-02', hace(9))]).map((i) => i.id), ['in_abc', 'in_seed_v-01']);
    assert.deepEqual(reopenedRoads(abiertas, null), [], 'sin la lista de afectadas no se puede saber');
    assert.deepEqual(reopenedRoads(undefined, []), []);
  });

  it('no se guardan en el teléfono', () => {
    const copia = encodeReviewedSnapshot(readReviewed({ items: [via('A', hace(2))] }), hace(0));
    assert.doesNotMatch(copia, /Camarones/);
  });

  it('los puntos clave las cuentan solo si hay', () => {
    const cerrada = { title: 'X', provinces: ['Manabí'], at: hace(1), state: { tone: 'danger', label: 'Cerrada' } } as Item;
    const reabiertas = (n: number) => roadPoints([cerrada], '', n).find(([label]) => label === 'Reabiertas')?.[1];
    assert.equal(reabiertas(2), '2 en los últimos dos días');
    assert.equal(reabiertas(0), undefined);
  });
});
