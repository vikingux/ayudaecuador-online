import { createHash } from 'node:crypto';
import { MTDH_2026_PDF_URL } from '../src/data/officialMtdhCenters.ts';
import { loadPersisted, savePersisted } from './persistence.ts';

/**
 * La lista de puntos del Ministerio, revisada sola una vez al día. Solo comprueba que la institución la mantiene igual:
 * no dice que alguien llamó a los lugares. Detalles en docs/CENTROS_POR_CONFIRMAR.md.
 */
export const MTDH_PAGE_URL = 'https://www.desarrollohumano.gob.ec/puntos-de-donacion-fenomeno-de-el-nino/';
/** Huella del PDF del que salieron las 53 direcciones de src/data/officialMtdhCenters.ts. */
export const MTDH_PDF_SHA256 = '6a10cb17606aef6d0cc7835dbbb5a989be14a49e98bd07c74e072388cb14096a';
/** El menú de la página enlaza este otro PDF, que no trae puntos. Cualquier otro puede ser una lista nueva. */
const OTHER_PDFS = ['https://www.desarrollohumano.gob.ec/wp-content/uploads/2024/01/CODIGO-DE-ETICA-GOBIERNO-DANIEL-NOBOA.pdf'];

const REFRESH_MS = 24 * 3_600_000;
const RETRY_MS = 3_600_000;
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 2 * 1024 * 1024;

/** Enlaza la lista que conocemos y ninguna otra. */
export function linksOnlyKnownList(html: string): boolean {
  const pdfs = [...html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)].map(([, href]) => href.trim()).filter((href) => /\.pdf(?:[?#]|$)/i.test(href));
  return pdfs.includes(MTDH_2026_PDF_URL) && pdfs.every((href) => href === MTDH_2026_PDF_URL || OTHER_PDFS.includes(href));
}

interface Saved { sha256: string; checked_at: string }
const STORE = 'official-list';

/** La última revisión buena guardada. La de otra versión de la lista no vale para esta. */
export function savedListCheck(now = Date.now()): string | null {
  const saved = loadPersisted<Partial<Saved>>(STORE);
  return saved?.sha256 === MTDH_PDF_SHA256 && Date.parse(saved.checked_at ?? '') <= now ? saved.checked_at! : null;
}
export const saveListCheck = (checkedAt: string): void => {
  savePersisted(STORE, { sha256: MTDH_PDF_SHA256, checked_at: checkedAt } satisfies Saved);
};

interface Options {
  enabled: boolean;
  /** La página y el PDF siguen iguales. */
  confirm: (checkedAt: string) => void;
  /** Última revisión buena: después de un reinicio no se pregunta antes de tiempo. */
  last?: string | null;
  /** Huella que se espera del PDF. */
  sha256?: string;
  fetch?: typeof fetch;
  now?: () => number;
}

/** Se revisa como mucho cada 24 horas, y solo si alguien pide los centros. Si algo cambió o falla, no se renueva nada. */
export function createOfficialListCheck({ enabled, confirm, last, sha256 = MTDH_PDF_SHA256, fetch: get = (...args) => fetch(...args), now = Date.now }: Options) {
  let nextAt = last ? Date.parse(last) + REFRESH_MS : 0;
  let running: Promise<void> | null = null;

  async function read(url: string): Promise<Buffer> {
    const res = await get(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error('Respuesta demasiado grande');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function refresh() {
    try {
      if (!linksOnlyKnownList((await read(MTDH_PAGE_URL)).toString('utf8'))) throw new Error('la página ya no enlaza la misma lista');
      if (createHash('sha256').update(await read(MTDH_2026_PDF_URL)).digest('hex') !== sha256) throw new Error('el PDF cambió');
      confirm(new Date(now()).toISOString());
      nextAt = now() + REFRESH_MS;
    } catch (error) {
      nextAt = now() + RETRY_MS;
      console.warn(`[centros] No se renovó la lista del Ministerio: ${(error as Error).message}`);
    }
  }

  return function check(): Promise<void> {
    if (!enabled) return Promise.resolve();
    if (now() >= nextAt && !running) running = refresh().finally(() => { running = null; });
    return running ?? Promise.resolve();
  };
}
