/**
 * Dibujo liviano de los cantones para los mapas de lluvia y de alertas de todo el país.
 * Corre con: node --import tsx scripts/cantones-dibujo.ts
 * Sale de public/geo/cantones.geojson (docs/LIMITES_TERRITORIALES.md). Cada vértice se lleva a una cuadrícula común,
 * así dos cantones vecinos siguen compartiendo el borde.
 */
import fs from 'node:fs';
import { ECUADOR_MAP_VIEWBOX, GALAPAGOS_INSET } from '../src/data/ecuadorProvinces.ts';
import { properName } from '../src/public/boundaries.ts';
import { readCantonPoints } from '../server/rainForecast.ts';

const SOURCE = 'public/geo/cantones.geojson';
const { features } = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
const names = readCantonPoints(SOURCE);
if (names.length !== features.length) throw new Error('Hay cantones sin provincia');

/** Parroquias rurales de cada cantón: una alerta puede nombrar solo la parroquia. */
const rural = new Map<string, string[]>();
for (const file of fs.readdirSync('public/geo/parroquias').filter((f) => f.endsWith('.geojson')).sort()) {
  for (const { properties: p } of JSON.parse(fs.readFileSync(`public/geo/parroquias/${file}`, 'utf8')).features) {
    if (p.dpa_canton && p.tipo === 'rural') rural.set(p.dpa_canton, [...(rural.get(p.dpa_canton) ?? []), properName(p.parroquia)]);
  }
}

type XY = [number, number];
/** La misma proyección de src/data/ecuadorProvinces.ts, sin descartar los vértices de la costa. */
function project([lng, lat]: XY): XY {
  const inset = lng < -88;
  const scale = inset ? 31 : 99.555;
  return [Math.round(12 + (lng + (inset ? 91.67 : 81.01301)) * scale), Math.round(12 + ((inset ? 0.65 : 1.434312) - lat) * scale)];
}
const area = (ring: XY[]) => Math.abs(ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length];
  return sum + x * ny - nx * y;
}, 0) / 2);

/** Quita los vértices repetidos y los que quedan en línea recta. */
function tidy(ring: XY[]): XY[] {
  const once = ring.filter(([x, y], i) => i === 0 || x !== ring[i - 1][0] || y !== ring[i - 1][1]);
  if (once.length > 1 && once[0][0] === once.at(-1)![0] && once[0][1] === once.at(-1)![1]) once.pop();
  return once.filter(([x, y], i) => {
    const [ax, ay] = once.at(i - 1)!;
    const [bx, by] = once[(i + 1) % once.length];
    return (x - ax) * (by - ay) !== (y - ay) * (bx - ax);
  });
}

const cantons = features.map(({ properties, geometry }: any, i: number) => {
  const polygons: [number, number][][][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const rings = polygons.flat()
    .map((ring) => tidy(ring.map(project)))
    // Darwin y Wolf quedan fuera del recuadro de Galápagos
    .filter((ring) => ring.every(([, y]) => y >= GALAPAGOS_INSET.y))
    .filter((ring) => ring.length > 2)
    .sort((a, b) => area(b) - area(a))
    .filter((ring, n) => n === 0 || area(ring) >= 2);
  if (!rings.length) throw new Error(`${names[i].name} se queda sin dibujo`);
  const path = rings.map((ring) => ring.map(([x, y], n) => {
    if (!n) return `M${x} ${y}`;
    const [px, py] = ring[n - 1];
    return `l${x - px} ${y - py}`;
  }).join('') + 'z').join('');
  return { province: names[i].province, canton: names[i].name, dpa: properties.dpa_canton, rural: (rural.get(properties.dpa_canton) ?? []).join(), path };
});

fs.writeFileSync('public/geo/cantones-dibujo.json', `${JSON.stringify({
  source: 'Ministerio de Gobierno del Ecuador, «Organización Territorial Parroquial», corte del 3 de febrero de 2026',
  license: 'CC BY',
  processed_by: 'Polimétrica',
  viewBox: ECUADOR_MAP_VIEWBOX,
  cantons,
}).replaceAll('{"province"', '\n{"province"')}\n`);
