/** Rutas que sirve la app y hashes del panel que ya existían. Las vistas públicas viven en PUBLIC_VIEWS. */
export const APP_PATHS = new Set(['/', '/index.html']);

export const PANEL_HASHES = new Set([
  'panel', 'reportes', 'timeline', 'centros', 'danos', 'donaciones', 'voluntarios', 'verificacion',
  'paquidermus', 'mesh', 'federado', 'ontologia', 'personas', 'informes', 'stack', 'api',
  'solicitudes', 'noticias', 'entidades', 'ucan', 'federated', 'ontology',
]);

const PANEL_DEEP_LINK = /^(?:centro|lote|fuente)-/;

export const isAppPath = (pathname: string) => APP_PATHS.has(pathname);
export const isPanelHash = (hash: string) => PANEL_HASHES.has(hash) || PANEL_DEEP_LINK.test(hash);
