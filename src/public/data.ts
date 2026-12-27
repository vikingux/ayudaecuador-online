import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { publishCenter } from '../lib/centerConfirmation';
import { OFFICIAL_ASAMBLEA_CENTERS } from '../data/officialAsambleaCenters';
import { OFFICIAL_MTDH_CENTERS } from '../data/officialMtdhCenters';
import { alertZone } from './alertZone';
import { openNeeds } from '../components/centerWords';
import type { RainLevel } from '../data/rainLevels';
import type { HelpType } from '../types/centerHelp';
import { NEED_CATEGORY_LABEL, type OfficialBulletinItem, type PreviewCenter } from '../types/sitedeck';
import { createReviewedSource, type ReviewedData } from './reviewedCache';

export interface Coords { lat: number; lng: number; accuracy: number }

/* ---------- Carga ---------- */

const cache = new Map<string, { raw: string; value: unknown }>();
/** Muchos teléfonos comparten una misma IP y el servidor limita por IP: pedir más seguido los dejaría fuera. */
const REFRESH_MS = 120_000;

export interface Loaded<T> { data: T | null; failed: boolean; retry: () => void }

/** Con `live` se vuelve a pedir cada dos minutos mientras la página está a la vista, y al volver a ella. */
export function useApi<T>(url: string, read: (body: any) => T, live = false): Loaded<T> {
  const [data, setData] = useState<T | null>(() => (cache.get(url)?.value as T) ?? null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const abort = new AbortController();
    const timer = window.setTimeout(() => abort.abort(), 15_000);
    setFailed(false);
    fetch(url, { signal: abort.signal })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.text();
      })
      .then((raw) => {
        // Si no cambió nada se conserva el mismo dato: así el mapa no se mueve solo
        const known = cache.get(url);
        const value = known?.raw === raw ? known.value as T : read(JSON.parse(raw));
        cache.set(url, { raw, value });
        if (alive) setData(value);
      })
      .catch(() => alive && setFailed(true))
      .finally(() => window.clearTimeout(timer));
    return () => {
      alive = false;
      window.clearTimeout(timer);
      abort.abort();
    };
    // `read` es siempre una función de este módulo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, attempt]);

  // Al volver la conexión se intenta de nuevo sin que la persona haga nada.
  useEffect(() => {
    if (!failed) return;
    const again = () => setAttempt((n) => n + 1);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [failed]);

  useEffect(() => {
    if (!live) return;
    const again = () => { if (document.visibilityState === 'visible') setAttempt((n) => n + 1); };
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
    };
  }, [live]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, failed: failed && data === null, retry };
}

const httpsOnly = (url: unknown): string | null =>
  typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;

/* ---------- Un solo modelo para todo lo que se lista ---------- */

export type LayerId = 'centros' | 'albergues' | 'vias' | 'alertas' | 'necesidades';
export interface Point { lat: number; lng: number }

/** Zona que nombra una alerta: sus provincias y el texto libre con los cantones. */
export interface Zone { provinces: string[]; text: string }

/** Parte de una alerta con contorno propio, tal como la publicó la fuente. */
export interface Area { name: string; severity: 'Minor' | 'Moderate' | 'Severe' | 'Extreme'; polygons: [lat: number, lng: number][][] }

export interface Item {
  id: string;
  title: string;
  /** Segunda línea de la fila cerrada. */
  sub: string;
  provinces: string[];
  /** Solo existe si la fuente trae coordenadas. Nunca se adivina a partir de una dirección. */
  point: Point | null;
  /** Ciudad de un albergue: el mapa lo cuenta en su cantón. */
  city?: string;
  /** Solo en alertas que nombran al menos una provincia. */
  zone?: Zone;
  /** Alerta que el equipo marcó como crítica o urgente. */
  severe?: boolean;
  /** Contornos que trae la propia alerta. Van de la menos a la más grave. */
  area?: Area[];
  /** Folio de una vía con tramo dibujado (src/data/roadStretches.ts). */
  stretch?: string;
  /** Número de la troncal que nombra la fuente (E20). El mapa dibuja su trazado en la provincia (src/public/routes.ts). */
  route?: string;
  state?: { tone: 'danger' | 'warn'; label: string };
  text?: string;
  facts: [label: string, value: string][];
  at: string;
  /** Horas tras las que el dato ya pudo cambiar (la misma regla que usa el servidor). */
  freshHours: number;
  source: string | null;
  action?: { label: string; href: string };
  /** Lo general que recibe un centro oficial, mientras el propio centro no diga otra cosa. */
  accepts?: string[];
  /** Solo en centros de acopio: qué se comprobó, o vacío si no se sabe. Al vencer, el centro pasa a «Por confirmar». */
  checked?: string;
  /** Nadie lo ha confirmado todavía. */
  unconfirmed?: boolean;
  /** El centro tiene pedidos abiertos: 0 es lo más urgente. */
  asks?: number;
  /** Un pedido de cosas que se pueden llevar a un centro. */
  donatable?: boolean;
  /** Lo que se puede ir a recibir ahí (src/public/help.ts). */
  gives?: HelpType[];
  /** La fila cerrada muestra su fecha, porque su detalle puede no existir (un albergue de la copia guardada). */
  dated?: boolean;
}

const FRESH = { via: 6, necesidad: 12, lugar: 48 };
const UNCONFIRMED = { tone: 'warn', label: 'Por confirmar' } as const;
export const byPlace = (a: Item, b: Item) => (a.provinces[0] ?? '').localeCompare(b.provinces[0] ?? '', 'es') || a.title.localeCompare(b.title, 'es');

/* ---------- Utilidades ---------- */

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const formatKm = (km: number) => (km < 1 ? 'Menos de 1 km' : `${Math.round(km)} km`);

const TZ = 'America/Guayaquil';
const dayFmt = new Intl.DateTimeFormat('es-EC', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' });
const hourFmt = new Intl.DateTimeFormat('es-EC', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = dayFmt.format(d);
  return `${day === dayFmt.format(new Date()) ? 'Hoy' : day}, ${hourFmt.format(d)}`;
}

const shortDayFmt = new Intl.DateTimeFormat('es-EC', { timeZone: TZ, day: 'numeric', month: 'long' });
/** «25 de diciembre». */
export const formatDay = (iso: string) => shortDayFmt.format(new Date(iso));

export function formatAge(iso: string): string {
  const hours = Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000);
  if (hours < 1) return 'hace menos de 1 hora';
  if (hours < 48) return `hace ${hours} ${hours === 1 ? 'hora' : 'horas'}`;
  return `hace ${Math.floor(hours / 24)} días`;
}
export const isOld = (i: Item) => !Number.isFinite(Date.parse(i.at)) || Date.now() - Date.parse(i.at) > i.freshHours * 3_600_000;

/** Se calcula al dibujar: una copia guardada puede vencer mientras no hay internet. */
export const stateOf = (i: Item): Item['state'] =>
  i.state ?? (i.checked !== undefined && isOld(i) ? { tone: 'warn', label: 'Por confirmar' } : undefined);

/** Los que no tienen punto exacto quedan al final, en su orden. */
export const byDistance = (items: Item[], from: Point): Item[] =>
  [...items].sort((a, b) => (a.point ? distanceKm(from, a.point) : Infinity) - (b.point ? distanceKm(from, b.point) : Infinity) || 0);

/** `to`: coordenadas verificadas o, si no las hay, la dirección escrita. */
export const directionsUrl = (to: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`;
export const searchUrl = (text: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}`;

/** Rechaza con un mensaje que ya se puede mostrar. */
export function askPosition(fallback: string): Promise<Coords> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error(`Este teléfono no permite leer tu ubicación. ${fallback}`));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
      (err) => reject(new Error(
        err.code === err.PERMISSION_DENIED
          ? `No tenemos permiso para ver tu ubicación. ${fallback}`
          : `No pudimos encontrar tu ubicación. ${fallback}`
      )),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 }
    );
  });
}

/** Mismos límites que valida el servidor. */
export const inEcuador = (p: Coords) => p.lat > -5.2 && p.lat < 1.8 && p.lng > -92.3 && p.lng < -75;

/* ---------- Centros oficiales ---------- */

const URGENCY = ['critica', 'alta', 'media', 'baja'];

type Located = Pick<PreviewCenter, 'address_line' | 'canton' | 'province' | 'latitude' | 'longitude' | 'location_precision'>;

/** Dónde queda un centro: la dirección como se lee, el punto y el enlace para llegar. */
export function locate(c: Located) {
  const point = { lat: c.latitude, lng: c.longitude };
  const address = c.address_line.replace(/\s*\(ref\.[^)]*\)/i, '');
  // Google suele llevar a otra calle si se le da la dirección escrita: solo se usa cuando no hay punto verificado.
  const verified = c.location_precision === 'verificada';
  const written = [...new Set([address.split(/, parroquia /i)[0], c.canton, c.province, 'Ecuador'])].join(', ');
  return {
    point,
    address,
    action: { label: 'Cómo llegar', href: directionsUrl(verified ? `${point.lat},${point.lng}` : written) },
    facts: (verified ? [] : [['Ubicación', 'el punto del mapa es aproximado. Guíate por la dirección.']]) as Item['facts'],
  };
}

function toCenter(c: PreviewCenter): Item {
  const org = c.slug.startsWith('mtdh-')
    ? 'Ministerio de Trabajo y Desarrollo Humano'
    : c.slug.startsWith('asamblea-') ? 'Asamblea Nacional' : c.name;
  const { point, address, action, facts: whereabouts } = locate(c);
  const official = org !== c.name;
  const general = official && !c.accepts_confirmed;
  const needs = openNeeds(c);
  const wanted = needs.map((n) => {
    const more = [/por confirmar/i.test(n.quantity_needed) ? '' : n.quantity_needed.toLowerCase(), n.urgency === 'critica' ? 'muy urgente' : ''].filter(Boolean).join(', ');
    return more ? `${n.item_name} (${more})` : n.item_name;
  });
  return {
    id: c.slug,
    title: c.canton === c.province ? c.canton : `${c.canton}, ${c.province}`,
    sub: address,
    provinces: [c.province],
    point,
    state: c.operational_status === 'saturado' ? { tone: 'warn', label: 'Lleno por ahora' } : undefined,
    text: org,
    facts: [
      ...(wanted.length ? [['Necesita ahora', wanted.join(', ')] as [string, string]] : []),
      ...(general ? [] : [['Recibe', c.accepted_types.map((t) => NEED_CATEGORY_LABEL[t]).join(', ')] as [string, string]]),
      ['Horario', /consultar/i.test(c.operating_hours)
      ? 'no publicado, averigua antes de ir'
      : c.operating_hours.replace(/lunes a domingo/i, 'todos los días,').replace(/(\d{1,2})h(\d{2})/g, '$1:$2')],
      ...whereabouts],
    at: c.last_confirmed_at ?? '',
    freshHours: c.ttl_hours ?? FRESH.lugar,
    checked: publishCenter(c).confirmation_note ?? '',
    source: httpsOnly(c.official_source_url),
    action,
    accepts: general ? c.accepted_types : undefined,
    // A un centro lleno no se manda más gente
    asks: needs.length && c.operational_status !== 'saturado' ? URGENCY.indexOf(needs[0].urgency) : undefined,
  };
}

export const readCenters = (body: any): Item[] =>
  (body.centers as PreviewCenter[]).filter((c) => c.operational_status !== 'cerrado_temporal').map(toCenter).sort(byPlace);

const BUNDLED = readCenters({ centers: [...OFFICIAL_MTDH_CENTERS, ...OFFICIAL_ASAMBLEA_CENTERS] });

const ACCEPT_LABEL: Record<string, string> = {
  agua: 'Agua embotellada',
  alimentos: 'Alimentos que no se dañen',
  saneamiento: 'Artículos de aseo y pañales',
  ropa: 'Ropa y calzado',
  albergue: 'Cobijas y colchonetas',
  medicina: 'Medicinas y primeros auxilios',
};

/** Lo que publicaron las instituciones para todos sus centros. El que recibe otra cosa lo dice en su fila. */
export const GENERAL_GOODS = Object.keys(ACCEPT_LABEL).filter((id) => BUNDLED.every((c) => c.accepts!.includes(id))).map((id) => ACCEPT_LABEL[id]);

const byAsks = (a: Item, b: Item) => (a.asks ?? 9) - (b.asks ?? 9);
/** Primero los que están pidiendo algo; el resto conserva su orden. */
export const askingFirst = (centers: Item[]): Item[] => [...centers].sort(byAsks);

const readAsking = (body: any): Item[] => askingFirst(readCenters(body).filter((c) => c.asks !== undefined));
/** Solo los centros que piden algo ahora: pesa poco y sirve para la portada. */
export const useAsking = (): Item[] => useApi('/api/public/centers?needs=abiertas', readAsking, true).data ?? [];

/* ---------- Vías ---------- */

const CLOSED = { tone: 'danger', label: 'Cerrada' } as const;
const TROUBLE = { tone: 'warn', label: 'Con problemas' } as const;

/**
 * Cualquiera puede escribir en esta ruta, así que solo se muestran los registros con fuente
 * enlazada (el formulario abierto no puede ponerla) y que sigan sin resolverse.
 */
const readRoads = (body: any): Item[] =>
  (body.reports as any[])
    .filter((r) => httpsOnly(r.source_uri) && (r.status === 'reportado' || r.status === 'en_evaluacion'))
    .map((r) => {
      const text = String(r.description).replace(/\s*Coordenadas referenciales.*$/i, '');
      const detour = /\s*Ruta alterna:\s*([^.]+)\.?/i.exec(text);
      const closed = /\b(cerrad[oa]|cierre)\b/i.test(`${r.title} ${text}`);
      const item: Item = {
        id: r.id,
        title: String(r.title).replace(/^(vía cerrada|cierre temporal|desbordamiento de quebrada):\s*/i, '').replace(/ – /g, '\u00a0– '),
        sub: `${r.province}. ${formatWhen(r.updated_at ?? r.created_at)}`,
        provinces: [r.province],
        point: { lat: r.latitude, lng: r.longitude },
        state: closed ? CLOSED : TROUBLE,
        text: detour ? text.replace(detour[0], '') : text,
        facts: [
          ...(r.route_ref ? [['Carretera', r.route_ref] as [string, string]] : []),
          ...(detour ? [['Ruta alterna', detour[1]] as [string, string]] : []),
          ...(r.location_note ? [['Ubicación', r.location_note] as [string, string]] : []),
        ],
        stretch: r.location_note ? r.folio : undefined,
        route: r.route_ref,
        at: r.updated_at ?? r.created_at,
        freshHours: FRESH.via,
        source: r.source_uri,
      };
      return { item, rank: (closed ? 0 : 10) + URGENCY.indexOf(r.urgency) };
    })
    .sort((a, b) => a.rank - b.rank || b.item.at.localeCompare(a.item.at))
    .map((r) => r.item);

/* ---------- Alertas ---------- */

const readAlerts = (body: any): Item[] =>
  (body.emergencies as any[])
    .filter((e) => e.status === 'activa_verificada' || e.status === 'en_monitoreo')
    .sort((a, b) => Number(b.alert_level === 'roja') - Number(a.alert_level === 'roja') || b.created_at.localeCompare(a.created_at))
    .map((e) => ({
      id: e.id,
      title: e.title,
      sub: `${e.issuing_org}. ${formatWhen(e.updated_at ?? e.created_at)}`,
      provinces: e.provinces ?? [],
      point: null,
      zone: e.provinces?.length ? { provinces: e.provinces, text: e.cantons ?? '' } : undefined,
      text: e.summary,
      facts: e.provinces?.length ? [['Provincias', e.provinces.join(', ')]] : [],
      at: e.updated_at ?? e.created_at,
      freshHours: FRESH.via,
      source: httpsOnly(e.sources?.[0]?.url),
    }));

export const SEVERITY: Record<Area['severity'], string> = { Minor: 'Leve', Moderate: 'Moderada', Severe: 'Severa', Extreme: 'Extrema' };

/** Alertas que el INAMHI publica con su zona y su vencimiento. Una vencida no se muestra, aunque venga de una copia guardada. */
const readInamhi = (body: any): Item[] =>
  (body.notices as any[])
    .filter((n) => Date.parse(n.expires_at) > Date.now())
    .map((n) => {
      const area = n.zones as Area[];
      const levels = (Object.keys(SEVERITY) as Area['severity'][]).reverse();
      return {
        id: n.id,
        title: n.title,
        sub: `INAMHI. Vigente hasta: ${formatWhen(n.expires_at)}`,
        provinces: n.provinces,
        point: null,
        area,
        state: { tone: n.severity === 'Extreme' ? 'danger' as const : 'warn' as const, label: `Severidad ${SEVERITY[n.severity as Area['severity']].toLowerCase()}` },
        text: n.description,
        facts: [
          ...levels.flatMap((level): [string, string][] => {
            const names = [...new Set(area.filter((a) => a.severity === level).map((a) => a.name))];
            return names.length ? [[`Severidad ${SEVERITY[level].toLowerCase()}`, names.join('; ')]] : [];
          }),
          ...(n.instruction ? [['Indicaciones del INAMHI', n.instruction] as [string, string]] : []),
        ],
        at: n.sent_at,
        // Vale hasta que vence: antes de eso no es un dato viejo
        freshHours: (Date.parse(n.expires_at) - Date.parse(n.sent_at)) / 3_600_000,
        source: httpsOnly(n.url),
      };
    });

/** Lo mismo para «Tu provincia», donde además importa saber si de verdad se pudo revisar el canal. */
const readInamhiCheck = (body: any) => ({ checkedAt: Date.parse(body.checked_at ?? ''), notices: readInamhi(body) });
/** Sin una lectura en este tiempo no se puede decir que no hay alertas. */
const INAMHI_CHECK_MS = 60 * 60_000;

export interface RainDay { date: string; cantons: { province: string; canton: string; mm: number; level: RainLevel | null; parts?: number[] | null }[] }
interface Rain { fetchedAt: string; validUntil: number; days: RainDay[] }
const readRain = (body: any): Rain => ({
  fetchedAt: body.fetched_at ?? '',
  validUntil: Date.parse(body.valid_until ?? ''),
  days: body.days,
});

/**
 * Lluvia prevista de una provincia, o de todo el país con '', y las alertas vigentes del INAMHI que la alcanzan.
 * `undefined` mientras carga, también las alertas: el pronóstico nunca sale antes que ellas. `null` si no hay uno vigente.
 */
export function useRain(province: string) {
  const forecast = useApi('/api/public/rain-forecast', readRain, true);
  const rain = forecast.data;
  const inamhi = useApi('/api/public/inamhi#lluvia', readInamhiCheck, true);
  const [, tick] = useState(0);
  const validUntil = rain?.validUntil ?? NaN;
  // Al vencer se quita solo, también sin conexión
  useEffect(() => {
    if (!(validUntil > Date.now())) return;
    const timer = window.setTimeout(() => tick((n) => n + 1), validUntil - Date.now() + 1_000);
    return () => window.clearTimeout(timer);
  }, [validUntil]);

  if ((!rain && !forecast.failed) || (!inamhi.data && !inamhi.failed)) return undefined;
  if (!rain || !(validUntil > Date.now())) return null;
  const days: RainDay[] = rain.days.map((d) => ({ date: d.date, cantons: d.cantons.filter((c) => !province || c.province === province) }));
  if (!days.length || days.some((d) => !d.cantons.length)) return null;
  return {
    days,
    fetchedAt: rain.fetchedAt,
    alerts: (inamhi.data?.notices ?? []).filter((n) => (!province || n.provinces.includes(province))
      && Date.parse(n.at) + n.freshHours * 3_600_000 > Date.now()),
    alertsChecked: Date.now() - (inamhi.data?.checkedAt ?? NaN) < INAMHI_CHECK_MS,
  };
}

/** Avisos que escribe el equipo. Los urgentes van primero. */
const readBulletins = (body: any): Item[] =>
  (body.bulletins as OfficialBulletinItem[])
    .map((b) => ({
      id: b.id,
      zone: b.media_tier === 'nacional' ? undefined : { provinces: [b.scope_label.split(', ').at(-1)!], text: b.scope_label.split(', ').slice(0, -1).join(', ') },
      title: b.title,
      sub: `${b.organization}. ${b.scope_label}. ${formatWhen(b.published_at)}`,
      provinces: b.media_tier === 'nacional' ? [] : [b.scope_label.split(', ').at(-1)!],
      point: null,
      state: b.severity === 'urgente' ? { tone: 'danger' as const, label: 'Urgente' } : undefined,
      ...(b.severity === 'urgente' ? { severe: true } : {}),
      text: b.body,
      facts: [],
      at: b.published_at,
      freshHours: 24,
      source: null,
    }))
    .sort((a, b) => Number(!!b.state) - Number(!!a.state));

/* ---------- Registros revisados por el equipo ---------- */

const GOODS = /^(agua|alimento|comida|v[ií]veres|cobija|s[áa]bana|colch|bota|ropa|zapato|calzado|higiene|aseo|pa[ñn]al|medic|carpa|linterna|repelente|mosquitero|leche|kit)/i;

const wordsOf = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((w) => !/^(calle|entre|los|las|del|av|via|acopio)$/.test(w)) ?? [];

/** ¿Esta dirección (o este nombre) ya está en la lista oficial de la misma provincia? */
function alreadyOfficial(text: string, province: string): boolean {
  const words = wordsOf(text);
  if (!words.length) return false;
  return BUNDLED.some((c) => {
    if (c.provinces[0] !== province) return false;
    const known = new Set(wordsOf(c.sub));
    return words.filter((w) => known.has(w)).length / words.length >= 0.7;
  });
}

export function readReviewed(body: any): ReviewedData {
  if (!body || !Array.isArray(body.items)) throw new Error('Respuesta de registros inválida');
  const out: ReturnType<typeof readReviewed> = { centros: [], albergues: [], vias: [], alertas: [], necesidades: [] };
  const reopened: Item[] = [];
  let valid = 0;
  for (const raw of body.items as any[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.curation_state !== 'string' || typeof raw.id !== 'string' || !raw.id || typeof raw.title !== 'string'
      || typeof raw.category !== 'string' || typeof raw.operational_status !== 'string') continue;
    const at = raw.last_confirmed_at ?? raw.created_at ?? '';
    if (at !== '' && (typeof at !== 'string' || !Number.isFinite(Date.parse(at)))) continue;
    valid++;
    if (raw.curation_state !== 'aprobado') continue;
    const i = { ...raw };
    for (const field of ['city', 'province', 'address_or_ref', 'summary', 'items_or_capacity', 'operating_hours', 'alternate_route']) {
      if (typeof i[field] !== 'string') i[field] = '';
    }
    const city = /destino provincial|varios tramos/i.test(i.city ?? '') ? '' : i.city;
    const where = [...new Set([i.address_or_ref, city, i.province].filter(Boolean) as string[])]
      .filter((part, n, all) => !all.some((other, m) => m < n && other.includes(part)))
      .join(', ');
    const base: Item = {
      id: i.id,
      title: i.title,
      sub: where,
      ...(city ? { city } : {}),
      provinces: i.province ? [i.province] : [],
      point: Number.isFinite(i.latitude) && Number.isFinite(i.longitude) && i.latitude !== null ? { lat: i.latitude, lng: i.longitude } : null,
      state: i.verification_tier === 'por_confirmar' ? UNCONFIRMED : undefined,
      ...(i.verification_tier === 'por_confirmar' ? { unconfirmed: true } : {}),
      text: i.summary ?? '',
      facts: typeof i.unreviewed_source === 'string' && i.unreviewed_source
        ? [['Revisión', `lo publicó ${i.unreviewed_source}. El equipo todavía no lo revisa.`]]
        : [],
      at,
      freshHours: Number.isFinite(i.ttl_hours) && i.ttl_hours > 0 ? i.ttl_hours : i.category === 'necesidad' ? FRESH.necesidad : FRESH.lugar,
      source: httpsOnly(i.sources?.[0]?.url),
    };
    const have = String(i.items_or_capacity ?? '');

    if (i.category === 'albergue' && i.operational_status === 'activo') {
      out.albergues.push({
        ...base,
        title: String(i.title).replace(/\s*\([^)]*\)$/, ''),
        ...(Array.isArray(i.help_types) ? { gives: i.help_types } : {}),
        ...(i.city ? { city: i.city } : {}),
        action: { label: 'Buscar en Google Maps', href: searchUrl(`${where}, Ecuador`) },
      });
    } else if (i.category === 'acopio' && i.operational_status === 'activo') {
      // Un registro puede juntar varias sedes; se conservan solo las que no son ya oficiales.
      const places = String(i.address_or_ref ?? '').split(/;\s*/).filter((p) => p && !alreadyOfficial(p, i.province));
      if (!places.length || alreadyOfficial(i.title, i.province)) continue;
      const address = places.join('; ');
      out.centros.push({
        ...base,
        title: i.city === i.province ? i.city : `${i.city}, ${i.province}`,
        sub: address,
        text: i.title,
        facts: [
          ['Horario', i.operating_hours ? String(i.operating_hours).replace(/ · /g, '; ').replace(/^Todos/, 'todos').replace(/(\d)–(\d)/g, '$1 a $2') : 'no publicado, averigua antes de ir'],
          ...(have ? [['Reciben', have.charAt(0).toLowerCase() + have.slice(1)] as [string, string]] : []),
        ],
        action: places.length === 1 && !address.includes(', Quitumbe')
          ? { label: 'Buscar en Google Maps', href: searchUrl(`${address}, ${i.city}, Ecuador`) }
          : undefined,
      });
    } else if (i.category === 'via' && /paso_parcial|cerrada/.test(i.operational_status)) {
      out.vias.push({
        ...base,
        sub: `${i.province}. ${formatWhen(at)}`,
        state: /cerrada/.test(i.operational_status) ? CLOSED : TROUBLE,
        facts: [
          ...base.facts,
          ...(i.route_ref ? [['Carretera', i.route_ref] as [string, string]] : []),
          ...(i.alternate_route ? [['Ruta alterna', i.alternate_route] as [string, string]] : []),
        ],
        route: i.route_ref,
      });
    } else if (i.category === 'via' && i.operational_status === 'habilitada') {
      // El título y el resumen pueden venir de cuando estaba cerrada: aquí solo va el lugar.
      reopened.push({ ...base, title: i.address_or_ref || i.title.replace(/^(vía cerrada|paso habilitado|paso parcial):\s*/i, ''), sub: `${i.province}. ${formatWhen(at)}`, state: undefined, text: '' });
    } else if (i.category === 'necesidad' && i.operational_status === 'abierta') {
      const request = /^se (?:necesitan?|solicitan?|requieren?)\s+(.+)/i.exec(i.title.trim())?.[1];
      const donatable = have.split(',').some((part) => GOODS.test(part.trim()));
      if (donatable) out.necesidades.push({ ...base, title: have, donatable, text: '' });
      else if (request && GOODS.test(request)) out.necesidades.push({ ...base, donatable: true });
      else if (request || /voluntari/i.test(`${i.title} ${have}`)) out.necesidades.push(base);
      // El resto de «necesidades» cuenta una emergencia, no pide algo.
      else out.alertas.push({ ...base, sub: `${where}. ${formatWhen(at)}`, zone: alertZone(i.province, city) });
    } else if (i.category === 'alerta') {
      const national = i.province === 'Nacional';
      out.alertas.push({ ...base, sub: `${national ? city : where}. ${formatWhen(at)}`, provinces: national ? [] : base.provinces, zone: alertZone(i.province, city), ...(i.operational_status === 'escalada' ? { severe: true } : {}) });
    }
  }
  if (body.items.length && !valid) throw new Error('Registro público inválido');
  return reopened.length ? { ...out, reabiertas: reopened } : out;
}

/* ---------- Capas ---------- */

export interface Layer {
  items: Item[] | null; failed: boolean; retry: () => void;
  savedAt?: string | null; fromCache?: boolean; storageFailed?: boolean; refreshing?: boolean;
}

const seed = (id: string) => /seed_.+$/.exec(id)?.[0];
function merge(main: Loaded<Item[]>, extra: Item[] | undefined): Layer {
  const known = new Set(main.data?.map((i) => seed(i.id)).filter(Boolean));
  return {
    items: main.data && [...main.data, ...(extra ?? []).filter((i) => !known.has(seed(i.id)))],
    failed: main.failed,
    retry: main.retry,
  };
}

const reviewedSource = createReviewedSource(readReviewed, {
  storage: () => typeof window === 'undefined' ? null : window.localStorage,
  fetch: (...args) => fetch(...args),
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  events: typeof window === 'undefined' ? null : window,
});

export function useReviewed() {
  const state = useSyncExternalStore(reviewedSource.subscribe, reviewedSource.getSnapshot, reviewedSource.getSnapshot);
  return { ...state, retry: reviewedSource.retry };
}

/** Los centros oficiales vienen dentro de la app: siempre hay lista, incluso sin red. */
export function useCenters(): Item[] {
  const { data } = useApi('/api/public/centers', readCenters, true);
  const extra = useReviewed().data?.centros;
  return useMemo(() => [...(data?.length ? data : BUNDLED), ...(extra ?? [])].sort(byPlace), [data, extra]);
}

/** Todo menos los centros, que pesan mucho más: alcanza para el resumen de la portada. */
export function useSituation(): Record<Exclude<LayerId, 'centros'>, Layer> {
  const roads = useApi('/api/v1/infrastructure', readRoads);
  const alerts = useApi('/api/v1/emergencies', readAlerts);
  const reviewed = useReviewed();
  const bulletins = useApi('/api/public/bulletins', readBulletins).data;
  const inamhi = useApi('/api/public/inamhi', readInamhi, true).data;
  return useMemo(() => {
    const only = (key: 'albergues' | 'necesidades'): Layer => ({
      items: reviewed.data && [...reviewed.data[key]].sort(byPlace), failed: reviewed.failed, retry: reviewed.retry,
      savedAt: reviewed.savedAt, fromCache: reviewed.fromCache, storageFailed: reviewed.storageFailed, refreshing: reviewed.refreshing,
    });
    const ways = merge(roads, reviewed.data?.vias);
    const news = merge(alerts, reviewed.data?.alertas);
    return {
      albergues: only('albergues'),
      // Las cerradas siempre primero, tengan o no un punto en el mapa.
      vias: { ...ways, items: ways.items && [...ways.items].sort((a, b) => Number(b.state === CLOSED) - Number(a.state === CLOSED)) },
      // Lo más nuevo primero: una alerta de hoy no puede quedar debajo de las de hace días.
      alertas: { ...news, items: news.items && [...(bulletins ?? []), ...(inamhi ?? []), ...[...news.items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))] },
      necesidades: only('necesidades'),
    };
    // Cada carga cambia estos valores y solo estos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roads.data, roads.failed, alerts.data, alerts.failed, reviewed.data, reviewed.failed, reviewed.savedAt, reviewed.fromCache, reviewed.storageFailed, reviewed.refreshing, bulletins, inamhi]);
}

/** Vías que ya se pueden pasar, lo más nuevo primero. Si otra lista todavía la da por afectada, no sale aquí. */
export function reopenedRoads(reopened: Item[] | undefined, affected: Item[] | null): Item[] {
  if (!affected) return [];
  const known = new Set(affected.map((i) => seed(i.id)).filter(Boolean));
  return (reopened ?? []).filter((i) => !known.has(seed(i.id))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function useLayers(): Record<LayerId, Layer> {
  const centers = useCenters();
  const situation = useSituation();
  return useMemo(
    () => ({ centros: { items: centers, failed: false, retry: () => {} }, ...situation }),
    [centers, situation]
  );
}
