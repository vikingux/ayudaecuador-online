import type { ECUADOR_MAP_VIEWBOX } from '../data/ecuadorProvinces';

/** Los 222 cantones en un solo archivo liviano (scripts/cantones-dibujo.ts). Lo usan la lluvia y las alertas. */
export interface Drawing {
  viewBox: typeof ECUADOR_MAP_VIEWBOX;
  cantons: { province: string; canton: string; dpa: string; /** Parroquias rurales, separadas por comas. */ rural: string; path: string }[];
}

let drawing: Promise<Drawing> | null = null;
export const loadDrawing = () => (drawing ??= fetch('/geo/cantones-dibujo.json')
  .then((res) => {
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  })
  .catch((error) => {
    // Con mala señal se vuelve a intentar la próxima vez
    drawing = null;
    throw error;
  }));
