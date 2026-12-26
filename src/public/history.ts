import type { HistoryEvent } from '../../server/publicHistory.ts';

export type { HistoryEvent };
const TZ = 'America/Guayaquil';
const day = new Intl.DateTimeFormat('es-EC', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const hour = new Intl.DateTimeFormat('es-EC', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Cómo se ve el hecho en la línea de tiempo. El título siempre lo dice con palabras. */
export type Look = 'cerrada' | 'problema' | 'alerta' | 'bien';
export const lookOf = ({ category, change, title }: Pick<HistoryEvent, 'category' | 'change' | 'title'>): Look =>
  change !== 'registro' ? 'bien' : category === 'alerta' ? 'alerta' : /\b(cerrad[oa]s?|cierre|sin paso)\b/i.test(title) ? 'cerrada' : 'problema';

export function readHistory(body: any): HistoryEvent[] {
  if (!Array.isArray(body?.events)) throw new Error('Respuesta de cronología inválida');
  return body.events.filter((e: any) => typeof e?.id === 'string' && typeof e.title === 'string' && Number.isFinite(Date.parse(e.at)));
}

/** Por día de Ecuador, lo más nuevo primero. Lo nacional sale también al elegir una provincia. */
export function byDay(events: HistoryEvent[], province: string): { day: string; events: (HistoryEvent & { hour: string })[] }[] {
  const days = new Map<string, (HistoryEvent & { hour: string })[]>();
  for (const e of events) {
    if (province && e.province !== province && e.province !== 'Nacional') continue;
    const at = new Date(e.at);
    const name = day.format(at);
    const title = name.charAt(0).toUpperCase() + name.slice(1);
    days.set(title, [...(days.get(title) ?? []), { ...e, province: e.province === 'Nacional' ? 'Todo el país' : e.province, hour: hour.format(at) }]);
  }
  return [...days].map(([title, list]) => ({ day: title, events: list }));
}
