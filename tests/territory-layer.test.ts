import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { PROVINCE_SHAPES } from '../src/data/ecuadorProvinces.ts';
import {
  activeProvince,
  boundaryStyle,
  CANTON_STYLE,
  PARISH_STYLE,
  PROVINCE_ZOOM,
  PROVINCES,
  provinceAt,
  provinceCode,
  provinceFile,
  readBoundariesOn,
  saveBoundariesOn,
} from '../src/lib/territoryLayer.ts';

const GEO = path.resolve(import.meta.dirname, '..', 'public', 'geo');
const leer = (archivo: string) => JSON.parse(fs.readFileSync(path.join(GEO, archivo), 'utf8'));
const indice = leer('parroquias/indice.json').provincias as { dpa_provincia: string; archivo: string; caja: number[] }[];
const cantones = leer('cantones.geojson').features as { properties: Record<string, string>; geometry: unknown }[];

describe('límites por provincia en el mapa', () => {
  it('la tabla de provincias es la del índice, con los nombres de la app', () => {
    assert.deepEqual(PROVINCES.map((p) => [p.dpa, p.box]), indice.map((p) => [p.dpa_provincia, p.caja]));
    assert.deepEqual(PROVINCES.map((p) => p.name).sort(), PROVINCE_SHAPES.map((p) => p.name).sort());
  });

  it('cada provincia trae en un archivo sus cantones y sus parroquias, iguales a los de origen', () => {
    for (const p of indice) {
      const archivo = leer(`provincias/${p.dpa_provincia}.geojson`);
      assert.equal(provinceFile(p.dpa_provincia), `/geo/provincias/${p.dpa_provincia}.geojson`);
      const suyos = archivo.features.filter((f: any) => f.properties.nivel === 'canton');
      const parroquias = archivo.features.filter((f: any) => f.properties.nivel === 'parroquia');
      assert.equal(suyos.length + parroquias.length, archivo.features.length, p.dpa_provincia);
      const origen = cantones.filter((c) => c.properties.dpa_provincia === p.dpa_provincia);
      assert.deepEqual(suyos.map(({ properties: { nivel, ...rest }, geometry }: any) => ({ properties: rest, geometry })),
        origen.map(({ properties, geometry }) => ({ properties, geometry })), p.dpa_provincia);
      assert.deepEqual(parroquias.map(({ properties: { nivel, ...rest }, geometry }: any) => ({ properties: rest, geometry })),
        leer(p.archivo).features.map(({ properties, geometry }: any) => ({ properties, geometry })), p.dpa_provincia);
    }
  });

  it('dibuja la provincia elegida o la que se mira de cerca, y ninguna al abrir', () => {
    assert.equal(provinceCode('Manabí'), '13');
    assert.equal(provinceCode('los rios'), '12');
    assert.equal(provinceCode(''), null);
    assert.equal(provinceAt(-0.95, -80.72), '13');
    assert.equal(provinceAt(-0.18, -78.48), '17');
    assert.equal(provinceAt(-2.19, -79.89), '09');
    const manta = { lat: -0.95, lng: -80.72 };
    assert.equal(activeProvince('', 6, manta), null);
    assert.equal(activeProvince('', PROVINCE_ZOOM - 1, manta), null);
    assert.equal(activeProvince('', PROVINCE_ZOOM, manta), '13');
    assert.equal(activeProvince('Loja', 6, manta), '11');
  });

  it('son líneas sin relleno que no reciben clics', () => {
    assert.equal(boundaryStyle('canton'), CANTON_STYLE);
    assert.equal(boundaryStyle('parroquia'), PARISH_STYLE);
    for (const s of [CANTON_STYLE, PARISH_STYLE]) {
      assert.equal(s.fill, false);
      assert.equal(s.interactive, false);
      assert.ok(s.weight <= 1.5);
    }
  });

  it('recuerda si se apagaron, y sin almacenamiento quedan encendidos', () => {
    const datos = new Map<string, string>();
    const storage = { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => void datos.set(k, v) };
    assert.equal(readBoundariesOn(storage), true);
    saveBoundariesOn(storage, false);
    assert.equal(readBoundariesOn(storage), false);
    saveBoundariesOn(storage, true);
    assert.equal(readBoundariesOn(storage), true);
    const roto = { getItem: () => { throw new Error('sin permiso'); }, setItem: () => { throw new Error('sin permiso'); } };
    assert.equal(readBoundariesOn(roto), true);
    assert.doesNotThrow(() => saveBoundariesOn(roto, false));
    assert.equal(readBoundariesOn(null), true);
  });
});
