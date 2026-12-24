/**
 * Límites de cantones y parroquias para el mapa (archivos de public/geo, ver docs/LIMITES_TERRITORIALES.md).
 * Al abrir el mapa no se baja nada. Al elegir una provincia, o al acercarse a una, se baja solo el archivo
 * de esa provincia, que trae sus cantones y sus parroquias. Solo líneas finas y sin relleno: el mapa sigue
 * siendo de los centros.
 */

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

export const CANTON_STYLE: BoundaryStyle = { color: '#44403c', weight: 1.2, opacity: 0.6, fill: false, interactive: false };
export const PARISH_STYLE: BoundaryStyle = { color: '#78716c', weight: 0.6, opacity: 0.6, fill: false, interactive: false, dashArray: '3 3' };

export const boundaryStyle = (nivel: unknown): BoundaryStyle => (nivel === 'canton' ? CANTON_STYLE : PARISH_STYLE);

/** Sin una provincia elegida, los límites salen al acercarse a este zoom. */
export const PROVINCE_ZOOM = 9;

/** Las 24 provincias, con su código DPA y su caja [oeste, sur, este, norte] (de public/geo/parroquias/indice.json). */
export const PROVINCES: { dpa: string; name: string; box: [number, number, number, number] }[] = [
  { dpa: '01', name: 'Azuay', box: [-79.7638, -3.6265, -78.4221, -2.5169] },
  { dpa: '02', name: 'Bolívar', box: [-79.3926, -2.2027, -78.8513, -1.15] },
  { dpa: '03', name: 'Cañar', box: [-79.5243, -2.8412, -78.4627, -2.2122] },
  { dpa: '04', name: 'Carchi', box: [-78.5489, 0.3443, -77.5316, 1.1977] },
  { dpa: '05', name: 'Cotopaxi', box: [-79.3379, -1.2192, -78.3636, -0.3315] },
  { dpa: '06', name: 'Chimborazo', box: [-79.2546, -2.6269, -78.3574, -1.4304] },
  { dpa: '07', name: 'El Oro', box: [-80.3137, -3.889, -79.3661, -3.0485] },
  { dpa: '08', name: 'Esmeraldas', box: [-80.1022, -0.0397, -78.4264, 1.4696] },
  { dpa: '09', name: 'Guayas', box: [-80.5636, -3.0643, -79.1064, -0.8444] },
  { dpa: '10', name: 'Imbabura', box: [-79.2748, 0.1221, -77.811, 0.876] },
  { dpa: '11', name: 'Loja', box: [-80.4863, -4.7473, -79.0951, -3.3294] },
  { dpa: '12', name: 'Los Ríos', box: [-79.8761, -2.1325, -79.0835, -0.5386] },
  { dpa: '13', name: 'Manabí', box: [-80.9125, -1.9473, -79.405, 0.3818] },
  { dpa: '14', name: 'Morona Santiago', box: [-78.9526, -3.5875, -76.6921, -1.4484] },
  { dpa: '15', name: 'Napo', box: [-78.4299, -1.2486, -77.0244, 0.0337] },
  { dpa: '16', name: 'Pastaza', box: [-78.1779, -2.61, -75.5854, -1.0039] },
  { dpa: '17', name: 'Pichincha', box: [-79.3715, -0.6767, -77.8398, 0.3267] },
  { dpa: '18', name: 'Tungurahua', box: [-78.9379, -1.5231, -78.1101, -0.9945] },
  { dpa: '19', name: 'Zamora Chinchipe', box: [-79.4277, -5.0152, -78.3652, -3.3422] },
  { dpa: '20', name: 'Galápagos', box: [-92.0062, -1.4115, -89.2411, 1.6816] },
  { dpa: '21', name: 'Sucumbíos', box: [-77.9772, -0.6558, -75.2234, 0.6618] },
  { dpa: '22', name: 'Orellana', box: [-77.6286, -1.5642, -75.1871, -0.0454] },
  { dpa: '23', name: 'Santo Domingo de los Tsáchilas', box: [-79.6156, -0.7001, -78.7461, 0.0259] },
  { dpa: '24', name: 'Santa Elena', box: [-81.0077, -2.5068, -80.2003, -1.6686] },
];

export const provinceFile = (dpa: string): string => `/geo/provincias/${dpa}.geojson`;

const plain = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** El código DPA de una provincia por su nombre, como lo escribe la app («Manabí», «Los Ríos»). */
export function provinceCode(name: string | null | undefined): string | null {
  if (!name) return null;
  return PROVINCES.find((p) => plain(p.name) === plain(name))?.dpa ?? null;
}

/**
 * La provincia que se está mirando de cerca: la de caja más chica que contiene el centro del mapa.
 * Cerca de un borde puede ser la vecina; basta moverse un poco para que cambie.
 */
export function provinceAt(lat: number, lng: number): string | null {
  const area = ([w, s, e, n]: number[]) => (e - w) * (n - s);
  const inside = PROVINCES.filter(({ box: [w, s, e, n] }) => lng >= w && lng <= e && lat >= s && lat <= n);
  return inside.sort((a, b) => area(a.box) - area(b.box))[0]?.dpa ?? null;
}

/** Qué provincia se dibuja: la elegida; si no hay, la que se mira de cerca; si no, ninguna. */
export function activeProvince(chosen: string | null | undefined, zoom: number, center: { lat: number; lng: number }): string | null {
  const picked = provinceCode(chosen);
  if (picked) return picked;
  return zoom >= PROVINCE_ZOOM ? provinceAt(center.lat, center.lng) : null;
}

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
