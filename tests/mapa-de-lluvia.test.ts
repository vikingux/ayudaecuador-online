import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { readCantonPoints } from '../server/rainForecast.ts';
import type { RainLevel } from '../src/data/rainLevels.ts';
import { PROVINCES, readBoundaries } from '../src/public/boundaries.ts';
import { drawRain } from '../src/public/rainMap.ts';

const GEO = path.resolve(import.meta.dirname, '../public/geo');
const cantones = readCantonPoints(path.join(GEO, 'cantones.geojson'));
const limites = (provincia: string) =>
  readBoundaries(JSON.parse(fs.readFileSync(path.join(GEO, 'parroquias', `${PROVINCES[provincia].code}.geojson`), 'utf8')).features);
const dia = (provincia: string, nivel: (canton: string) => RainLevel | null = () => null) =>
  cantones.filter((c) => c.province === provincia).map((c) => ({ canton: c.name, mm: 0, level: nivel(c.name) }));

describe('mapa de lluvia por cantón', () => {
  it('en las 24 provincias, cada cantón del pronóstico tiene su dibujo', () => {
    for (const provincia of Object.keys(PROVINCES)) {
      const mapa = drawRain(provincia, limites(provincia), dia(provincia));
      assert.ok(mapa, provincia);
      assert.deepEqual(mapa.areas.map((a) => a.canton).sort(), dia(provincia).map((c) => c.canton).sort(), provincia);
      assert.ok(mapa.width <= 341 && mapa.height <= 401, provincia);
      assert.ok(mapa.areas.every((a) => a.path && !a.path.includes('NaN')), provincia);
    }
  });

  it('cada cantón lleva su propio nivel', () => {
    const mapa = drawRain('Manabí', limites('Manabí'), dia('Manabí', (c) => (c === 'Chone' ? 'muy_alto' : c === 'Jama' ? 'medio' : null)))!;
    assert.deepEqual(mapa.areas.filter((a) => a.level).map((a) => `${a.canton} ${a.level}`).sort(), ['Chone muy_alto', 'Jama medio']);
  });

  it('si falta el dato de un cantón no hay mapa: no se pinta como si lloviera poco', () => {
    assert.equal(drawRain('Manabí', limites('Manabí'), dia('Manabí').filter((c) => c.canton !== 'Chone')), null);
  });

  it('el cantón de la capital lleva su nombre', () => {
    for (const [provincia, capital] of [['Esmeraldas', 'Esmeraldas'], ['Manabí', 'Portoviejo'], ['Guayas', 'Guayaquil'], ['Pichincha', 'Quito']]) {
      assert.ok(drawRain(provincia, limites(provincia), dia(provincia))!.labels.some((l) => l.text === capital), provincia);
    }
  });

  it('los nombres no se tapan ni se salen', () => {
    for (const provincia of Object.keys(PROVINCES)) {
      const { labels, width } = drawRain(provincia, limites(provincia), dia(provincia))!;
      for (const [i, a] of labels.entries()) {
        const media = (t: string) => t.length * 3.9;
        assert.ok(a.x - media(a.text) >= -1 && a.x + media(a.text) <= width + 1, `${provincia}: ${a.text}`);
        for (const b of labels.slice(i + 1)) {
          assert.ok(Math.abs(a.y - b.y) > 14 || Math.abs(a.x - b.x) > media(a.text) + media(b.text), `${provincia}: ${a.text} y ${b.text}`);
        }
      }
    }
  });
});
