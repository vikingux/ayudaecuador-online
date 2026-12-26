import type { RainDay } from './data';

export interface RainPart { name: string; hours: string; mm: number; strong: boolean }

const PARTS = [
  { name: 'Madrugada', at: 'la madrugada', hours: '0 a 6 h' },
  { name: 'Mañana', at: 'la mañana', hours: '6 a 12 h' },
  { name: 'Tarde', at: 'la tarde', hours: '12 a 18 h' },
  { name: 'Noche', at: 'la noche', hours: '18 a 24 h' },
];
/** Con menos que esto en seis horas no hay una parte del día que destacar. */
const MIN_MM = 1;
/** Lo que se acerca tanto al máximo cuenta igual: el pronóstico no distingue más fino. */
const NEAR = 0.8;

/**
 * En qué parte del día se espera más lluvia, en un cantón o en el promedio de los que vengan. De hoy cuenta solo lo que
 * falta. `null` si faltan datos, si se espera muy poca o si queda una sola parte y no hay con qué comparar.
 */
export function rainParts(day: RainDay, now: number, canton?: string): { parts: RainPart[]; summary: string } | null {
  const cantons = canton ? day.cantons.filter((c) => c.canton === canton) : day.cantons;
  if (!cantons.length || cantons.some((c) => c.parts?.length !== PARTS.length)) return null;
  const midnight = Date.parse(`${day.date}T00:00:00-05:00`);
  const left = PARTS
    .map((p, i) => ({ ...p, end: midnight + (i + 1) * 6 * 3_600_000, mm: cantons.reduce((sum, c) => sum + c.parts![i], 0) / cantons.length }))
    .filter((p) => p.end > now);
  const max = Math.max(...left.map((p) => p.mm));
  if (left.length < 2 || max < MIN_MM) return null;
  const parts = left.map(({ name, hours, mm }) => ({ name, hours, mm, strong: mm >= max * NEAR }));
  const strong = left.filter((p) => p.mm >= max * NEAR).map((p) => p.at);
  const all = strong.length === left.length;
  return {
    parts,
    summary: all
      ? `Repartida en ${left.length < PARTS.length ? 'lo que queda del día' : 'todo el día'}`
      : `Más fuerte en ${strong.length > 1 ? `${strong.slice(0, -1).join(', ')} y ${strong.at(-1)}` : strong[0]}`,
  };
}
