import { ECUADOR_PROVINCES } from '../src/types/sitedeck.ts';
import { BANK_ACCOUNT, ID_CARD } from './plainText.ts';

/**
 * Reportes en vivo: vías, alertas, pedidos, albergues y acopios que no pueden esperar un PR ni un despliegue.
 * Se leen de un archivo público del repositorio, en una rama aparte del código. Detalles en docs/REPORTES_EN_VIVO.md.
 */
export const LIVE_REPORTS_URL =
  'https://raw.githubusercontent.com/vikingux/ayudaecuador-online/datos/en-vivo/reportes.json';
/** GitHub guarda el archivo hasta 5 minutos: leer más seguido que esto casi no adelanta nada. */
const REFRESH_MS = 3 * 60_000;
const TIMEOUT_MS = 6_000;
const MAX_BYTES = 256 * 1024;
const MAX_REPORTS = 150;
/** Lo más viejo ya no es una novedad: va por PR. */
const MAX_AGE_MS = 48 * 3_600_000;

/** Solo medios e instituciones. Una publicación en redes no entra, porque no se puede saber de quién es. */
const MEDIA = [
  'eluniverso.com', 'teleamazonas.com', 'primicias.ec', 'ecuavisa.com', 'expreso.ec', 'extra.ec', 'elcomercio.com',
  'metroecuador.com.ec', 'lahora.com.ec', 'eldiario.ec', 'elmercurio.com.ec', 'gob.ec',
];

/** De menos a más grave. Si algo baja en su lista, espera a que lo revise una persona. */
const STATES = {
  via: ['habilitada', 'paso_parcial', 'cerrada_total'],
  alerta: ['levantada', 'en_monitoreo', 'vigente', 'escalada'],
  necesidad: ['cubierta', 'parcial', 'abierta'],
  albergue: ['activo', 'casi_lleno', 'saturado', 'cerrado_temporal'],
  acopio: ['activo', 'casi_lleno', 'saturado', 'cerrado_temporal'],
} as const;
export type LiveCategory = keyof typeof STATES;

export interface LiveReport {
  id: string;
  category: LiveCategory;
  title: string;
  summary: string;
  province: string;
  city: string;
  address_or_ref: string | null;
  operational_status: string;
  /** Lo que se pide, lo que recibe el centro o cuánta gente cabe. */
  items_or_capacity: string | null;
  operating_hours: string | null;
  source_name: string;
  source_uri: string;
  published_at: string;
}

export const severityOf = (category: LiveCategory, status: string) => (STATES[category] as readonly string[]).indexOf(status);
const PLACES: readonly LiveCategory[] = ['albergue', 'acopio'];
/** Dice que la vía se abrió, que la alerta terminó o que el pedido se cubrió. Un lugar que empieza a atender no es eso: es un dato nuevo. */
export const isAllClear = (r: Pick<LiveReport, 'category' | 'operational_status'>) =>
  !PLACES.includes(r.category) && severityOf(r.category, r.operational_status) === 0;

const PERSONAL = [/[^\s@]+@[^\s@]+\.[a-z]+/i, /(?:\+?593|\b0)[\s.-]?\d(?:[\s.-]?\d){7,8}\b/, /https?:\/\//i, BANK_ACCOUNT, ID_CARD];
/** Devuelve `null` si falta, sobra largo o trae un enlace o un dato personal. */
function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= max && !PERSONAL.some((p) => text.search(p) >= 0) ? text : null;
}

function isMedia(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 400) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && MEDIA.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

/** Un reporte con algo mal se descarta entero, y los demás siguen. */
export function parseLiveReports(body: unknown, now = Date.now()): { reports: LiveReport[]; rejected: number; paused: boolean } {
  const rows = (body as { reportes?: unknown } | null)?.reportes;
  if (!Array.isArray(rows)) throw new Error('El archivo no trae la lista «reportes»');
  // Ante un valor raro se pausa: es la opción segura
  const paused = ![undefined, false].includes((body as { pausa?: undefined | false }).pausa);
  const reports = new Map<string, LiveReport>();
  let rejected = Math.max(0, rows.length - MAX_REPORTS);
  for (const raw of rows.slice(0, MAX_REPORTS)) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const at = typeof r.published_at === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(r.published_at)
      ? Date.parse(r.published_at) : NaN;
    const category = r.category as LiveCategory;
    const title = clean(r.title, 120);
    const summary = clean(r.summary, 500);
    const city = clean(r.city, 60);
    const source = clean(r.source_name, 60);
    const place = r.address_or_ref == null ? null : clean(r.address_or_ref, 200);
    const have = r.items_or_capacity == null ? null : clean(r.items_or_capacity, 200);
    const hours = r.operating_hours == null ? null : clean(r.operating_hours, 100);
    const ok = typeof r.id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+){1,9}$/.test(r.id) && r.id.length <= 60 && !reports.has(r.id)
      && Object.hasOwn(STATES, category) && typeof r.operational_status === 'string' && severityOf(category, r.operational_status) >= 0
      && title && summary && city && source && (r.address_or_ref == null || place)
      && (r.items_or_capacity == null || have) && (r.operating_hours == null || hours)
      // Sin dirección no hay a dónde ir
      && (place || !PLACES.includes(category))
      && (ECUADOR_PROVINCES as readonly string[]).includes(r.province as string)
      && isMedia(r.source_uri) && at <= now + 10 * 60_000 && now - at <= MAX_AGE_MS;
    if (!ok) { rejected++; continue; }
    reports.set(r.id as string, {
      id: r.id as string, category, title, summary, city, address_or_ref: place, province: r.province as string,
      operational_status: r.operational_status as string, items_or_capacity: have, operating_hours: hours, source_name: source, source_uri: r.source_uri as string,
      published_at: new Date(at).toISOString(),
    });
  }
  return { reports: [...reports.values()], rejected, paused };
}

interface Options { url: string; save: (reports: LiveReport[], paused: boolean) => void; fetch?: typeof fetch; now?: () => number }

/** Lee el archivo como mucho cada 3 minutos, y solo si alguien abre la app. Si falla, queda lo que ya estaba guardado. */
export function createLiveReports({ url, save, fetch: get = (...args) => fetch(...args), now = Date.now }: Options) {
  let nextAt = 0;
  let running: Promise<void> | null = null;

  async function refresh() {
    try {
      const res = await get(url, { headers: { Accept: 'application/json, text/plain' }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > MAX_BYTES) throw new Error('Respuesta demasiado grande');
        chunks.push(chunk);
      }
      const { reports, rejected, paused } = parseLiveReports(JSON.parse(Buffer.concat(chunks).toString('utf8')), now());
      if (rejected) console.warn(`[en-vivo] ${rejected} reportes descartados por formato, fecha o fuente`);
      save(reports, paused);
    } catch (error) {
      console.warn(`[en-vivo] No se pudo leer el archivo: ${(error as Error).message}`);
    } finally {
      nextAt = now() + REFRESH_MS;
    }
  }

  return function check(): Promise<void> {
    if (!url) return Promise.resolve();
    if (now() >= nextAt && !running) running = refresh().finally(() => { running = null; });
    return running ?? Promise.resolve();
  };
}
