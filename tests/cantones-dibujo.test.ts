import assert from 'node:assert/strict';
import fs from 'node:fs';
import { it } from 'node:test';
import { readCantonPoints } from '../server/rainForecast.ts';

it('el dibujo de la lluvia trae todos los cantones del pronóstico, con su fuente', () => {
  const dibujo = JSON.parse(fs.readFileSync('public/geo/cantones-dibujo.json', 'utf8'));
  const nombres = (list: { province: string; canton: string }[]) => list.map((c) => `${c.province}|${c.canton}`);
  assert.deepEqual(nombres(dibujo.cantons), nombres(readCantonPoints('public/geo/cantones.geojson').map((c) => ({ province: c.province, canton: c.name }))));
  assert.equal(new Set(nombres(dibujo.cantons)).size, 222);
  for (const c of dibujo.cantons) assert.match(c.path, /^M-?\d+ -?\d+(l-?\d+ -?\d+){2,}/, c.canton);
  assert.match(dibujo.source, /Ministerio de Gobierno/);
  assert.equal(dibujo.license, 'CC BY');
});
