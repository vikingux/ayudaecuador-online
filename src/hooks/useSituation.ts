import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { joinAlerts, joinRoads, reviewedStatus } from '../lib/reviewedSituation';
import { parseAlerts, parseRoads, savedCopyDate, type SituationAlert, type SituationRoad } from '../lib/situation';
import { useReviewed } from '../public/data';

/** Mantiene al día los datos y su antigüedad en pestañas que quedan abiertas. */
const REFRESH_MS = 5 * 60 * 1000;

export type FeedStatus = 'loading' | 'ready' | 'error';

interface Feed<T> {
  status: FeedStatus;
  items: T[];
  /** Fecha de la copia guardada cuando no se pudo consultar el servidor; null si es actual. */
  savedAt: string | null;
}

async function fetchJson(url: string, signal: AbortSignal): Promise<{ payload: unknown; savedAt: string | null }> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { payload: await res.json(), savedAt: savedCopyDate(res.headers.get('date')) };
}

/** Junta una lista con los registros revisados. Si falta una de las dos partes, lo dice: lo que se ve puede no ser todo. */
function withReviewed<T>(feed: Feed<T>, reviewed: FeedStatus, items: T[]): Feed<T> {
  const states = [feed.status, reviewed];
  const status = states.includes('loading') ? 'loading' : states.includes('error') ? 'error' : 'ready';
  return { ...feed, status, items };
}

/** Alertas y vías por provincia. Cada fuente falla por separado y nunca borra lo ya cargado. */
export function useSituation() {
  const [alerts, setAlerts] = useState<Feed<SituationAlert>>({ status: 'loading', items: [], savedAt: null });
  const [roads, setRoads] = useState<Feed<SituationRoad>>({ status: 'loading', items: [], savedAt: null });
  const reviewed = useReviewed();
  const retryReviewed = reviewed.retry;
  const controllerRef = useRef<AbortController | null>(null);

  const reload = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    const load = async <T,>(
      url: string,
      parse: (payload: unknown) => T[],
      setFeed: (update: (prev: Feed<T>) => Feed<T>) => void
    ) => {
      setFeed((prev) =>
        prev.status === 'ready' || prev.items.length > 0 ? prev : { ...prev, status: 'loading' }
      );
      try {
        const { payload, savedAt } = await fetchJson(url, controller.signal);
        const items = parse(payload);
        if (!controller.signal.aborted) setFeed(() => ({ status: 'ready', items, savedAt }));
      } catch {
        if (!controller.signal.aborted) setFeed((prev) => ({ ...prev, status: 'error' }));
      }
    };

    void load('/api/v1/emergencies', parseAlerts, setAlerts);
    void load('/api/v1/infrastructure', parseRoads, setRoads);
  }, []);

  const reloadAll = useCallback(() => {
    reload();
    retryReviewed();
  }, [reload, retryReviewed]);

  // Los registros revisados se piden solos al abrir la página y al volver la conexión
  useEffect(() => {
    reload();
    window.addEventListener('online', reload);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reloadAll();
    }, REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', reload);
      controllerRef.current?.abort();
    };
  }, [reload, reloadAll]);

  const extra = reviewed.data;
  const extraStatus = reviewedStatus(reviewed);
  const allAlerts = useMemo(() => withReviewed(alerts, extraStatus, joinAlerts(alerts.items, extra?.alertas ?? [])), [alerts, extra, extraStatus]);
  const allRoads = useMemo(() => withReviewed(roads, extraStatus, joinRoads(roads.items, extra?.vias ?? [])), [roads, extra, extraStatus]);

  return { alerts: allAlerts, roads: allRoads, reload: reloadAll };
}
