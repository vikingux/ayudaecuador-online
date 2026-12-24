import { useEffect, useState } from 'react';
import type { QuickReportKind } from '../types/quickReports';
import { SendError, sendReport } from './submit';
import {
  changePending, deletePending, insertPending, pendingMetadata,
  pendingSnapshot, readPendingRecord, REJECTED, TOO_BIG, type PendingReport,
} from './pendingStorage';

export type { PendingReport } from './pendingStorage';

const CHANGED = 'ayudaec-pendientes';
const RETRY_MS = 30_000;
const changed = () => window.dispatchEvent(new Event(CHANGED));
let sending = false;
let storageError = false;
let active: Promise<void> | undefined;

function storageFailed(): void { storageError = true; changed(); }

export async function removePending(key: string): Promise<void> {
  try { await deletePending(key); storageError = false; changed(); }
  catch (error) { storageFailed(); throw error; }
}

export async function savePending(kind: QuickReportKind, key: string, payload: Record<string, unknown>): Promise<void> {
  // Pide al navegador no borrar esta copia si le falta espacio. Puede negarse, y se guarda igual.
  void globalThis.navigator?.storage?.persist?.().catch(() => {});
  await insertPending(kind, key, payload);
  storageError = false;
  changed();
}

export async function readPending(key: string): Promise<Record<string, unknown>> {
  try { return (await readPendingRecord(key)).payload; }
  catch (error) { changed(); throw error; }
}

async function sendOne(key: string): Promise<void> {
  const { item, payload } = await readPendingRecord(key);
  try {
    const result = await sendReport(payload, () => {});
    const photos = Array.isArray(payload.photos) ? payload.photos.length : 0;
    await changePending(item, {
      ...pendingMetadata(item),
      sent: { id: result.id, no_photos: photos > 0 && result.photos_saved === 0 },
    });
  } catch (error) {
    if (!(error instanceof SendError)) throw error;
    if (!error.retry) await changePending(item, { ...item, error: error.tooBig ? TOO_BIG : REJECTED });
  }
}

const waiting = (item: PendingReport) => !item.sent && !item.error;

async function sendAll(): Promise<void> {
  const snapshot = await pendingSnapshot();
  storageError = snapshot.storageError;
  let failure: unknown;
  for (const { key } of snapshot.items.filter(waiting)) {
    // Uno que falla no detiene a los demás. El que no se pudo abrir ya queda marcado en la lista.
    try { await sendOne(key); }
    catch (error) { if (!(error instanceof DOMException && error.name === 'DataError')) failure ??= error; }
  }
  if (failure) throw failure;
}

/** Envía lo que espera. Repetir es seguro: el servidor reconoce la clave y no lo duplica. */
export function sendPending(): Promise<void> {
  if (active) return active;
  sending = true;
  changed();
  active = sendAll().catch((error) => { storageFailed(); throw error; }).finally(() => {
    active = undefined;
    sending = false;
    changed();
  });
  return active;
}

interface PendingState {
  items: PendingReport[];
  sending: boolean;
  storageError: boolean;
  loaded: boolean;
}

export function usePending(): PendingState {
  const [state, setState] = useState<PendingState>({ items: [], sending: false, storageError: false, loaded: false });
  useEffect(() => {
    let alive = true;
    let reading = 0;
    const read = async () => {
      const request = ++reading;
      try {
        const snapshot = await pendingSnapshot();
        if (alive && request === reading) {
          setState({ items: snapshot.items, sending, storageError: storageError || snapshot.storageError, loaded: true });
        }
        return snapshot.items;
      } catch {
        if (alive && request === reading) setState((current) => ({ ...current, sending, storageError: true, loaded: true }));
        return [];
      }
    };
    const retry = () => {
      void read().then((items) => {
        if (alive && !document.hidden && navigator.onLine && items.some(waiting)) {
          void sendPending().catch(() => {});
        }
      });
    };
    window.addEventListener(CHANGED, read);
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    const timer = window.setInterval(retry, RETRY_MS);
    retry();
    return () => {
      alive = false;
      window.removeEventListener(CHANGED, read);
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', retry);
      window.clearInterval(timer);
    };
  }, []);
  return state;
}
