import { CITIES } from '../data/ecuadorCities';
import { ECUADOR_PROVINCES } from '../types/sitedeck';
import type { Zone } from './data';

const PROVINCES: ReadonlySet<string> = new Set(ECUADOR_PROVINCES);
/** Los mismos separadores con que `readZone` parte el texto de una alerta. */
const PARTS = /\s*(?:[,;/]|\s[ye]\s)\s*/;
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Cantones y cabeceras de cada provincia, para saber si un nombre cae dentro de ella. */
const PLACES = new Map<string, Set<string>>();
for (const c of CITIES) {
  const names = PLACES.get(c.province) ?? new Set<string>();
  names.add(plain(c.city)).add(plain(c.canton));
  PLACES.set(c.province, names);
}

/**
 * Zona de una alerta que salió de un registro revisado: su provincia y la ciudad que anotó el equipo.
 * `readZone` pinta el cantón o la parroquia rural que nombra, o la provincia entera si no reconoce ninguno.
 *
 * Si la ciudad nombra varios lugares y alguno no está en la provincia del registro, no lleva zona:
 * pintar solo una parte haría ver la mitad del aviso como si fuera todo.
 */
export function alertZone(province: unknown, city: unknown): Zone | undefined {
  if (typeof province !== 'string' || !PROVINCES.has(province)) return undefined;
  const text = typeof city === 'string' ? city.trim() : '';
  const parts = text.split(PARTS).filter(Boolean);
  if (parts.length > 1 && !parts.every((part) => PLACES.get(province)?.has(plain(part)))) return undefined;
  return { provinces: [province], text };
}
