import type { Item } from '../public/data';
import type { ReviewedState } from '../public/reviewedCache';
import type { SituationAlert, SituationRoad } from './situation';

/** El mismo registro llega como `inf_seed_X`, `emg_seed_X` o `in_seed_X`. */
const seedOf = (id: string) => /seed_.+$/.exec(id)?.[0] ?? id;
const fact = (item: Item, label: string) => item.facts.find(([name]) => name === label)?.[1] ?? null;
const newest = (a: { updatedAt: string }, b: { updatedAt: string }) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);

/** Un registro revisado no trae nivel oficial: no se le pone uno. */
const toAlert = (item: Item): SituationAlert => ({
  id: item.id,
  title: item.title,
  summary: item.text ?? '',
  level: null,
  verified: !item.unconfirmed,
  provinces: item.provinces,
  issuer: '',
  sourceLabel: null,
  sourceUrl: item.source,
  updatedAt: item.at,
});

const toRoad = (item: Item): SituationRoad => ({
  id: item.id,
  title: item.title,
  detail: item.text ?? '',
  alternateRoute: fact(item, 'Ruta alterna'),
  status: item.unconfirmed ? 'reportado' : 'en_evaluacion',
  stateLabel: item.state?.label,
  urgency: item.state?.tone === 'danger' ? 'critica' : 'media',
  province: item.provinces[0] ?? '',
  latitude: item.point?.lat ?? null,
  longitude: item.point?.lng ?? null,
  approximateLocation: false,
  sourceUrl: item.source,
  updatedAt: item.at,
});

function join<T extends { id: string }>(main: T[], extra: T[]): T[] {
  const known = new Set(main.map((item) => seedOf(item.id)));
  return [...main, ...extra.filter((item) => !known.has(seedOf(item.id)))];
}

/** Lo más nuevo primero, como en el mapa. */
export const joinAlerts = (main: SituationAlert[], reviewed: Item[]): SituationAlert[] =>
  join(main, reviewed.map(toAlert)).sort(newest);

const isClosed = (road: SituationRoad) =>
  road.stateLabel ? road.stateLabel === 'Cerrada' : /\b(cerrad[oa]|cierre)\b/i.test(`${road.title} ${road.detail}`);

/** Las cerradas primero y, entre ellas, lo más nuevo. */
export const joinRoads = (main: SituationRoad[], reviewed: Item[]): SituationRoad[] =>
  join(main, reviewed.map(toRoad)).sort((a, b) => Number(isClosed(b)) - Number(isClosed(a)) || newest(a, b));

/**
 * La copia guardada en el teléfono no trae vías ni alertas. Sin una lectura del servidor, una lista vacía
 * no significa que no haya cierres.
 */
export function reviewedStatus({ data, failed, fromCache, refreshing }: ReviewedState): 'loading' | 'ready' | 'error' {
  if (data && data.vias.length + data.alertas.length > 0) return 'ready';
  if (refreshing) return 'loading';
  if (failed || fromCache) return 'error';
  return data ? 'ready' : 'loading';
}
