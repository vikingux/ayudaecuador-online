import type { StoredPending } from '../src/public/pendingStorage';

/** Lo que puede fallar en el almacenamiento de un teléfono. */
export interface Faults {
  /** Sin espacio: no se puede escribir, sí borrar. */
  full?: boolean;
  /** Transacciones que faltan para que la pestaña muera: la última se pierde o se guarda sin avisar, y ya no hay más. */
  diesAfter?: number;
  /** La transacción en la que muere alcanza a guardarse. */
  keepsLast?: boolean;
}

/** IndexedDB en memoria: una transacción a la vez, y cada una se guarda entera o no se guarda. */
export function memoryDatabase(initial: StoredPending[] = []) {
  const faults: Faults = {};
  let data = new Map(initial.map((item) => [item.key, structuredClone(item)]));
  let tail = Promise.resolve();
  const factory = {
    open() {
      const request: any = {};
      queueMicrotask(() => {
        request.result = {
          close() {},
          transaction() {
            const tx: any = { error: null };
            let local: Map<string, StoredPending>;
            let aborted = false;
            let complete = false;
            let pending = 0;
            let release: () => void;
            const turn = tail;
            tail = new Promise<void>((resolve) => { release = resolve; });
            const ready = turn.then(() => { local = structuredClone(data); });
            const finish = () => queueMicrotask(() => {
              if (pending || aborted || complete) return;
              if (faults.diesAfter !== undefined && faults.diesAfter-- <= 0) {
                if (faults.diesAfter === -1 && faults.keepsLast) data = local;
                tx.error = new DOMException('La pestaña se cerró.', 'AbortError');
                tx.abort();
                return;
              }
              complete = true;
              data = local;
              tx.oncomplete?.();
              release();
            });
            tx.abort = () => {
              if (aborted) return;
              aborted = true;
              ready.then(() => { tx.onabort?.(); release(); });
            };
            const operation = (run: () => unknown) => {
              const req: any = {};
              pending++;
              ready.then(() => {
                if (aborted) return;
                try { req.result = structuredClone(run()); req.onsuccess?.(); }
                catch (error) { tx.error = error; tx.abort(); }
                pending--;
                finish();
              });
              return req;
            };
            const write = () => { if (faults.full) throw new DOMException('Sin espacio', 'QuotaExceededError'); };
            tx.objectStore = () => ({
              getAll: () => operation(() => [...local.values()]),
              get: (key: string) => operation(() => local.get(key)),
              put: (item: StoredPending) => operation(() => { write(); local.set(item.key, structuredClone(item)); return item.key; }),
              add: (item: StoredPending) => operation(() => {
                write();
                if (local.has(item.key)) throw new DOMException('duplicado', 'ConstraintError');
                local.set(item.key, structuredClone(item));
                return item.key;
              }),
              delete: (key: string) => operation(() => { local.delete(key); }),
            });
            ready.then(finish);
            return tx;
          },
        };
        request.onsuccess?.();
      });
      return request;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  return { faults, rows: () => structuredClone([...data.values()]) };
}
