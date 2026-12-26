import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { alertLevel, alertsByCanton, drawingRings } from '../src/public/alertMap.ts';
import { PROVINCES } from '../src/public/boundaries.ts';
import type { Item } from '../src/public/data.ts';

const dibujo = JSON.parse(fs.readFileSync('public/geo/cantones-dibujo.json', 'utf8'));
const alerta = (id: string, provinces: string[], text: string): Item => ({
  id, title: id, sub: '', provinces, point: null, zone: { provinces, text }, facts: [], at: '', freshHours: 24, source: null,
});
const reparto = (...items: Item[]) => new Map(alertsByCanton(items, dibujo).map((c) => [`${c.province}|${c.canton}`, c]));

describe('mapa de alertas por cantón', () => {
  it('pinta el cantón que nombra la fuente, y por una parroquia, su cantón', () => {
    assert.deepEqual([...reparto(alerta('a', ['Guayas'], 'Daule (Laurel)')).keys()], ['Guayas|Daule']);
    assert.deepEqual([...reparto(alerta('a', ['Manabí'], 'Charapotó (Cañitas)')).keys()], ['Manabí|Sucre']);
    assert.deepEqual([...reparto(alerta('a', ['Esmeraldas'], 'Cube')).keys()], ['Esmeraldas|Quinindé']);
  });

  it('una alerta de toda la provincia pinta todos sus cantones, con el color más claro', () => {
    const cantones = reparto(alerta('amplia', ['Esmeraldas', 'Los Ríos'], 'Perfil costero'), alerta('a', ['Esmeraldas'], 'Atacames'));
    assert.equal(cantones.size, dibujo.cantons.filter((c: any) => ['Esmeraldas', 'Los Ríos'].includes(c.province)).length);
    assert.equal(alertLevel(cantones.get('Los Ríos|Babahoyo')!), 'wide');
    assert.equal(alertLevel(cantones.get('Esmeraldas|Atacames')!), 'some');
    assert.deepEqual(cantones.get('Esmeraldas|Atacames')!.wide.map((i) => i.id), ['amplia']);
  });

  it('el color más fuerte sale desde tres alertas que nombran el cantón', () => {
    const tres = ['a', 'b', 'c'].map((id) => alerta(id, ['Manabí'], 'Manta'));
    assert.equal(alertLevel(reparto(...tres.slice(1)).get('Manabí|Manta')!), 'some');
    assert.equal(alertLevel(reparto(...tres).get('Manabí|Manta')!), 'many');
  });

  it('un aviso con contorno propio cuenta para sus provincias, y uno sin lugar no pinta nada', () => {
    const { zone, ...sinZona } = alerta('a', ['Carchi'], '');
    assert.equal(reparto(sinZona).size, 0);
    assert.equal(alertLevel(reparto({ ...sinZona, area: [] }).get('Carchi|Tulcán')!), 'wide');
  });

  it('el dibujo cae sobre su provincia en el mapa', () => {
    const margen = 0.03;
    for (const c of dibujo.cantons) {
      const [oeste, sur, este, norte] = PROVINCES[c.province].box;
      for (const [lat, lng] of drawingRings(c).flat()) {
        assert.ok(lat > sur - margen && lat < norte + margen && lng > oeste - margen && lng < este + margen, `${c.canton}: ${lat}, ${lng}`);
      }
    }
  });
});
