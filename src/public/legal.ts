/**
 * Datos legales que usan #terminos y #privacidad.
 * Para completarlos, reemplaza cada `POR_CONFIRMAR`. Mientras quede uno, las dos páginas avisan que la versión es provisional.
 */
export const POR_CONFIRMAR = 'por confirmar';

export const LEGAL = {
  /** Persona o entidad que responde legalmente por el tratamiento de datos. */
  responsable: POR_CONFIRMAR,
  identificacion: POR_CONFIRMAR,
  domicilio: POR_CONFIRMAR,
  telefono: POR_CONFIRMAR,
  correo: 'info@ayudaecuador.online',
  /** Nombre y correo del delegado, o «No hay delegado designado» si se confirma que no hace falta. */
  delegado: POR_CONFIRMAR,
  /** Empresa que aloja el servidor y sus copias, y país donde están. */
  servidorProveedor: POR_CONFIRMAR,
  servidorPais: POR_CONFIRMAR,
  /** Cómo se cumple la ley si los datos salen del Ecuador (país adecuado, contrato u otra garantía). */
  garantias: POR_CONFIRMAR,
  /** Gemini, consulta de RUC y enlaces cortos se activan por configuración: di cuáles usa el sitio en vivo. */
  serviciosActivos: POR_CONFIRMAR,
  version: '1.2',
  redactado: '23 de diciembre de 2026',
  vigencia: 'su publicación en este sitio',
} as const;

/** Pon `true` cuando lo haya revisado un abogado. */
export const REVISION_LEGAL: boolean = false;

export const esProvisional = (datos: Record<string, string> = LEGAL, revisado = REVISION_LEGAL): boolean =>
  !revisado || Object.values(datos).includes(POR_CONFIRMAR);
