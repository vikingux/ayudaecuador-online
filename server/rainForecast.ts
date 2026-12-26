import fs from 'node:fs';
import { rainLevel, type RainLevel } from '../src/data/rainLevels.ts';
import { ECUADOR_PROVINCES } from '../src/types/sitedeck.ts';

/**
 * Lluvia prevista por cantón, de Open-Meteo (modelo del ECMWF, CC BY 4.0), con los niveles de la tabla del INAMHI.
 * Es un pronóstico, no una alerta. Si el dato es viejo o vino incompleto no se entrega nada.
 */
const API = 'https://api.open-meteo.com/v1/forecast';
const REFRESH_MS = 3 * 3_600_000;
/** Una hora más que la renovación: deja margen para reintentar antes de dejar de mostrarlo. */
const MAX_AGE_MS = 4 * 3_600_000;
const RETRY_MS = 15 * 60_000;
const TIMEOUT_MS = 6_000;
const MAX_BYTES = 1024 * 1024;
/** Un día más de los que se muestran, para que a medianoche «mañana» no quede vacío. */
const DAYS = 3;
/** Más que esto en un día no es creíble: la respuesta se descarta. */
const MAX_MM = 1_000;
const DAY_MS = 24 * 3_600_000;

/** Ecuador continental está siempre en UTC-5, sin horario de verano. */
const OFFSET_MS = 5 * 3_600_000;
const ecuadorDate = (time: number) => new Date(time - OFFSET_MS).toISOString().slice(0, 10);
const nextTwoDays = (time: number) => [ecuadorDate(time), ecuadorDate(time + DAY_MS)];
const ecuadorMidnight = (date: string) => Date.parse(`${date}T00:00:00-05:00`);

/** `at` es [latitud, longitud]. */
export interface Canton { province: string; name: string; at: [number, number] }

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** El mapa trae los nombres en mayúsculas: «SAN MIGUEL DE LOS BANCOS» pasa a «San Miguel de los Bancos». */
const cantonName = (raw: string) => raw.trim().replace(/\s+/g, ' ').toLowerCase()
  .replace(/(^|[ (-])(\p{L})/gu, (_all, before: string, letter: string) => before + letter.toUpperCase())
  .replace(/ (?:De|Del|La|Las|Los|El|Y)(?= )/g, (word) => word.toLowerCase())
  .replace(/^Distrito Metropolitano de /, '');

/** Un punto por cantón, el centro de su contorno más grande: ahí se pide el pronóstico. */
export function readCantonPoints(file: string): Canton[] {
  const { features } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return features.flatMap(({ properties, geometry }: any) => {
    const province = ECUADOR_PROVINCES.find((p) => plain(p) === plain(properties.provincia ?? ''));
    if (!province) return [];
    const outer: number[][][] = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((p: number[][][]) => p[0]);
    const ring = outer.reduce((a, b) => (b.length > a.length ? b : a));
    const mean = (axis: 0 | 1) => ring.reduce((sum, p) => sum + p[axis], 0) / ring.length;
    return [{ province, name: cantonName(properties.canton), at: [mean(1), mean(0)] as [number, number] }];
  });
}

export interface CantonRain {
  province: string; canton: string; mm: number; level: RainLevel | null;
  /** Milímetros de madrugada, mañana, tarde y noche (de 6 en 6 horas). `null` si no vino completo. */
  parts: number[] | null;
}
export interface RainForecast {
  source: string; license: string;
  fetched_at: string | null;
  /** Después de esta hora no se muestra: ya es viejo o ya cambió el día. */
  valid_until: string | null;
  /** Hoy y mañana, con la fecha de Ecuador. Vacío si no hay un dato vigente y completo. */
  days: { date: string; cantons: CantonRain[] }[];
}

export function forecastUrl(cantons: Canton[]): string {
  const axis = (i: 0 | 1) => cantons.map((c) => c.at[i].toFixed(3)).join(',');
  return `${API}?latitude=${axis(0)}&longitude=${axis(1)}&daily=precipitation_sum&hourly=precipitation&models=ecmwf_ifs025&timezone=America/Guayaquil&forecast_days=${DAYS}`;
}

/**
 * La lluvia de un día en cuatro partes de seis horas. Cada valor es lo que cayó en la hora anterior: el de las 07:00
 * cuenta de 06:00 a 07:00. Si algo falta, el pronóstico del día sigue sirviendo y solo se omite esto.
 */
function dayParts(place: any, dates: string[], day: number): number[] | null {
  const mm = place?.hourly?.precipitation;
  const complete = place?.hourly_units?.precipitation === 'mm'
    && Array.isArray(mm) && mm.length === DAYS * 24
    && place.hourly.time?.[0] === `${dates[0]}T00:00` && place.hourly.time.at(-1) === `${dates[DAYS - 1]}T23:00`
    && mm.every((v: unknown) => typeof v === 'number' && v >= 0 && v <= MAX_MM);
  if (!complete) return null;
  return [0, 6, 12, 18].map((hour) => {
    const from = day * 24 + hour + 1;
    return Math.round(mm.slice(from, from + 6).reduce((sum: number, v: number) => sum + v, 0) * 10) / 10;
  });
}

/** Junta la respuesta con los cantones por su orden. Falla si falta un cantón, un día o un valor. */
export function parseForecast(body: unknown, cantons: Canton[]): RainForecast['days'] {
  if (!cantons.length || !Array.isArray(body) || body.length !== cantons.length) throw new Error('no vinieron todos los cantones');
  const dates: unknown = body[0]?.daily?.time;
  if (!Array.isArray(dates) || dates.length !== DAYS || !dates.every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) throw new Error('faltan días');
  for (const place of body) {
    const mm = place?.daily?.precipitation_sum;
    const complete = place?.daily_units?.precipitation_sum === 'mm'
      && JSON.stringify(place.daily.time) === JSON.stringify(dates)
      && Array.isArray(mm) && mm.length === DAYS
      && mm.every((v) => typeof v === 'number' && v >= 0 && v <= MAX_MM);
    if (!complete) throw new Error('hay valores vacíos o ilegibles');
  }
  return dates.map((date, day) => ({
    date,
    cantons: cantons.map(({ province, name }, i) => {
      const mm = Math.round(body[i].daily.precipitation_sum[day]);
      return { province, canton: name, mm, level: rainLevel(province, mm), parts: dayParts(body[i], dates, day) };
    }),
  }));
}

interface Options { fetch?: (url: string, init: RequestInit) => Promise<Response>; now?: () => number; cantons: () => Canton[] }

/** Un solo pedido a la vez y uno cada tres horas como mucho, solo si alguien visita la app. */
export function createRainSource({ fetch: get = (...args) => fetch(...args), now = Date.now, cantons }: Options) {
  let days: RainForecast['days'] = [];
  let fetchedAt = 0;
  let nextAt = 0;
  let running: Promise<void> | null = null;

  async function read(url: string): Promise<unknown> {
    const res = await get(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'AyudaEcuadorRSS/1.0 (+https://ayudaecuador.online)' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok || !res.body) throw new Error(`respondió ${res.status}`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) throw new Error('la respuesta es demasiado grande');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }

  async function refresh() {
    try {
      const places = cantons();
      const fresh = parseForecast(await read(forecastUrl(places)), places);
      const [today, tomorrow] = nextTwoDays(now());
      if (!fresh.some((d) => d.date === today) || !fresh.some((d) => d.date === tomorrow)) throw new Error('trae otras fechas');
      days = fresh;
      fetchedAt = now();
      nextAt = fetchedAt + REFRESH_MS;
    } catch (error) {
      nextAt = now() + RETRY_MS;
      console.warn(`[lluvia] No se pudo leer el pronóstico: ${error instanceof Error ? error.message : 'error'}`);
    }
  }

  function current(): RainForecast {
    const time = now();
    const [today, tomorrow] = nextTwoDays(time);
    const shown = time < fetchedAt + MAX_AGE_MS ? days.filter((d) => d.date === today || d.date === tomorrow) : [];
    const ok = shown.length === 2;
    return {
      source: 'Open-Meteo (https://open-meteo.com/), modelo ECMWF IFS. Niveles puestos por AyudaEcuador con la tabla del INAMHI',
      license: 'CC BY 4.0',
      fetched_at: ok ? new Date(fetchedAt).toISOString() : null,
      valid_until: ok ? new Date(Math.min(fetchedAt + MAX_AGE_MS, ecuadorMidnight(tomorrow))).toISOString() : null,
      days: ok ? shown : [],
    };
  }

  return async function load(): Promise<RainForecast> {
    if (now() >= nextAt && !running) running = refresh().finally(() => { running = null; });
    // Con un dato vigente se responde ya; la renovación sigue por detrás
    if (running && !current().days.length) await running;
    return current();
  };
}
