import type { RainLevel } from '../data/rainLevels';
import { formatWhen, type Item, type RainDay } from './data';

/** El color de la marca: el del nivel en el mapa de lluvia, o `neutro` si la fila no habla de un nivel. Sin nada, amarillo. */
export type KeyMark = RainLevel | 'bajo' | 'neutro';
/** Una fila de la tabla: de qué habla y qué hay que saber. */
export type KeyPoint = [label: string, value: string, mark?: KeyMark];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** «Esmeraldas (5), Manabí (3) y Guayas (2)»: dónde hay más, sin listar todo el país. */
function most(provinces: string[], top = 3): string {
  const tally = new Map<string, number>();
  for (const p of provinces) tally.set(p, (tally.get(p) ?? 0) + 1);
  const names = [...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).slice(0, top).map(([p, n]) => `${p} (${n})`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names[0] ?? '';
}

const latest = (items: Item[]): Item | undefined =>
  items.reduce<Item | undefined>((last, i) => (Date.parse(i.at) > (last ? Date.parse(last.at) : 0) ? i : last), undefined);

export function roadPoints(items: Item[], province: string): KeyPoint[] {
  const closed = items.filter((i) => i.state?.tone === 'danger');
  const last = latest(closed.length ? closed : items);
  return [
    ['Cerradas', closed.length ? String(closed.length) : 'Ninguna registrada'],
    ['Con problemas', String(items.length - closed.length)],
    ...(!province && closed.length ? [['Más cierres', most(closed.flatMap((i) => i.provinces))] as KeyPoint] : []),
    ...(last ? [['Último dato', `${last.title}. ${formatWhen(last.at)}`] as KeyPoint] : []),
    ['Antes de viajar', 'Confirma: una vía puede abrirse o cerrarse en cualquier momento'],
  ];
}

export function alertPoints(items: Item[], province: string): KeyPoint[] {
  const last = latest(items);
  const strong = items.filter((i) => i.state?.tone === 'danger').length;
  return [
    ['Vigentes', count(items.length, 'alerta', 'alertas')],
    ...(strong ? [['Las más graves', String(strong)] as KeyPoint] : []),
    ...(!province && items.some((i) => i.provinces.length) ? [['Más alertas', most(items.flatMap((i) => i.provinces))] as KeyPoint] : []),
    ...(last ? [['La más nueva', `${last.title}. ${formatWhen(last.at)}`] as KeyPoint] : []),
    ['Si hay peligro', 'Llama al 911 y sigue a las autoridades'],
  ];
}

export function shelterPoints(items: Item[], province: string): KeyPoint[] {
  const last = latest(items);
  return [
    ['Conocemos', count(items.length, 'albergue', 'albergues')],
    ...(!province ? [['Dónde hay más', most(items.flatMap((i) => i.provinces))] as KeyPoint] : []),
    ...(last ? [['Último dato', formatWhen(last.at)] as KeyPoint] : []),
    ['Antes de ir', 'No sabemos si todavía hay espacio'],
  ];
}

const NAME: Record<RainLevel, string> = { muy_alto: 'Lluvia muy alta', alto: 'Lluvia alta', medio: 'Lluvia media' };
const LEVELS: RainLevel[] = ['muy_alto', 'alto', 'medio'];

/** `at` es el día que se mira: 0 hoy, 1 mañana. */
export function rainPoints(days: RainDay[], at: number, province: string): KeyPoint[] {
  const { cantons } = days[at];
  const where = (list: RainDay['cantons']) => (province ? list.map((c) => c.canton).sort((a, b) => a.localeCompare(b, 'es')).join(', ') : `${count(list.length, 'cantón', 'cantones')}. Más en ${most(list.map((c) => c.province))}`);
  const found = LEVELS.map((level) => [level, cantons.filter((c) => c.level === level)] as const).filter(([, list]) => list.length);
  // Provincias donde ningún cantón llega al nivel medio
  const wet = new Set(cantons.filter((c) => c.level).map((c) => c.province));
  const calm = [...new Set(cantons.map((c) => c.province))].filter((p) => !wet.has(p)).sort((a, b) => a.localeCompare(b, 'es'));
  const less = cantons.filter((c) => !c.level);
  const strong = (d: RainDay) => d.cantons.filter((c) => c.level === 'muy_alto' || c.level === 'alto').length;
  const [now, next] = [strong(days[0]), strong(days[1])];
  return [
    ...(found.length ? found.slice(0, 2).map(([level, list]): KeyPoint => [NAME[level], where(list), level]) : [['Lluvia fuerte', 'Ningún cantón llega al nivel medio', 'neutro'] as KeyPoint]),
    ...(province ? (less.length ? [['Menos lluvia', where(less), 'bajo'] as KeyPoint] : []) : calm.length ? [['Menos lluvia', calm.join(', '), 'bajo'] as KeyPoint] : []),
    ...(at === 0 ? [['Mañana', now === next ? `Lluvia fuerte en ${count(next, 'cantón', 'cantones')}, igual que hoy` : `Lluvia fuerte en ${count(next, 'cantón', 'cantones')}; hoy son ${now}`, 'neutro'] as KeyPoint] : []),
    ['Ten en cuenta', 'Es un pronóstico, no una alerta oficial. Menos lluvia no significa que no haya peligro', 'neutro'],
  ];
}

