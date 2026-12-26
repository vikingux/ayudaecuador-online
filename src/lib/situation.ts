import type { EmergencyAlertLevel } from '../types/sitedeck';
import type { InfraUrgency } from '../components/InfrastructureReportsPanel';

export interface SituationAlert {
  id: string;
  title: string;
  summary: string;
  /** null si la fuente no le puso un nivel oficial. */
  level: EmergencyAlertLevel | null;
  verified: boolean;
  provinces: string[];
  issuer: string;
  sourceLabel: string | null;
  sourceUrl: string | null;
  updatedAt: string;
}

export type RoadStatus = 'reportado' | 'en_evaluacion';

export interface SituationRoad {
  id: string;
  title: string;
  detail: string;
  /** Solo si el equipo ya tomó el caso y el texto la presenta como tal. */
  alternateRoute: string | null;
  status: RoadStatus;
  /** «Cerrada» o «Con problemas», en los registros que ya revisó el equipo. */
  stateLabel?: string;
  urgency: InfraUrgency;
  province: string;
  /** Sin punto si la fuente no da el lugar exacto. */
  latitude: number | null;
  longitude: number | null;
  approximateLocation: boolean;
  sourceUrl: string | null;
  updatedAt: string;
}

const GUAYAQUIL_TZ = 'America/Guayaquil';

/** Fecha y hora de Ecuador. Lo que no es una fecha se devuelve igual. */
export function formatStamp(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: GUAYAQUIL_TZ });
}

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

const ALERT_LEVEL_RANK: Record<EmergencyAlertLevel, number> = {
  roja: 0,
  naranja: 1,
  amarilla: 2,
  blanca: 3,
  informativa: 4,
};

const ACTIVE_ALERT_STATUSES = new Set(['activa_verificada', 'en_monitoreo']);

const ROAD_CATEGORIES = new Set(['via_colapsada', 'puente_afectado']);
const ACTIVE_ROAD_STATUSES = new Set<string>(['reportado', 'en_evaluacion'] satisfies RoadStatus[]);

const ROAD_URGENCY_RANK: Record<InfraUrgency, number> = {
  critica: 0,
  alta: 1,
  media: 2,
  baja: 3,
};

const APPROX_COORDS_RE =
  /\s*Coordenadas referenciales del sector[;,]\s*confirmar punto exacto en sitio\.?/gi;

/** Debe abrir la frase: «No utilizar la ruta alterna: X» no es una recomendación. */
const ALT_ROUTE_PREFIX_RE = /(^|[.!?;]\s+)Rutas?\s+alternas?:\s*/i;

const KNOWN_ABBREVIATIONS = new Set([
  'aprox',
  'asoc',
  'av',
  'ave',
  'blvd',
  'brr',
  'calz',
  'carr',
  'cdla',
  'cia',
  'circ',
  'cm',
  'cnel',
  'col',
  'coop',
  'crnl',
  'ctra',
  'dep',
  'depto',
  'der',
  'diag',
  'dir',
  'dr',
  'dra',
  'edif',
  'ej',
  'esc',
  'esq',
  'etc',
  'ext',
  'fte',
  'gral',
  'hda',
  'hosp',
  'hr',
  'hrs',
  'ing',
  'inst',
  'int',
  'izq',
  'km',
  'kms',
  'lic',
  'ltda',
  'mm',
  'mt',
  'mts',
  'mun',
  'no',
  'nro',
  'num',
  'parq',
  'parr',
  'pje',
  'plza',
  'prof',
  'prol',
  'prov',
  'psje',
  'pte',
  'pza',
  'ref',
  'sect',
  'sgto',
  'sn',
  'sr',
  'sra',
  'sres',
  'sta',
  'sto',
  'tel',
  'tnte',
  'univ',
  'urb',
]);

const FULL_AND_SHORT_DAYS: Record<string, number> = {
  domingo: 0,
  dom: 0,
  lunes: 1,
  lun: 1,
  martes: 2,
  mar: 2,
  miercoles: 3,
  mie: 3,
  jueves: 4,
  jue: 4,
  viernes: 5,
  vie: 5,
  sabado: 6,
  sab: 6,
};

const SINGLE_LETTER_DAYS: Record<string, number> = {
  d: 0,
  l: 1,
  j: 4,
  v: 5,
  s: 6,
};

const WEEKDAY_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const ABSOLUTE_DATE_FORMATTER = new Intl.DateTimeFormat('es-EC', {
  timeZone: GUAYAQUIL_TZ,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const GUAYAQUIL_CLOCK_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: GUAYAQUIL_TZ,
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readValidTimestamp(value: unknown): string | null {
  const str = readNonEmptyString(value);
  if (!str) return null;
  return Number.isNaN(Date.parse(str)) ? null : str;
}

/** Clave de comparación sin tildes ni mayúsculas: «Manabi» y «MANABÍ» son la misma provincia. */
export function normalizeText(value: string): string {
  return value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function parseHttpsUrl(value: unknown): string | null {
  const str = readNonEmptyString(value);
  if (!str || /[\r\n\t]/.test(str)) return null;
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    return str;
  } catch {
    return null;
  }
}

function isAlertLevel(value: unknown): value is EmergencyAlertLevel {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ALERT_LEVEL_RANK, value);
}

function isInfraUrgency(value: unknown): value is InfraUrgency {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ROAD_URGENCY_RANK, value);
}

function extractAlertSource(sources: unknown): { sourceLabel: string | null; sourceUrl: string | null } {
  if (!Array.isArray(sources)) {
    return { sourceLabel: null, sourceUrl: null };
  }

  let fallbackLabel: string | null = null;
  for (const entry of sources) {
    if (!isRecord(entry)) continue;
    const label = readNonEmptyString(entry.label);
    const url = parseHttpsUrl(entry.url);
    if (url) {
      return { sourceLabel: label, sourceUrl: url };
    }
    if (fallbackLabel === null && label !== null) {
      fallbackLabel = label;
    }
  }

  return { sourceLabel: fallbackLabel, sourceUrl: null };
}

function isAbbreviationBeforeDot(beforeDot: string): boolean {
  const match = beforeDot.match(/([A-Za-zÁÉÍÓÚÑáéíóúñ0-9.]+)$/);
  if (!match) return false;

  const normalized = normalizeText(match[1]);
  if (!normalized) return false;

  // Single letter initial (e.g. "J.", "E.")
  if (/^[a-z]$/.test(normalized)) return true;

  // Multi-dot acronym (e.g. "U.E.", "C.A.C.", "S.A.")
  if (/^(?:[a-z]\.)+[a-z]$/.test(normalized)) return true;

  // Spanish ordinal abbreviations (e.g. "1ra.", "2da.", "4ta.", "2do.")
  if (/^\d+(?:ra|da|ta|ro|do|to|ma|va|na|mo|vo|no)$/.test(normalized)) return true;

  return KNOWN_ABBREVIATIONS.has(normalized);
}

function findAlternateRouteEnd(text: string, contentStart: number): { routeEnd: number; removeEnd: number } {
  for (let i = contentStart; i < text.length; i += 1) {
    const ch = text[i];

    if (ch === '\n' || ch === '\r') {
      let removeEnd = i + 1;
      while (removeEnd < text.length && (text[removeEnd] === '\n' || text[removeEnd] === '\r')) {
        removeEnd += 1;
      }
      return { routeEnd: i, removeEnd };
    }

    if (ch !== '.') continue;

    const rest = text.slice(i + 1);

    // End of string (ignoring trailing whitespace): sentence ends here.
    if (/^\s*$/.test(rest)) {
      return { routeEnd: i, removeEnd: text.length };
    }

    // Period not followed by whitespace (e.g. decimals like "12.5", "N.º", "U.E."): never a sentence end.
    if (!/^\s/.test(rest)) {
      continue;
    }

    const nextVisible = rest.trimStart();
    // Followed by a lowercase letter: continuation, not a new sentence.
    if (/^[a-záéíóúñü]/.test(nextVisible)) {
      continue;
    }

    // Preceded by a known abbreviation, initial, acronym, or ordinal: not a sentence end.
    if (isAbbreviationBeforeDot(text.slice(contentStart, i))) {
      continue;
    }

    return { routeEnd: i, removeEnd: i + 1 };
  }

  return { routeEnd: text.length, removeEnd: text.length };
}

function parseRoadDescription(
  rawDescription: string,
  status: RoadStatus
): {
  detail: string;
  alternateRoute: string | null;
  approximateLocation: boolean;
} {
  APPROX_COORDS_RE.lastIndex = 0;
  const approximateLocation = APPROX_COORDS_RE.test(rawDescription);
  APPROX_COORDS_RE.lastIndex = 0;

  let cleaned = rawDescription.replace(APPROX_COORDS_RE, ' ').replace(/\s{2,}/g, ' ').trim();
  let alternateRoute: string | null = null;

  const altMatch = status === 'en_evaluacion' ? ALT_ROUTE_PREFIX_RE.exec(cleaned) : null;
  if (altMatch && typeof altMatch.index === 'number') {
    const contentStart = altMatch.index + altMatch[0].length;
    const { routeEnd, removeEnd } = findAlternateRouteEnd(cleaned, contentStart);
    const extracted = cleaned.slice(contentStart, routeEnd).trim().replace(/\.$/, '').trim();
    alternateRoute = extracted.length > 0 ? extracted : null;

    const before = cleaned.slice(0, altMatch.index + altMatch[1].length).trimEnd();
    const after = cleaned.slice(removeEnd).trimStart();
    cleaned = [before, after].filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
  }

  return {
    detail: cleaned,
    alternateRoute,
    approximateLocation,
  };
}

export function parseAlerts(payload: unknown): SituationAlert[] {
  if (!isRecord(payload) || !Array.isArray(payload.emergencies)) {
    return [];
  }

  const parsed: SituationAlert[] = [];

  for (const item of payload.emergencies) {
    if (!isRecord(item)) continue;

    const status = readNonEmptyString(item.status);
    if (!status || !ACTIVE_ALERT_STATUSES.has(status)) continue;

    if (!isAlertLevel(item.alert_level)) continue;

    const id = readNonEmptyString(item.id);
    const title = readNonEmptyString(item.title);
    const summary = readNonEmptyString(item.summary);
    const issuer = readNonEmptyString(item.issuing_org);
    const updatedAt = readValidTimestamp(item.updated_at) ?? readValidTimestamp(item.created_at);

    if (!id || !title || !summary || !issuer || !updatedAt) continue;
    if (!Array.isArray(item.provinces)) continue;

    const provinces = item.provinces
      .map((p) => readNonEmptyString(p))
      .filter((p): p is string => p !== null);

    if (provinces.length === 0) continue;

    const { sourceLabel, sourceUrl } = extractAlertSource(item.sources);

    parsed.push({
      id,
      title,
      summary,
      level: item.alert_level,
      verified: status === 'activa_verificada',
      provinces,
      issuer,
      sourceLabel,
      sourceUrl,
      updatedAt,
    });
  }

  const rank = ({ level }: SituationAlert) => (level ? ALERT_LEVEL_RANK[level] : ALERT_LEVEL_RANK.informativa);
  parsed.sort((a, b) => {
    const rankDiff = rank(a) - rank(b);
    if (rankDiff !== 0) return rankDiff;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });

  return parsed;
}

export function parseRoads(payload: unknown): SituationRoad[] {
  if (!isRecord(payload) || !Array.isArray(payload.reports)) {
    return [];
  }

  const parsed: SituationRoad[] = [];

  for (const item of payload.reports) {
    if (!isRecord(item)) continue;

    const category = readNonEmptyString(item.category);
    if (!category || !ROAD_CATEGORIES.has(category)) continue;

    const rawStatus = readNonEmptyString(item.status);
    if (!rawStatus || !ACTIVE_ROAD_STATUSES.has(rawStatus)) continue;
    const status = rawStatus as RoadStatus;

    if (!isInfraUrgency(item.urgency)) continue;

    const id = readNonEmptyString(item.id);
    const title = readNonEmptyString(item.title);
    const description = readNonEmptyString(item.description);
    const province = readNonEmptyString(item.province);
    const updatedAt = readValidTimestamp(item.updated_at) ?? readValidTimestamp(item.created_at);

    if (!id || !title || !description || !province || !updatedAt) continue;

    if (
      typeof item.latitude !== 'number' ||
      !Number.isFinite(item.latitude) ||
      item.latitude < -90 ||
      item.latitude > 90 ||
      typeof item.longitude !== 'number' ||
      !Number.isFinite(item.longitude) ||
      item.longitude < -180 ||
      item.longitude > 180
    ) {
      continue;
    }

    const { detail, alternateRoute, approximateLocation } = parseRoadDescription(description, status);
    // `evidence_url` la envía cualquier persona sin revisión: no se presenta como fuente.
    const sourceUrl = parseHttpsUrl(item.source_uri);

    parsed.push({
      id,
      title,
      detail,
      alternateRoute,
      status,
      urgency: item.urgency,
      province,
      latitude: item.latitude,
      longitude: item.longitude,
      approximateLocation,
      sourceUrl,
      updatedAt,
    });
  }

  parsed.sort((a, b) => {
    const rankDiff = ROAD_URGENCY_RANK[a.urgency] - ROAD_URGENCY_RANK[b.urgency];
    if (rankDiff !== 0) return rankDiff;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });

  return parsed;
}

export function filterByProvince<T extends { province: string } | { provinces: string[] }>(
  items: T[],
  province: string
): T[] {
  if (!Array.isArray(items)) return [];
  const target = typeof province === 'string' ? normalizeText(province) : '';
  if (!target) return [...items];

  return items.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if ('provinces' in item && Array.isArray(item.provinces)) {
      return item.provinces.some((p) => typeof p === 'string' && normalizeText(p) === target);
    }
    if ('province' in item && typeof item.province === 'string') {
      return normalizeText(item.province) === target;
    }
    return false;
  });
}

export function latestUpdate(items: Array<{ updatedAt: string }>): string | null {
  if (!Array.isArray(items) || items.length === 0) return null;

  let bestIso: string | null = null;
  let bestMs = -Infinity;

  for (const item of items) {
    if (!item || typeof item.updatedAt !== 'string') continue;
    const ms = Date.parse(item.updatedAt);
    if (Number.isNaN(ms)) continue;
    if (bestIso === null || ms > bestMs) {
      bestMs = ms;
      bestIso = item.updatedAt;
    }
  }

  return bestIso;
}

export function formatAbsoluteGuayaquil(date: Date): string {
  const parts = ABSOLUTE_DATE_FORMATTER.formatToParts(date);
  const byType: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      byType[part.type] = part.value;
    }
  }
  const day = byType.day ?? '';
  const month = (byType.month ?? '').replace(/\.$/, '').toLowerCase();
  const hour = byType.hour ?? '00';
  const minute = byType.minute ?? '00';
  return `${day} ${month}, ${hour}:${minute}`;
}

export function formatUpdatedAt(iso: string, now?: Date): string {
  if (typeof iso !== 'string') return 'sin fecha';
  const trimmed = iso.trim();
  if (!trimmed) return 'sin fecha';

  const ts = Date.parse(trimmed);
  if (Number.isNaN(ts)) return 'sin fecha';

  const nowMs = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getTime() : Date.now();
  const diffMs = nowMs - ts;

  if (diffMs < 0 || diffMs >= TWELVE_HOURS_MS) {
    return formatAbsoluteGuayaquil(new Date(ts));
  }

  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) {
    return 'hace menos de 1 min';
  }
  if (diffMinutes < 60) {
    return `hace ${diffMinutes} min`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  return `hace ${diffHours} h`;
}

/** Mismo plazo que usa la bandeja de reportes para vías y alertas. */
export const STALE_AFTER_HOURS = 6;

/**
 * Texto de aviso si nadie confirmó el dato en las últimas horas; null si sigue vigente.
 * Que esté sin confirmar no quiere decir que haya terminado: el registro se sigue mostrando.
 */
export function staleNotice(iso: string, now: Date = new Date()): string | null {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Sin confirmar: no tiene fecha';
  if (now.getTime() - ts <= STALE_AFTER_HOURS * 60 * 60 * 1000) return null;

  const [day, clock] = formatAbsoluteGuayaquil(new Date(ts)).split(', ');
  const [today] = formatAbsoluteGuayaquil(now).split(', ');
  if (day !== today) return `Sin confirmar desde el ${day}, ${clock}`;
  return `Sin confirmar desde ${clock.startsWith('01:') ? 'la' : 'las'} ${clock}`;
}

/** Vía o puente con un problema que nadie ha dado por resuelto. */
export const isActiveRoad = (report: { category: string; status: string }) =>
  ROAD_CATEGORIES.has(report.category) && ACTIVE_ROAD_STATUSES.has(report.status);

/** Aviso para un reporte de infraestructura: solo vías y puentes que siguen activos. */
export function roadStaleNotice(
  report: { category: string; status: string; created_at: string; updated_at?: string },
  now: Date = new Date()
): string | null {
  if (!isActiveRoad(report)) return null;
  return staleNotice(report.updated_at ?? report.created_at, now);
}

const SAVED_AFTER_MS = 10 * 60 * 1000;

/**
 * Sin señal, el service worker responde con una copia guardada que conserva su cabecera `Date`.
 * Devuelve esa fecha si la copia ya es vieja, para no presentarla como actual.
 */
export function savedCopyDate(dateHeader: string | null, now: Date = new Date()): string | null {
  const ts = dateHeader ? Date.parse(dateHeader) : Number.NaN;
  if (Number.isNaN(ts) || now.getTime() - ts <= SAVED_AFTER_MS) return null;
  return new Date(ts).toISOString();
}

/** Sin punto de partida: Google Maps usa dónde está la persona. */
export function directionsUrl(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return 'https://www.google.com/maps/dir/?api=1';
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

interface ParsedScheduleSegment {
  days: Set<number>;
  startMinutes: number;
  endMinutes: number;
}

function parseDayRange(startDay: number, endDay: number): Set<number> {
  const days = new Set<number>();
  let d = startDay;
  for (let i = 0; i < 7; i += 1) {
    days.add(d);
    if (d === endDay) break;
    d = (d + 1) % 7;
  }
  return days;
}

function parseDaysSpec(rawSpec: string): Set<number> | null {
  const spec = rawSpec.trim().replace(/[,:]+$/, '').trim();
  if (!spec) return null;

  if (spec === 'todos los dias' || spec === 'diario' || spec === 'diariamente') {
    return new Set([0, 1, 2, 3, 4, 5, 6]);
  }

  // Range: "lunes a domingo", "lun–vie", "l-d", "l a v"
  const rangeMatch = spec.match(/^([a-z]+)(?:\s+(?:a|al)\s+|\s*[-–—]\s*)([a-z]+)$/);
  if (rangeMatch) {
    const [, left, right] = rangeMatch;
    const leftFull = FULL_AND_SHORT_DAYS[left];
    const rightFull = FULL_AND_SHORT_DAYS[right];
    if (leftFull !== undefined && rightFull !== undefined) {
      return parseDayRange(leftFull, rightFull);
    }
    const leftSingle = SINGLE_LETTER_DAYS[left];
    const rightSingle = SINGLE_LETTER_DAYS[right];
    if (leftSingle !== undefined && rightSingle !== undefined) {
      return parseDayRange(leftSingle, rightSingle);
    }
    return null;
  }

  // Pair: "sabado y domingo"
  const pairMatch = spec.match(/^([a-z]+)\s+y\s+([a-z]+)$/);
  if (pairMatch) {
    const [, left, right] = pairMatch;
    const leftDay = FULL_AND_SHORT_DAYS[left];
    const rightDay = FULL_AND_SHORT_DAYS[right];
    if (leftDay !== undefined && rightDay !== undefined) {
      return new Set([leftDay, rightDay]);
    }
    return null;
  }

  // Single day: "sabado", "sab"
  const singleDay = FULL_AND_SHORT_DAYS[spec];
  if (singleDay !== undefined) {
    return new Set([singleDay]);
  }

  return null;
}

function parseScheduleSegment(rawSegment: string): ParsedScheduleSegment | null {
  const normalized = normalizeText(rawSegment).replace(/\s+/g, ' ');
  if (!normalized) return null;

  const match = normalized.match(
    /^(.+?)(?:,\s*de\s+|:\s*de\s+|\s+de\s+|,\s*|:\s*|\s+)(\d{1,2})\s*(?:h|:)\s*(\d{2})(?:\s+(?:a|hasta)\s+|\s*[-–—]\s*)(\d{1,2})\s*(?:h|:)\s*(\d{2})\s*(?:h|hrs|horas)?$/
  );
  if (!match) return null;

  const [, daysPart, shStr, smStr, ehStr, emStr] = match;
  const days = parseDaysSpec(daysPart);
  if (!days) return null;

  const sh = Number(shStr);
  const sm = Number(smStr);
  const eh = Number(ehStr);
  const em = Number(emStr);

  if (
    !Number.isInteger(sh) ||
    !Number.isInteger(sm) ||
    !Number.isInteger(eh) ||
    !Number.isInteger(em) ||
    sh < 0 ||
    sh > 23 ||
    sm < 0 ||
    sm > 59 ||
    em < 0 ||
    em > 59 ||
    eh < 0 ||
    eh > 24 ||
    (eh === 24 && em !== 0)
  ) {
    return null;
  }

  const startMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;
  if (endMinutes <= startMinutes) {
    return null;
  }

  return { days, startMinutes, endMinutes };
}

function getGuayaquilDayAndMinutes(date: Date): { day: number; minutes: number } | null {
  const parts = GUAYAQUIL_CLOCK_FORMATTER.formatToParts(date);
  let weekday = '';
  let hour = '';
  let minute = '';

  for (const part of parts) {
    if (part.type === 'weekday') weekday = part.value;
    else if (part.type === 'hour') hour = part.value;
    else if (part.type === 'minute') minute = part.value;
  }

  const day = WEEKDAY_TO_INDEX[weekday];
  const h = Number(hour);
  const m = Number(minute);
  if (day === undefined || !Number.isFinite(h) || !Number.isFinite(m)) {
    return null;
  }

  return { day, minutes: h * 60 + m };
}

export function isOpenNow(operatingHours: string, now?: Date): boolean | null {
  if (typeof operatingHours !== 'string') return null;
  const trimmed = operatingHours.trim();
  if (!trimmed) return null;

  const currentDate = now ?? new Date();
  if (!(currentDate instanceof Date) || Number.isNaN(currentDate.getTime())) {
    return null;
  }

  const rawSegments = trimmed
    .split(/\s*[·;|]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawSegments.length === 0) return null;

  const segments: ParsedScheduleSegment[] = [];
  for (const rawSeg of rawSegments) {
    const parsed = parseScheduleSegment(rawSeg);
    if (!parsed) return null;
    segments.push(parsed);
  }

  const clock = getGuayaquilDayAndMinutes(currentDate);
  if (!clock) return null;

  return segments.some(
    (seg) => seg.days.has(clock.day) && clock.minutes >= seg.startMinutes && clock.minutes < seg.endMinutes
  );
}
