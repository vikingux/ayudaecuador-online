import { HELP_TYPES } from '../types/centerHelp';
import type { Item, Point } from './data';

export type ReviewedData = Record<'centros' | 'albergues' | 'vias' | 'alertas' | 'necesidades', Item[]> & {
  /** Vías reabiertas. No se guardan en el teléfono: una copia vieja diría que hay paso donde ya no. */
  reabiertas?: Item[];
};
export interface ReviewedState {
  data: ReviewedData | null;
  failed: boolean;
  savedAt: string | null;
  generatedAt: string | null;
  fromCache: boolean;
  storageFailed: boolean;
  refreshing: boolean;
}

export const REVIEWED_CACHE_KEY = 'ayudaecuador:public-reviewed:v1';
// Una lista sin actualizar no debe seguir publicando lugares retirados después de tres días.
export const REVIEWED_CACHE_MAX_AGE_MS = 72 * 3_600_000;
const CLOCK_SKEW_MS = 60_000;
const empty = (): ReviewedData => ({ centros: [], albergues: [], vias: [], alertas: [], necesidades: [] });
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const within = (value: unknown, max: number): value is number => typeof value === 'number' && Math.abs(value) <= max;
const recent = (value: unknown): value is string => {
  if (!date(value)) return false;
  const age = Date.now() - Date.parse(value);
  return age >= -CLOCK_SKEW_MS && age < REVIEWED_CACHE_MAX_AGE_MS;
};

type SavedItem = Pick<Item, 'id' | 'title' | 'sub' | 'provinces' | 'at' | 'freshHours' | 'donatable' | 'state' | 'gives'> & { point?: Point };

function safeItem(value: unknown): SavedItem | null {
  if (!object(value) || typeof value.id !== 'string' || !value.id || typeof value.title !== 'string'
    || typeof value.sub !== 'string' || !Array.isArray(value.provinces)
    || !value.provinces.every((p) => typeof p === 'string') || typeof value.at !== 'string'
    || (value.at !== '' && !date(value.at)) || typeof value.freshHours !== 'number'
    || !Number.isFinite(value.freshHours) || value.freshHours <= 0) return null;
  return {
    id: value.id, title: value.title, sub: value.sub, provinces: [...value.provinces],
    at: value.at, freshHours: value.freshHours,
    ...(typeof value.donatable === 'boolean' ? { donatable: value.donatable } : {}),
    ...(object(value.state) && value.state.tone === 'warn' && value.state.label === 'Por confirmar'
      ? { state: { tone: 'warn' as const, label: 'Por confirmar' } } : {}),
  };
}

/** El punto y lo que entrega se guardan solo de un albergue, que es un lugar público. Una necesidad puede ser de una casa. */
function safeShelter(value: unknown): SavedItem | null {
  const item = safeItem(value);
  if (!item) return null;
  const { point, gives } = value as Record<string, unknown>;
  if (object(point) && within(point.lat, 90) && within(point.lng, 180)) item.point = { lat: point.lat, lng: point.lng };
  if (Array.isArray(gives)) item.gives = HELP_TYPES.map((t) => t.id).filter((id) => gives.includes(id));
  return item;
}

function project(items: unknown[], safe = safeItem): SavedItem[] {
  const rows = items.map(safe).filter((i): i is SavedItem => i !== null);
  if (items.length && !rows.length) throw new Error('Lista inválida');
  return rows;
}

export function encodeReviewedSnapshot(data: ReviewedData, savedAt: string, generatedAt = savedAt): string {
  return JSON.stringify({ version: 1, savedAt, generatedAt, albergues: project(data.albergues, safeShelter), necesidades: project(data.necesidades) });
}

export function decodeReviewedSnapshot(raw: string): { data: ReviewedData; savedAt: string; generatedAt: string } {
  const value: unknown = JSON.parse(raw);
  if (!object(value) || value.version !== 1 || !recent(value.savedAt) || (value.generatedAt !== undefined && !date(value.generatedAt))
    || !Array.isArray(value.albergues) || !Array.isArray(value.necesidades)) throw new Error('Copia inválida');
  const restore = (rows: SavedItem[]): Item[] => rows.map(row => ({ point: null, ...row, facts: [], source: null }));
  const data = empty();
  data.albergues = restore(project(value.albergues, safeShelter));
  data.necesidades = restore(project(value.necesidades));
  return { data, savedAt: value.savedAt, generatedAt: value.generatedAt ?? value.savedAt };
}

function saveSnapshot(storage: Pick<Storage, 'setItem' | 'removeItem'>, data: ReviewedData, savedAt: string, generatedAt: string) {
  let serialized: string | undefined;
  try {
    serialized = encodeReviewedSnapshot(data, savedAt, generatedAt);
    storage.setItem(REVIEWED_CACHE_KEY, serialized);
  } catch (error) {
    // Una copia anterior podría volver a mostrar albergues que ya se retiraron.
    storage.removeItem(REVIEWED_CACHE_KEY);
    if (!serialized || !object(error) || error.name !== 'QuotaExceededError') throw error;
    storage.setItem(REVIEWED_CACHE_KEY, serialized);
  }
}

interface Environment {
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  fetch: typeof fetch;
  online: () => boolean;
  events: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null;
}

export function createReviewedSource(read: (body: unknown) => ReviewedData, env: Environment) {
  let state: ReviewedState | undefined;
  let request = 0;
  let abort: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const getSnapshot = (): ReviewedState => {
    if (!state) {
      state = { data: null, failed: false, savedAt: null, generatedAt: null, fromCache: false, storageFailed: false, refreshing: false };
      try {
        const raw = env.storage()?.getItem(REVIEWED_CACHE_KEY);
        if (raw) state = { ...state, ...decodeReviewedSnapshot(raw), fromCache: true };
      } catch { state.storageFailed = true; }
    }
    if (state.data && !recent(state.savedAt)) {
      state = { ...state, data: null, savedAt: null, generatedAt: null, fromCache: false, failed: true };
    }
    return state;
  };
  const update = (next: Partial<ReviewedState>) => {
    state = { ...getSnapshot(), ...next };
    clearTimeout(expiryTimer);
    if (listeners.size && state.data && state.savedAt) {
      expiryTimer = setTimeout(() => update({}), Math.max(0, Date.parse(state.savedAt) + REVIEWED_CACHE_MAX_AGE_MS - Date.now()));
      if (typeof expiryTimer === 'object') expiryTimer.unref?.();
    }
    listeners.forEach((listener) => listener());
  };
  const cancel = () => {
    request++;
    abort?.abort();
    clearTimeout(timer);
  };
  const newerCopy = (since: string | null) => {
    try {
      const value = env.storage()?.getItem(REVIEWED_CACHE_KEY);
      // Una clave borrada (null) invalida la copia en memoria. Un fallo de lectura no.
      if (value == null) return value;
      const copy = decodeReviewedSnapshot(value);
      if (!since || Date.parse(copy.generatedAt) > Date.parse(since)) return copy;
    } catch {
      return;
    }
  };
  const syncTabs = (event?: Event) => {
    const key = (event as StorageEvent | undefined)?.key;
    if (key != null && key !== REVIEWED_CACHE_KEY) return;
    const current = getSnapshot();
    const copy = newerCopy(current.generatedAt);
    if (copy === null && current.data && !current.storageFailed) {
      cancel();
      update({ data: null, savedAt: null, generatedAt: null, fromCache: false, failed: true, refreshing: false });
    }
    if (!copy) return;
    const { albergues, necesidades } = copy.data;
    update({ data: { ...(current.data ?? empty()), albergues, necesidades },
      savedAt: copy.savedAt, generatedAt: copy.generatedAt, fromCache: true, failed: false, storageFailed: false });
  };
  const retry = () => {
    cancel();
    const current = getSnapshot();
    const online = env.online();
    update({ failed: !online && !current.data, fromCache: !!current.data, refreshing: online });
    if (!online) return;
    const generation = request;
    const controller = new AbortController();
    abort = controller;
    const timeout = setTimeout(() => controller.abort(), 15_000);
    timer = timeout;
    Promise.resolve().then(() => env.fetch('/api/public/reviewed', {
      credentials: 'omit', cache: 'no-store', signal: controller.signal,
    }))
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      })
      .then((body) => {
        if (generation !== request) return;
        const data = read(body);
        if (!date(body.generated_at)) throw new Error('Fecha de descarga inválida');
        // El servidor ordena las respuestas entre pestañas. El reloj local determina cuándo vence la copia.
        const generatedAt = body.generated_at;
        const savedAt = recent(generatedAt) ? generatedAt : new Date().toISOString();
        const current = getSnapshot();
        const newer = newerCopy(generatedAt);
        const retained = current.data && current.generatedAt && Date.parse(current.generatedAt) > Date.parse(newer?.generatedAt ?? generatedAt)
          ? { ...current, data: current.data }
          : newer && { ...newer, storageFailed: false };
        if (retained) {
          const { albergues, necesidades } = retained.data;
          update({ data: { ...data, albergues, necesidades }, savedAt: retained.savedAt, generatedAt: retained.generatedAt,
            failed: false, fromCache: true, storageFailed: retained.storageFailed, refreshing: false });
          return;
        }
        let storageFailed = false;
        try {
          const storage = env.storage();
          if (storage) saveSnapshot(storage, data, savedAt, generatedAt);
          else storageFailed = true;
        } catch {
          storageFailed = true;
        }
        update({ data, savedAt, generatedAt, failed: false, fromCache: false, storageFailed, refreshing: false });
      })
      .catch(() => {
        if (generation !== request) return;
        const available = !!getSnapshot().data;
        update({ failed: !available, fromCache: available, refreshing: false });
      })
      .finally(() => clearTimeout(timeout));
  };
  const offline = () => {
    cancel();
    update({ fromCache: !!getSnapshot().data, failed: !getSnapshot().data, refreshing: false });
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    if (listeners.size === 1) {
      syncTabs();
      env.events?.addEventListener('storage', syncTabs);
      env.events?.addEventListener('online', retry);
      env.events?.addEventListener('offline', offline);
      retry();
    }
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        cancel();
        clearTimeout(expiryTimer);
        env.events?.removeEventListener('storage', syncTabs);
        env.events?.removeEventListener('online', retry);
        env.events?.removeEventListener('offline', offline);
      }
    };
  };
  return { getSnapshot, subscribe, retry };
}
