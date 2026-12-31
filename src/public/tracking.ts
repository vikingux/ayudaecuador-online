import type { DeliveryReply } from '../types/quickReports';

export type TrackingState = {
  /** Solo en la consulta en línea. Nunca se guarda en la copia de este equipo. */
  receipt?: 'confirmada' | 'por_revisar';
  status: 'nuevo' | 'en_atencion' | 'resuelto';
  updated_at: string;
  checkedAt: number;
};

type Lookup = { kind: 'live' | 'saved'; state: TrackingState }
  | { kind: 'invalid' | 'missing' | 'limited' | 'changed' | 'unavailable' };
type SavedCopy = { version: 1; at: number; iv: string; encrypted: string };

const STORAGE_KEY = 'ayudaec-seguimiento-v1';
export const TRACKING_TTL = 24 * 60 * 60 * 1000;
const TIMEOUT = 15_000;
const encoder = new TextEncoder();
let storageRevision = 0;
let storageBlocked = false;

export function normalizeTrackingKey(input: string): string {
  return input.replace(/[\s-]/g, '').toLowerCase();
}

export function formatTrackingKey(input: string): string {
  return normalizeTrackingKey(input).match(/.{1,4}/g)?.join('-') ?? '';
}

function pair(id: string, input: string): { id: string; key: string } | null {
  if (typeof id !== 'string' || typeof input !== 'string') return null;
  const code = id.trim().toUpperCase();
  const key = normalizeTrackingKey(input);
  return /^AY-[A-F0-9]{8}$/.test(code) && /^[a-f0-9]{32}$/.test(key) ? { id: code, key } : null;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function bytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(value.match(/../g) ?? [], byte => parseInt(byte, 16));
}

export async function createTracking(): Promise<{ key: string; hash: string } | null> {
  try {
    const key = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    const hash = hex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(key))));
    return { key, hash };
  } catch {
    return null;
  }
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 40) return false;
  const parts = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!parts || !Number.isFinite(Date.parse(value))) return false;
  return new Date(`${parts[1]}T00:00:00Z`).toISOString().slice(0, 10) === parts[1];
}

function status(value: unknown): value is Pick<TrackingState, 'status' | 'updated_at'> {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (item.status === 'nuevo' || item.status === 'en_atencion' || item.status === 'resuelto') && validDate(item.updated_at);
}

function fresh(at: unknown): at is number {
  const now = Date.now();
  return typeof at === 'number' && Number.isSafeInteger(at) && at >= 0 && at <= now && now - at < TRACKING_TTL;
}

export function clearTracking(): boolean {
  storageRevision++;
  try {
    localStorage.removeItem(STORAGE_KEY);
    storageBlocked = false;
    return true;
  } catch {
    storageBlocked = true;
    return false;
  }
}

function savedCopy(): { raw: string; copy: SavedCopy } | null {
  if (storageBlocked) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const copy: unknown = JSON.parse(raw);
    if (copy && typeof copy === 'object') {
      const item = copy as Record<string, unknown>;
      if (item.version === 1 && fresh(item.at) && typeof item.iv === 'string' && /^[a-f0-9]{24}$/.test(item.iv)
        && typeof item.encrypted === 'string' && /^(?:[a-f0-9]{2}){16,1024}$/.test(item.encrypted)) {
        return { raw, copy: item as SavedCopy };
      }
    }
    clearTracking();
  } catch {
    clearTracking();
  }
  return null;
}

export function hasSavedTracking(): boolean {
  return savedCopy() !== null;
}

async function encryptionKey(key: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function authenticatedData(id: string, at: number): Uint8Array<ArrayBuffer> {
  return encoder.encode(`${id}:${at}`);
}

async function readCopy(id: string, key: string): Promise<{ raw: string; state: TrackingState } | null> {
  const saved = savedCopy();
  if (!saved) return null;
  try {
    const { copy } = saved;
    const decrypted = await globalThis.crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes(copy.iv), additionalData: authenticatedData(id, copy.at),
    }, await encryptionKey(key), bytes(copy.encrypted));
    const state: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decrypted));
    if (status(state) && 'checkedAt' in state && state.checkedAt === copy.at && fresh(copy.at)
      && !storageBlocked && localStorage.getItem(STORAGE_KEY) === saved.raw) {
      return { raw: saved.raw, state: { status: state.status, updated_at: state.updated_at, checkedAt: copy.at } };
    }
    return null;
  } catch {
    return null;
  }
}

async function discardCopy(id: string, key: string, live?: TrackingState): Promise<void> {
  const saved = await readCopy(id, key);
  if (!saved || (live && live.status === saved.state.status && live.updated_at === saved.state.updated_at)) return;
  try {
    if (localStorage.getItem(STORAGE_KEY) === saved.raw) clearTracking();
  } catch {
    clearTracking();
  }
}

export async function saveTracking(id: string, key: string, state: TrackingState): Promise<boolean> {
  const credentials = pair(id, key);
  if (!credentials || !status(state) || !fresh(state.checkedAt)) return false;
  const revision = ++storageRevision;
  try {
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const data: TrackingState = { status: state.status, updated_at: state.updated_at, checkedAt: state.checkedAt };
    const encrypted = await globalThis.crypto.subtle.encrypt({
      name: 'AES-GCM', iv, additionalData: authenticatedData(credentials.id, data.checkedAt),
    }, await encryptionKey(credentials.key), encoder.encode(JSON.stringify(data)));
    if (revision !== storageRevision || !fresh(data.checkedAt)) return false;
    const copy: SavedCopy = { version: 1, at: data.checkedAt, iv: hex(iv), encrypted: hex(new Uint8Array(encrypted)) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(copy));
    storageBlocked = false;
    return true;
  } catch {
    return false;
  }
}

export function lookupTracking(id: string, key: string, signal?: AbortSignal): Promise<Lookup> {
  return requestTracking(id, key, signal);
}

export function replyToDelivery(id: string, key: string, reply: DeliveryReply, signal?: AbortSignal): Promise<Lookup> {
  return requestTracking(id, key, signal, reply);
}

async function requestTracking(id: string, key: string, signal?: AbortSignal, reply?: DeliveryReply): Promise<Lookup> {
  const credentials = pair(id, key);
  if (!credentials) return { kind: 'invalid' };
  if (signal?.aborted || globalThis.isSecureContext === false) return { kind: 'unavailable' };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, TIMEOUT);
  const offline = async (): Promise<Lookup> => {
    // Una copia local nunca confirma el envío de una respuesta.
    if (reply || signal?.aborted) return { kind: 'unavailable' };
    const saved = await readCopy(credentials.id, credentials.key);
    return saved && !signal?.aborted ? { kind: 'saved', state: saved.state } : { kind: 'unavailable' };
  };
  try {
    let response: Response;
    try {
      response = await fetch(reply ? '/api/v1/quick-reports/status/receipt' : '/api/v1/quick-reports/status', {
        method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: credentials.id, tracking_key: credentials.key,
          ...(reply && { updated_at: reply.updated_at, answer: reply.answer, missing: reply.missing }),
        }), signal: controller.signal,
      });
    } catch {
      return offline();
    }
    if (signal?.aborted) return { kind: 'unavailable' };
    if (response.status === 429) return { kind: 'limited' };
    if (reply && response.status === 409) {
      await discardCopy(credentials.id, credentials.key);
      return { kind: 'changed' };
    }
    if ([400, 401, 403, 404, 410, 422].includes(response.status)) {
      await discardCopy(credentials.id, credentials.key);
      return { kind: response.status === 404 ? 'missing' : 'unavailable' };
    }
    if (!response.ok) return { kind: 'unavailable' };
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      if (error instanceof TypeError || controller.signal.aborted) return offline();
      return { kind: 'unavailable' };
    }
    if (signal?.aborted || !status(body)) return { kind: 'unavailable' };
    const state: TrackingState = { status: body.status, updated_at: body.updated_at, checkedAt: Date.now() };
    if (body.status === 'resuelto' && 'receipt' in body && (body.receipt === 'confirmada' || body.receipt === 'por_revisar')) {
      state.receipt = body.receipt;
    }
    if (reply && state.receipt !== (reply.answer === 'recibio_todo' ? 'confirmada' : 'por_revisar')) return { kind: 'unavailable' };
    await discardCopy(credentials.id, credentials.key, state);
    return { kind: 'live', state };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
