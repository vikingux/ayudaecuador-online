import { useMemo } from 'react';
import { place } from '../components/centerWords';
import { useOnlineStatus } from '../components/PWAInstallButton';
import { HELP_HOURS, type HelpPlace, type HelpType } from '../types/centerHelp';
import { byDistance, byPlace, formatAge, isOld, locate, useApi, useReviewed, type Item, type Layer, type Point } from './data';

/** Lugares que el propio centro o el equipo publicó como «aquí se entrega». */
export const readPlaces = (body: any): Item[] =>
  (body.places as HelpPlace[]).map((p) => {
    const { point, address, action, facts } = locate(p);
    return {
      id: p.slug,
      title: p.name.replace(/^Punto oficial MTDH en /, 'Punto del Ministerio en '),
      sub: `${address}. ${place(p.canton, p.province)}`,
      provinces: [p.province],
      point,
      facts: [['Horario', p.hours], ...(p.notes ? [['Ten en cuenta', p.notes] as [string, string]] : []), ...facts],
      at: p.confirmed_at,
      freshHours: HELP_HOURS,
      source: null,
      action,
      gives: p.types,
    };
  });

/**
 * Un albergue sale de una noticia o de una institución, y suele durar más que una entrega. Por eso no se
 * esconde al pasar su plazo: se avisa de cuándo es el dato.
 */
export const asShelter = (i: Item): Item => ({
  ...i, gives: ['techo', ...(i.gives ?? []).filter((t) => t !== 'techo')], dated: true,
  state: isOld(i) ? { tone: 'warn', label: i.at ? `Dato de ${formatAge(i.at)}` : 'Dato sin fecha' } : i.state,
});

/** Lo vencido solo se muestra si lleva su aviso: un albergue sí, lo que publicó un centro no, aunque el teléfono lo tenga guardado. */
const hidden = (i: Item) => isOld(i) && !i.state;

/** Lo que sirve a quien busca `want` (vacío: todo). Lo que nadie ha confirmado queda al final. */
export function pickHelp(items: Item[], want: HelpType[], province: string, from: Point | null): Item[] {
  // Un albergue puede quedar viejo con la página abierta: su aviso se calcula cada vez.
  const found = items.map((i) => (i.dated ? asShelter(i) : i)).filter((i) =>
    (!want.length || i.gives!.some((t) => want.includes(t))) && (!province || i.provinces.includes(province)) && !hidden(i));
  // Sin ubicación, primero los centros que confirman cada día qué entregan: con muchos albergues quedaban tras «Ver más»
  const sorted = from ? byDistance(found, from) : [...found.filter((i) => !i.dated), ...found.filter((i) => i.dated)];
  return [...sorted.filter((i) => !isOld(i)), ...sorted.filter(isOld)];
}

/** Si una de las dos listas falla, se muestra la otra y `failed` avisa que faltan lugares. */
export function useHelp(): Layer {
  const places = useApi('/api/public/centers/help', readPlaces, true);
  const reviewed = useReviewed();
  const online = useOnlineStatus();
  return useMemo(() => {
    // Sin señal no se ofrecen los enlaces de un albergue, que solo llevan a buscarlo en internet.
    const shelters = reviewed.data?.albergues.map((i) => asShelter(online ? i : { ...i, action: undefined, source: null })) ?? [];
    const items = [...(places.data ?? []), ...shelters].sort(byPlace);
    const waiting = [places, reviewed].some((l) => !l.data && !l.failed);
    return {
      items: waiting && !items.length ? null : items,
      failed: places.failed || reviewed.failed,
      retry: () => {
        places.retry();
        reviewed.retry();
      },
    };
    // Cada carga cambia estos valores y solo estos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places.data, places.failed, reviewed.data, reviewed.failed, online]);
}
