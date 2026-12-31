import { createHash } from 'node:crypto';
import fs from 'node:fs';
import polygonClipping, { type MultiPolygon } from 'polygon-clipping';
import { ECUADOR_PROVINCES } from '../src/types/sitedeck.ts';

/**
 * Alertas del INAMHI, leídas de su canal público en formato CAP 1.2 (dominio público).
 * Cada alerta trae su zona y su hora de vencimiento: aparece y se quita sola, sin que nadie la escriba.
 */
const BASE = 'https://cap-sources.s3.amazonaws.com/ec-inamhi-es/';
export const INAMHI_FEED = `${BASE}rss.xml`;
/** Solo se piden archivos de esa carpeta: un enlace a otro lugar dentro del canal se ignora. */
const CAP_URL = /^https:\/\/cap-sources\.s3\.amazonaws\.com\/ec-inamhi-es\/[0-9-]+\.xml$/;
const REFRESH_MS = 10 * 60_000;
/** Si algo falló se vuelve a intentar antes, sin insistir en cada visita. */
const RETRY_MS = 5 * 60_000;
const TIMEOUT_MS = 6_000;
const MAX_BYTES = 512 * 1024;
const MAX_ALERTS = 40;
const PARALLEL = 5;

/** De menor a mayor. */
export const SEVERITIES = ['Minor', 'Moderate', 'Severe', 'Extreme'] as const;
export type Severity = (typeof SEVERITIES)[number];
type LatLng = [lat: number, lng: number];

export interface CapAlert {
  id: string; url: string; type: 'Alert' | 'Update' | 'Cancel'; references: string[]; sent: string;
  severity: Severity; starts: string; expires: string;
  headline: string; description: string; instruction: string;
  areas: { name: string; polygons: LatLng[][] }[];
}

export interface InamhiNotice {
  id: string; title: string; severity: Severity;
  sent_at: string; starts_at: string; expires_at: string;
  description: string; instruction: string; url: string;
  /** Provincias con al menos un cantón dentro de la zona. */
  provinces: string[];
  zones: { name: string; severity: Severity; polygons: LatLng[][] }[];
}

type XY = [number, number];
type Ring = XY[];
type BBox = [minX: number, minY: number, maxX: number, maxY: number];

export interface CantonPolygon {
  outer: Ring;
  holes: Ring[];
  bbox: BBox;
}

export interface CantonGeometry {
  province: string;
  polygons: CantonPolygon[];
  bbox: BBox;
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decode = (raw: string) => raw
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(lt|gt|quot|apos|amp));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : code === 10 ? '\n' : all;
  });
const blocks = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<(?:cap:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:cap:)?${tag}>`, 'g'))].map((m) => m[1]);
/** El correo del remitente no se publica, aunque venga dentro del texto. */
const text = (xml: string, tag: string, max = 200) =>
  decode(blocks(xml, tag)[0] ?? '').replace(/[^\s@]+@[^\s@]+\.[a-z]+/gi, '').trim().slice(0, max);
const date = (raw: string) => {
  const time = /^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(raw) ? Date.parse(raw) : NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString();
};

/** Un polígono CAP es una lista «lat,lon lat,lon». Con un punto ilegible o fuera del país no se dibuja nada. */
function polygon(raw: string): LatLng[] | null {
  const points = raw.trim().split(/\s+/).map((pair) => pair.split(',').map(Number) as LatLng);
  const valid = points.length >= 4 && points.every((p) =>
    p.length === 2 && p[0] >= -6 && p[0] <= 3 && p[1] >= -93 && p[1] <= -74);
  return valid ? points : null;
}

/** Lee una alerta. `null` si es un ejercicio o una prueba, o si le falta algo sin lo que no se puede mostrar. */
export function parseCap(xml: string, url: string): CapAlert | null {
  if (text(xml, 'status') !== 'Actual' || text(xml, 'scope') !== 'Public') return null;
  const id = text(xml, 'identifier');
  const type = text(xml, 'msgType') as CapAlert['type'];
  const sent = date(text(xml, 'sent'));
  if (!id || !sent || !['Alert', 'Update', 'Cancel'].includes(type)) return null;
  // Cada referencia es «remitente,identificador,fecha»
  const references = decode(blocks(xml, 'references')[0] ?? '').trim().split(/\s+/).map((r) => r.split(',').at(-2) ?? '').filter(Boolean);
  const info = blocks(xml, 'info')[0] ?? '';
  const severity = text(info, 'severity') as Severity;
  const expires = date(text(info, 'expires'));
  const base = {
    id, url, type, references, sent, severity,
    starts: date(text(info, 'onset')) ?? date(text(info, 'effective')) ?? sent,
    expires: expires ?? sent,
    headline: text(info, 'headline') || text(info, 'event'),
    description: text(info, 'description', 3000),
    instruction: text(info, 'instruction', 3000),
    areas: blocks(info, 'area').flatMap((area) => {
      const polygons = blocks(area, 'polygon').map(polygon).filter((p): p is LatLng[] => p !== null);
      return polygons.length ? [{ name: text(area, 'areaDesc'), polygons }] : [];
    }),
  };
  // Una cancelación solo necesita decir qué cancela
  if (type === 'Cancel') return base;
  return expires && SEVERITIES.includes(severity) && base.headline && base.areas.length ? base : null;
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const geometryBox = (ring: Ring): BBox => ring.reduce<BBox>((box, [x, y]) => [
  Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y),
], [Infinity, Infinity, -Infinity, -Infinity]);
const shapeBox = (shape: MultiPolygon) => geometryBox(shape.flatMap(([outer]) => outer));
/** Dos cajas separadas no comparten nada. Si se tocan en el borde, decide el cruce exacto. */
const apart = (a: BBox, b: BBox) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1];

function normalizedRing(raw: unknown): Ring | null {
  if (!Array.isArray(raw)) return null;
  const points = raw.map((point) => Array.isArray(point) && point.length >= 2
    ? [Number(point[0]), Number(point[1])] as XY
    : null);
  if (!points.every((point): point is XY => point !== null && Number.isFinite(point[0]) && Number.isFinite(point[1]))) return null;
  if (points.length < 4) return null;
  if (points[0][0] !== points.at(-1)![0] || points[0][1] !== points.at(-1)![1]) points.push(points[0]);
  const area = points.slice(0, -1).reduce((sum, point, i) =>
    sum + point[0] * points[i + 1][1] - points[i + 1][0] * point[1], 0) / 2;
  if (points.length < 4 || area === 0) return null;
  return points;
}

function cantonPolygon(raw: unknown): CantonPolygon | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const rings = raw.map(normalizedRing);
  if (!rings.every((ring): ring is Ring => ring !== null)) return null;
  return { outer: rings[0], holes: rings.slice(1), bbox: geometryBox(rings[0]) };
}

/** Conserva todos los polígonos y huecos del cantón para cruzarlos con cada zona CAP. */
export function readCantons(file: string): CantonGeometry[] {
  const { features } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return features.flatMap(({ properties, geometry }: any) => {
    const province = ECUADOR_PROVINCES.find((p) => plain(p) === plain(properties.provincia ?? ''));
    if (!province) return [];
    const coordinates = geometry?.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
    const polygons = coordinates.map(cantonPolygon).filter((polygon: CantonPolygon | null): polygon is CantonPolygon => polygon !== null);
    if (polygons.length !== coordinates.length) console.warn(`[inamhi] Se descartó geometría inválida del cantón ${properties?.id ?? province}.`);
    if (!polygons.length) return [];
    return [{ province, polygons, bbox: polygons.reduce((box: BBox, polygon: CantonPolygon) => [
      Math.min(box[0], polygon.bbox[0]), Math.min(box[1], polygon.bbox[1]),
      Math.max(box[2], polygon.bbox[2]), Math.max(box[3], polygon.bbox[3]),
    ], [Infinity, Infinity, -Infinity, -Infinity] as BBox) }];
  });
}

function capGeometry(rings: LatLng[][]) {
  let invalid = 0;
  const polygons = rings.flatMap((ring) => {
    const normalized = normalizedRing(ring.map(([lat, lng]) => [lng, lat]));
    if (!normalized) {
      invalid++;
      return [];
    }
    return [[normalized]] as MultiPolygon;
  });
  return { polygons, invalid };
}
const cantonGeometry = (geometry: CantonGeometry): MultiPolygon => geometry.polygons.map(({ outer, holes }) => [outer, ...holes]);
interface ProvinceArea { shape: MultiPolygon; areaM2: number; bbox: BBox }
const EARTH_RADIUS_M = 6_371_008.8;
const ringAreaM2 = (ring: Ring) => Math.abs(ring.slice(0, -1).reduce((sum, [lng, lat], i) => {
  const next = ring[i + 1];
  return sum + (next[0] * Math.PI / 180 - lng * Math.PI / 180)
    * (2 + Math.sin(lat * Math.PI / 180) + Math.sin(next[1] * Math.PI / 180));
}, 0) * EARTH_RADIUS_M ** 2 / 2);
const multiAreaM2 = (multi: MultiPolygon) => multi.reduce((sum, polygon) =>
  sum + ringAreaM2(polygon[0]) - polygon.slice(1).reduce((holes, hole) => holes + ringAreaM2(hole), 0), 0);
const union = (polygons: MultiPolygon[]) => {
  if (!polygons.length) return [];
  return polygons.slice(1).reduce((merged, next) => polygonClipping.union(merged, next), polygons[0]);
};
const safeUnion = (polygons: MultiPolygon[], label: string) => {
  try { return union(polygons); } catch (error) {
    console.warn(`[inamhi] No se pudo unir la geometría ${label}.`, error);
    return [] as MultiPolygon;
  }
};
export const buildProvinceAreas = (cantons: CantonGeometry[]) => {
  const groups = new Map<string, MultiPolygon[]>();
  for (const canton of cantons) groups.set(canton.province, [...(groups.get(canton.province) ?? []), cantonGeometry(canton)]);
  return new Map([...groups].map(([province, shapes]) => {
    const shape = safeUnion(shapes, province);
    return [province, { shape, areaM2: multiAreaM2(shape), bbox: shapeBox(shape) }];
  }));
};
const relevantAlertKey = (alerts: CapAlert[], now: number) => {
  const replaced = new Set(alerts.filter((a) => a.type !== 'Alert').flatMap((a) => a.references));
  return alerts.filter((a) => a.type !== 'Cancel' && !replaced.has(a.id) && Date.parse(a.expires) > now)
    .map((a) => `${a.url}|${a.id}|${a.type}|${a.sent}|${a.expires}|${a.severity}|${a.headline}|${a.description}|${a.instruction}|${a.references.join(',')}|${a.areas.map((area) => `${area.name}:${area.polygons.length}`).join(';')}`).sort().join('\n');
};
const relevantExpiry = (alerts: CapAlert[], now: number) => {
  const replaced = new Set(alerts.filter((a) => a.type !== 'Alert').flatMap((a) => a.references));
  return alerts.filter((a) => a.type !== 'Cancel' && !replaced.has(a.id) && Date.parse(a.expires) > now)
    .reduce((value, alert) => Math.min(value, Date.parse(alert.expires)), Infinity);
};
const rank = (s: Severity) => SEVERITIES.indexOf(s);
const sentence = (s: string) => (s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);

/**
 * El INAMHI publica un mismo aviso como varias alertas, una por zona y severidad. Se juntan las que comparten
 * texto y vencimiento; si una misma zona viene con dos severidades, queda la mayor.
 */
export function currentNotices(alerts: CapAlert[], cantons: CantonGeometry[], now: number, provinceAreas = buildProvinceAreas(cantons)): InamhiNotice[] {
  const replaced = new Set(alerts.filter((a) => a.type !== 'Alert').flatMap((a) => a.references));
  const groups = new Map<string, CapAlert[]>();
  for (const a of alerts) {
    if (a.type === 'Cancel' || replaced.has(a.id) || Date.parse(a.expires) <= now) continue;
    const key = JSON.stringify([a.headline, a.description, a.instruction, a.expires]);
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  const result = [...groups.entries()].map(([key, group]) => {
    const zones = new Map<string, InamhiNotice['zones'][number]>();
    for (const a of group) {
      for (const { name, polygons } of a.areas) {
        const shape = JSON.stringify(polygons);
        const known = zones.get(shape);
        if (!known || rank(a.severity) > rank(known.severity)) zones.set(shape, { name, severity: a.severity, polygons });
      }
    }
    const zoneShapes = [...zones.values()].map((zone) => {
      const shape = capGeometry(zone.polygons);
      if (shape.invalid) console.warn(`[inamhi] Se descartaron ${shape.invalid} anillos CAP inválidos.`);
      const unionShape = safeUnion([shape.polygons], zone.name);
      return { shape: unionShape, areaM2: multiAreaM2(unionShape), bbox: shapeBox(unionShape) };
    });
    const dates = (pick: (a: CapAlert) => string) => group.map(pick).sort();
    const latest = group.reduce((a, b) => (b.sent > a.sent ? b : a));
    return {
      id: `inamhi-${createHash('sha256').update(key).digest('hex').slice(0, 12)}`,
      title: sentence(latest.headline),
      severity: group.map((a) => a.severity).reduce((a, b) => (rank(b) > rank(a) ? b : a)),
      sent_at: latest.sent,
      starts_at: dates((a) => a.starts)[0],
      expires_at: latest.expires,
      description: latest.description,
      instruction: latest.instruction,
      url: latest.url,
      provinces: ECUADOR_PROVINCES.filter((p) => {
        const province = provinceAreas.get(p);
        if (!province || province.areaM2 <= 0) return false;
        return zoneShapes.some((zone) => {
          // El cruce exacto es lo más lento: primero se descarta por la caja
          if (!zone.areaM2 || apart(province.bbox, zone.bbox)) return false;
          try {
            const area = multiAreaM2(polygonClipping.intersection(province.shape, zone.shape));
            return area / province.areaM2 >= 0.01 || area / zone.areaM2 >= 0.10;
          } catch (error) {
            console.warn(`[inamhi] No se pudo cruzar la provincia ${p}.`, error);
            return false;
          }
        });
      }),
      // La más grave al final: se dibuja encima
      zones: [...zones.values()].sort((a, b) => rank(a.severity) - rank(b.severity)),
    };
  }).sort((a, b) => rank(b.severity) - rank(a.severity) || b.sent_at.localeCompare(a.sent_at));
  return result;
}

interface Options { fetch?: typeof fetch; now?: () => number; cantons?: () => CantonGeometry[] }

/** Lee el canal como mucho cada 10 minutos, y solo si alguien lo pide. Si falla, sigue sirviendo lo último que leyó. */
export function createInamhiSource({ fetch: get = (...args) => fetch(...args), now = Date.now, cantons = () => [] }: Options = {}) {
  const alerts = new Map<string, CapAlert | null>();
  let checkedAt: number | null = null;
  let nextAt = 0;
  let running: Promise<void> | null = null;
  let places: CantonGeometry[] | null = null;
  let provinceAreas: Map<string, ProvinceArea> | null = null;
  let cached: { effectiveKey: string; evaluatedAt: number; expiresAt: number; notices: InamhiNotice[] } | null = null;

  async function read(url: string): Promise<string> {
    const res = await get(url, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml;q=0.9', 'User-Agent': 'AyudaEcuadorRSS/1.0 (+https://ayudaecuador.online)' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error('Respuesta demasiado grande');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async function refresh() {
    try {
      const feed = await read(INAMHI_FEED);
      if (!/<rss\b/.test(feed)) throw new Error('No es un canal RSS');
      const links = blocks(feed, 'item').map((item) => text(item, 'link', 300)).filter((url) => CAP_URL.test(url));
      // Un archivo publicado no cambia: solo se piden los nuevos
      const missing = [...new Set(links)].slice(0, MAX_ALERTS).filter((url) => !alerts.has(url));
      let failed = 0;
      const worker = async () => {
        for (let url = missing.shift(); url; url = missing.shift()) {
          try { alerts.set(url, parseCap(await read(url), url)); } catch { failed++; }
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      // Lo cancelado o reemplazado no vuelve, aunque el aviso que lo cancela ya no esté en el canal
      const replaced = new Set([...alerts.values()].flatMap((a) => (a && a.type !== 'Alert' ? a.references : [])));
      for (const [url, a] of alerts) if (a && replaced.has(a.id)) alerts.set(url, null);
      // Lo vencido se olvida cuando también salió del canal
      for (const [url, a] of alerts) if (!links.includes(url) && (!a || Date.parse(a.expires) <= now())) alerts.delete(url);
      if (failed) throw new Error(`${failed} alertas sin leer`);
      checkedAt = now();
      nextAt = now() + REFRESH_MS;
    } catch (error) {
      nextAt = now() + RETRY_MS;
      console.warn(`[inamhi] No se pudo leer el canal: ${(error as Error).message}`);
    }
  }

  return async function load() {
    if (now() >= nextAt && !running) running = refresh().finally(() => { running = null; });
    // La primera visita espera; las demás reciben lo que ya hay mientras se actualiza
    if (running && !alerts.size) await running;
    if (!places) {
      try {
        places = cantons();
        provinceAreas = buildProvinceAreas(places);
      } catch {
        places = [];
        provinceAreas = new Map();
      }
    }
    const timestamp = now();
    const snapshot = [...alerts.values()].filter((a): a is CapAlert => a !== null);
    const effectiveKey = relevantAlertKey(snapshot, timestamp);
    const expiresAt = relevantExpiry(snapshot, timestamp);
    if (cached && cached.effectiveKey === effectiveKey && timestamp >= cached.evaluatedAt && timestamp < cached.expiresAt) {
      return { source: 'INAMHI', source_url: INAMHI_FEED, checked_at: checkedAt && new Date(checkedAt).toISOString(), notices: cached.notices };
    }
    const notices = currentNotices(snapshot, places, timestamp, provinceAreas ?? new Map());
    cached = { effectiveKey, evaluatedAt: timestamp, expiresAt, notices };
    return {
      source: 'INAMHI',
      source_url: INAMHI_FEED,
      checked_at: checkedAt && new Date(checkedAt).toISOString(),
      notices,
    };
  };
}
