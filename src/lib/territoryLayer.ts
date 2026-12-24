/**
 * Límites de cantones y parroquias para el mapa (archivos de public/geo, ver docs/LIMITES_TERRITORIALES.md).
 * Solo líneas finas y sin relleno: el mapa sigue siendo de los centros.
 */

export const CANTONS_URL = '/geo/cantones.geojson';

/** Crédito que pide la licencia CC BY de la capa oficial. */
export const BOUNDARIES_ATTRIBUTION = 'Límites: Ministerio de Gobierno del Ecuador (CC BY)';

/** Estilo de una línea de límite. No recibe clics ni tapa los centros. */
export interface BoundaryStyle {
  color: string;
  weight: number;
  opacity: number;
  fill: false;
  interactive: false;
  dashArray?: string;
}

export const CANTON_STYLE: BoundaryStyle = { color: '#44403c', weight: 1, opacity: 0.55, fill: false, interactive: false };

/** La persona puede apagar los límites; el mapa lo recuerda en este navegador. */
export const BOUNDARIES_KEY = 'ayudaec.mapa.limites';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export function readBoundariesOn(storage: Storage | null | undefined): boolean {
  try {
    return storage?.getItem(BOUNDARIES_KEY) !== 'no';
  } catch {
    return true;
  }
}

export function saveBoundariesOn(storage: Storage | null | undefined, on: boolean): void {
  try {
    storage?.setItem(BOUNDARIES_KEY, on ? 'si' : 'no');
  } catch {
    // Sin almacenamiento (modo privado): vale solo mientras la página siga abierta.
  }
}
