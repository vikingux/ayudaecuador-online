import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildHistory } from '../server/publicHistory.ts';
import { byDay, lookOf, readHistory } from '../src/public/history.ts';
import { jsonFetch, startTestServer } from './helpers.ts';

type Item = Parameters<typeof buildHistory>[0][number];
const NOTA = 'https://example.org/nota';
const item = (over: Partial<Item> = {}): Item => ({
  id: 'in_seed_v-1', category: 'via', curation_state: 'aprobado', verification_tier: 'medio', operational_status: 'cerrada_total',
  title: 'Vía cerrada: Canoa – Jama', province: 'Manabí', address_or_ref: null, sources: [{ url: NOTA, label: 'x', added_at: '' }],
  source_published_at: '2026-12-24T10:00:00-05:00', last_confirmed_at: '2026-12-24T10:00:00-05:00', ...over,
});
const historia = (items: Item[], records: Parameters<typeof buildHistory>[1] = []) => buildHistory(items, records, (t) => t.replace(/09\d{8}/g, '[TELÉFONO]'));

describe('cronología pública', { timeout: 60_000 }, () => {
  it('cuenta el cierre y la reapertura, aunque la vía ya no salga entre las afectadas', () => {
    const [ultimo, primero] = historia([item({ operational_status: 'habilitada', last_confirmed_at: '2026-12-25T08:00:00-05:00' })]);
    assert.deepEqual([primero.change, primero.title, primero.source?.url], ['registro', 'Vía cerrada: Canoa – Jama', NOTA]);
    assert.deepEqual([ultimo.change, ultimo.title, ultimo.source], ['reabierta', 'Canoa – Jama', null], 'la nota del cierre no prueba la reapertura');
  });

  it('dice cuándo terminó una alerta', () => {
    const [ultimo] = historia([item({ category: 'alerta', title: 'Río crecido', operational_status: 'levantada', last_confirmed_at: '2026-12-25T08:00:00-05:00' })]);
    assert.deepEqual([ultimo.change, ultimo.title], ['terminada', 'Río crecido']);
  });

  it('incluye lo que decía antes, sin repetir un título igual ni citar la cuenta de una persona', () => {
    const antes = (title: string, source_name: string, published_at: string) => ({ title, source_name, source_uri: NOTA, published_at });
    const eventos = historia([item()], [{ id: 'v-1', source_name: 'El Diario', source_uri: NOTA, earlier: [
      antes('Vía cerrada: Canoa – Jama', 'Radio Uno', '2026-12-23T10:00:00-05:00'),
      antes('Canoa – Jama: paso parcial', 'Radio Uno', '2026-12-22T10:00:00-05:00'),
      antes('Agua en Canoa', '@alguien', '2026-12-21T10:00:00-05:00'),
    ] }]);
    assert.deepEqual(eventos.map((e) => [e.at.slice(0, 10), e.title]), [['2026-12-23', 'Vía cerrada: Canoa – Jama'], ['2026-12-22', 'Canoa – Jama: paso parcial']]);
    assert.doesNotMatch(JSON.stringify(eventos), /alguien/);
  });

  it('deja fuera lo no confirmado, lo descartado y los enlaces o teléfonos privados', () => {
    assert.deepEqual(historia([item({ verification_tier: 'por_confirmar' }), item({ curation_state: 'descartado' }), item({ category: 'necesidad' })]), []);
    for (const url of ['https://wa.me/1', 'http://example.org/', 'https://a:b@example.org/', 'https://example.org/?t=0990000000']) {
      assert.equal(historia([item({ sources: [{ url, label: '', added_at: '' }] })])[0].source, null, url);
    }
    assert.match(historia([item({ title: 'Vía cerrada, llamar al 0990000000' })])[0].title, /\[TELÉFONO\]$/);
  });

  it('agrupa por el día de Ecuador y suma lo nacional a cada provincia', () => {
    const e = (id: string, at: string, province: string) => ({ id, at, province, category: 'via', change: 'registro', title: id, source: null });
    const events = readHistory({ events: [e('a', '2026-12-26T04:30:00Z', 'Manabí'), e('b', '2026-12-25T12:00:00Z', 'Nacional'), e('c', '2026-12-24T12:00:00Z', 'Guayas'), { id: 'roto' }] });
    const dias = byDay(events, 'Manabí');
    assert.deepEqual(dias.map((d) => [d.day, d.events.map((x) => [x.hour, x.province])]), [['Viernes, 25 de diciembre', [['23:30', 'Manabí'], ['07:00', 'Todo el país']]]]);
    assert.throws(() => readHistory({}));
  });

  it('pinta de rojo solo lo cerrado, y de verde lo que terminó', () => {
    const look = (title: string, category: 'via' | 'alerta' = 'via', change: 'registro' | 'reabierta' = 'registro') => lookOf({ title, category, change });
    for (const t of ['Vía cerrada: Canoa', 'Puente Gemelo cerrado', 'Cierre temporal: Guaranda', 'Sin paso por tierra a El Bálsamo']) assert.equal(look(t), 'cerrada', t);
    for (const t of ['Baños – Puyo: paso parcial', 'Socavón en Vuelta Larga']) assert.equal(look(t), 'problema', t);
    assert.equal(look('Río desbordado', 'alerta'), 'alerta');
    assert.equal(look('Canoa – Jama', 'via', 'reabierta'), 'bien');
  });

  it('el servidor la publica en orden, con fuentes y sin cuentas de personas', async () => {
    const server = await startTestServer();
    try {
      const { res, body } = await jsonFetch(`${server.baseUrl}/api/public/history`);
      assert.equal(res.status, 200);
      const { events } = body as { events: ReturnType<typeof buildHistory> };
      assert.ok(events.length > 50);
      assert.deepEqual(events.map((e) => Date.parse(e.at)), events.map((e) => Date.parse(e.at)).sort((a, b) => b - a));
      assert.equal(new Set(events.map((e) => e.id)).size, events.length);
      assert.ok(events.every((e) => e.source?.url.startsWith('https://') && !e.source.name?.startsWith('@')));
    } finally {
      await server.stop();
    }
  });
});
