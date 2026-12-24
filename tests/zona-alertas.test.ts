import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { alertZone } from '../src/public/alertZone.ts';
import { PROVINCES, readBoundaries, readZone } from '../src/public/boundaries.ts';
import type { Zone } from '../src/public/data.ts';

const GEO = path.resolve(import.meta.dirname, '..', 'public', 'geo', 'parroquias');
const load = (province: string) =>
  readBoundaries(JSON.parse(fs.readFileSync(path.join(GEO, `${PROVINCES[province].code}.geojson`), 'utf8')).features);

/** Lo que se pinta: el nombre de cada área, y «entera» si es la provincia completa. */
const painted = (zone: Zone) => {
  const { areas, whole } = readZone(zone, zone.provinces.map((p) => ({ province: p, parishes: load(p).parishes })));
  return [...areas.map((a) => a.name), ...(whole ? ['entera'] : [])];
};

/** Las alertas que hoy salen de necesidades del registro base, y lo que se pinta al elegir cada una. */
const ESPERADO: Record<string, string[] | null> = {
  'n-03': ['Parroquia Canoa'],
  'n-08': ['Cantón Babahoyo'],
  'n-09': ['Cantón Quevedo'],
  // «Esmeraldas / Sto. Domingo», pero su provincia es solo Esmeraldas: pintar el cantón Esmeraldas mostraría la mitad.
  'n-10': null,
  'n-11': ['Santa Elena', 'entera'],
};

describe('zona de las alertas del registro', () => {
  it('cada alerta del registro pinta lo que nombra su ciudad', () => {
    for (const [id, expected] of Object.entries(ESPERADO)) {
      const record = EL_NINO_2026_RECORDS.find((r) => r.id === id);
      assert.ok(record, `${id} sigue en el registro`);
      assert.equal(record.category, 'necesidad', id);
      const zone = alertZone(record.province, record.city);
      if (expected === null) {
        assert.equal(zone, undefined, `${id} va sin zona`);
        continue;
      }
      assert.deepEqual(zone, { provinces: [record.province], text: record.city }, id);
      assert.deepEqual(painted(zone!), expected, id);
    }
  });

  it('varios lugares llevan zona solo si todos son de la provincia del registro', () => {
    assert.deepEqual(alertZone('Los Ríos', 'Babahoyo y Quevedo'), { provinces: ['Los Ríos'], text: 'Babahoyo y Quevedo' });
    assert.deepEqual(painted(alertZone('Los Ríos', 'Babahoyo / Quevedo')!), ['Cantón Babahoyo', 'Cantón Quevedo']);
    assert.equal(alertZone('Manabí', 'Manta, Guayaquil'), undefined);
    assert.equal(alertZone('Esmeraldas', 'Esmeraldas / Sto. Domingo'), undefined);
    assert.equal(alertZone('Los Ríos', 'Babahoyo e Ibarra'), undefined);
  });

  it('sin una provincia del país no hay zona; sin ciudad se pinta la provincia entera', () => {
    assert.equal(alertZone('Por confirmar', 'Manta'), undefined);
    assert.equal(alertZone(undefined, 'Manta'), undefined);
    assert.deepEqual(painted(alertZone('Napo', '')!), ['Napo', 'entera']);
    assert.deepEqual(painted(alertZone('Napo', undefined)!), ['Napo', 'entera']);
  });
});
