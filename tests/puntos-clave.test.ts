import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Item, RainDay } from '../src/public/data.ts';
import { alertPoints, rainPoints, roadPoints, shelterPoints, type KeyPoint } from '../src/public/keyPoints.ts';
import type { RainLevel } from '../src/data/rainLevels.ts';

const filas = (points: KeyPoint[]) => new Map(points.map(([label, value]) => [label, value]));
const item = (title: string, province: string, at: string, danger = false): Item => ({
  id: title, title, sub: '', provinces: [province], point: null, facts: [], at, freshHours: 6, source: null,
  state: danger ? { tone: 'danger', label: 'Cerrada' } : { tone: 'warn', label: 'Con problemas' },
});
const vias = [
  item('Camarones', 'Esmeraldas', '2026-12-24T14:09:00-05:00', true),
  item('Pines', 'Esmeraldas', '2026-12-24T10:00:00-05:00', true),
  item('Canoa', 'Manabí', '2026-12-23T10:00:00-05:00', true),
  item('Alóag', 'Pichincha', '2026-12-24T15:00:00-05:00'),
];
const dia = (date: string, niveles: [string, string, RainLevel | null][]): RainDay => ({ date, cantons: niveles.map(([province, canton, level]) => ({ province, canton, mm: 0, level })) });
const hoy = dia('2026-12-25', [['Esmeraldas', 'Muisne', 'muy_alto'], ['Esmeraldas', 'Atacames', 'muy_alto'], ['Manabí', 'Chone', 'alto'], ['Manabí', 'Manta', null], ['Napo', 'Tena', null]]);
const manana = dia('2026-12-26', [['Esmeraldas', 'Muisne', 'medio'], ['Esmeraldas', 'Atacames', null], ['Manabí', 'Chone', 'alto'], ['Manabí', 'Manta', null], ['Napo', 'Tena', null]]);

describe('puntos clave debajo del mapa', () => {
  it('vías: cuántas cerradas, dónde hay más y el último dato de un cierre', () => {
    const p = filas(roadPoints(vias, ''));
    assert.equal(p.get('Cerradas'), '3');
    assert.equal(p.get('Con problemas'), '1');
    assert.equal(p.get('Más cierres'), 'Esmeraldas (2) y Manabí (1)');
    assert.match(p.get('Último dato')!, /^Camarones\. .*14:09$/);
    assert.match(p.get('Antes de viajar')!, /Confirma/);
  });

  it('con una provincia elegida no repite su nombre, y sin cierres no dice que esté todo abierto', () => {
    const p = filas(roadPoints([vias[3]], 'Pichincha'));
    assert.equal(p.has('Más cierres'), false);
    assert.equal(p.get('Cerradas'), 'Ninguna registrada');
  });

  it('lluvia: dónde más, dónde menos y cómo viene mañana', () => {
    const p = filas(rainPoints([hoy, manana], 0, ''));
    assert.equal(p.get('Lluvia muy alta'), '2 cantones. Más en Esmeraldas (2)');
    assert.equal(p.get('Menos lluvia'), 'Napo');
    assert.equal(p.get('Mañana'), 'Lluvia fuerte en 1 cantón; hoy son 3');
    assert.match(p.get('Ten en cuenta')!, /no una alerta oficial.*no significa que no haya peligro/);
    assert.equal(filas(rainPoints([hoy, manana], 1, '')).has('Mañana'), false);
  });

  it('lluvia: cada fila lleva el color de su nivel, y ninguna otra se confunde con uno', () => {
    const marcas = (dias: RainDay[]) => rainPoints(dias, 0, '').map(([label, , mark]) => [label, mark]);
    assert.deepEqual(marcas([hoy, manana]), [
      ['Lluvia muy alta', 'muy_alto'], ['Lluvia alta', 'alto'], ['Menos lluvia', 'bajo'], ['Mañana', 'neutro'], ['Ten en cuenta', 'neutro'],
    ]);
    const seco = dia('2026-12-25', [['Napo', 'Tena', null]]);
    assert.ok(marcas([seco, seco]).every(([, mark]) => mark === 'neutro' || mark === 'bajo'));
  });

  it('lluvia de una provincia: nombra sus cantones', () => {
    const solo = (d: RainDay): RainDay => ({ ...d, cantons: d.cantons.filter((c) => c.province === 'Manabí') });
    const p = filas(rainPoints([solo(hoy), solo(manana)], 0, 'Manabí'));
    assert.equal(p.get('Lluvia alta'), 'Chone');
    assert.equal(p.get('Menos lluvia'), 'Manta');
  });

  it('alertas y albergues terminan con qué cuidar', () => {
    assert.deepEqual(alertPoints(vias, '').at(-1), ['Si hay peligro', 'Llama al 911 y sigue a las autoridades']);
    assert.deepEqual(shelterPoints(vias, '').at(-1), ['Antes de ir', 'No sabemos si todavía hay espacio']);
  });
});
