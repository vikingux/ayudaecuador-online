import type { RainLevel } from '../data/rainLevels';
import { polygonsOf, PROVINCES, readBoundaries, type Boundaries, type Parish } from './boundaries';
import type { RainDay } from './data';

/** Medidas del dibujo. En un teléfono de 360 px sale casi a su tamaño, así la letra se lee. */
const MAX_WIDTH = 340;
const MAX_HEIGHT = 400;
const FONT = 14;
const LETTER = FONT * 0.56;

export interface RainArea { canton: string; level: RainLevel | null; path: string }
export interface RainMapData {
  width: number;
  height: number;
  areas: RainArea[];
  /** Líneas entre cantones y borde de la provincia. */
  cantonLines: string;
  edge: string;
  /** El de la capital de la provincia y los que casi caben en su cantón, sin taparse entre sí. */
  labels: { text: string; x: number; y: number }[];
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^distrito metropolitano de /, '').replace(/[^a-z0-9]+/g, ' ').trim();

type XY = [x: number, y: number];
const signedArea = (ring: XY[]) => ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length];
  return sum + x * ny - nx * y;
}, 0) / 2;

function centroid(ring: XY[]): XY {
  const area = signedArea(ring);
  const sum = ring.reduce(([cx, cy], [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    const cross = x * ny - nx * y;
    return [cx + (x + nx) * cross, cy + (y + ny) * cross] as XY;
  }, [0, 0] as XY);
  return [sum[0] / (6 * area), sum[1] / (6 * area)];
}

/** Dibuja los cantones de una provincia con su nivel. `null` si algún cantón no tiene dato: no se pinta a medias. */
export function drawRain(province: string, { parishes, lines }: Boundaries, cantons: Omit<RainDay['cantons'][number], 'province'>[]): RainMapData | null {
  const [west, south, east, top] = PROVINCES[province].box;
  // Darwin y Wolf están a 150 km del resto: con ellas, medio dibujo sería mar
  const north = province === 'Galápagos' ? Math.min(top, 0.7) : top;
  const shrink = Math.cos(((south + north) / 2) * (Math.PI / 180));
  const scale = Math.min(MAX_WIDTH / ((east - west) * shrink), MAX_HEIGHT / (north - south));
  const at = (lng: number, lat: number): XY => [(lng - west) * shrink * scale, (north - lat) * scale];
  const pen = (points: XY[]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const draw = (kind: Boundaries['lines']['canton']) => kind.map((line) => pen(line.map(([lat, lng]) => at(lng, lat)))).join('');

  const byName = new Map(cantons.map((c) => [plain(c.canton), c]));
  const groups = new Map<string, Parish[]>();
  for (const p of parishes) groups.set(p.properties.dpa_canton!, [...(groups.get(p.properties.dpa_canton!) ?? []), p]);

  const areas: RainArea[] = [];
  const spots: { text: string; x: number; y: number; size: number; room: number }[] = [];
  const capital = `${PROVINCES[province].code}01`;
  for (const group of groups.values()) {
    const rain = byName.get(plain(group[0].properties.canton!));
    if (!rain) return null;
    const rings = polygonsOf(group).map((polygon) => polygon.map((ring) => ring.map(([lng, lat]) => at(lng, lat))));
    areas.push({ canton: rain.canton, level: rain.level, path: rings.flat().map((ring) => `${pen(ring)}Z`).join('') });
    // El nombre va en el centro del cantón entero, no de una de sus parroquias
    const outline = joinLines(readBoundaries(group).lines.province).map((line) => line.map(([lat, lng]) => at(lng, lat)));
    const largest = outline.reduce((a, b) => (Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a));
    const xs = largest.map(([x]) => x);
    const [x, y] = centroid(largest);
    // El cantón de la capital va primero y siempre lleva nombre
    const first = group[0].properties.dpa_canton === capital;
    spots.push({ text: rain.canton, x, y, size: first ? Infinity : Math.abs(signedArea(largest)), room: first ? Infinity : Math.max(...xs) - Math.min(...xs) });
  }

  const width = (east - west) * shrink * scale;
  const height = (north - south) * scale;
  const labels: RainMapData['labels'] = [];
  for (const { text, x, y, room } of spots.sort((a, b) => b.size - a.size)) {
    const half = (text.length * LETTER) / 2;
    const free = labels.every((l) => Math.abs(l.y - y) > FONT * 1.3 || Math.abs(l.x - x) > half + (l.text.length * LETTER) / 2 + 4);
    if (half * 2 <= room * 1.35 && x - half >= 0 && x + half <= width && y > FONT && y < height - FONT / 2 && free) labels.push({ text, x, y });
  }
  return { width, height, areas, cantonLines: draw(lines.canton), edge: draw(lines.province), labels };
}

/** Une los tramos sueltos del borde en contornos cerrados. */
function joinLines(lines: Boundaries['lines']['province']): Boundaries['lines']['province'] {
  const pending = lines.map((line) => [...line]);
  const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
  const joined: typeof pending = [];
  while (pending.length) {
    const line = pending.pop()!;
    for (;;) {
      const end = line.at(-1)!;
      if (same(line[0], end)) break;
      const i = pending.findIndex((next) => same(next[0], end) || same(next.at(-1)!, end));
      if (i < 0) break;
      const [next] = pending.splice(i, 1);
      line.push(...(same(next[0], end) ? next : next.reverse()).slice(1));
    }
    joined.push(line);
  }
  return joined;
}
