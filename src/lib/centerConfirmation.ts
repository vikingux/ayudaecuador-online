import type { CenterConfirmationBasis, PreviewCenter } from '../types/sitedeck.ts';

/** Lo que dura una confirmación si el centro no trae su propio plazo. */
export const CENTER_TTL_HOURS = 48;
/** Los relojes no van iguales: una fecha un poco adelantada vale. */
const CLOCK_MS = 10 * 60_000;

/** Qué se comprobó de verdad. Que una institución mantenga su lista no dice que alguien fue o llamó al lugar. */
const NOTES: Record<CenterConfirmationBasis, string> = {
  lista_institucional: 'Está en la lista oficial. Falta confirmar en el lugar.',
  anuncio_institucional: 'Lo anunció la institución. Falta confirmar en el lugar.',
  centro_o_equipo: 'Lo actualizó o lo aprobó el propio centro o el equipo.',
};

type Confirmable = Pick<PreviewCenter, 'last_confirmed_at' | 'ttl_hours' | 'updates'>;

export const confirmedAt = (c: Confirmable): string => c.last_confirmed_at ?? c.updates?.[0]?.time ?? '';
const expiresAt = (c: Confirmable): number => Date.parse(confirmedAt(c)) + (c.ttl_hours ?? CENTER_TTL_HOURS) * 3_600_000;

/** Sin fecha, con una fecha rota o del futuro, no hay confirmación. */
export const isCenterConfirmed = (c: Confirmable, now = Date.now()): boolean =>
  Date.parse(confirmedAt(c)) <= now + CLOCK_MS && now < expiresAt(c);

/**
 * El centro tal como sale en público. «Activo» solo dura lo que dura su confirmación: después pasa a «por_confirmar».
 * «Lleno» y «cerrado» se conservan, porque callarlos mandaría gente a un lugar que ya avisó.
 * Se puede aplicar otra vez sobre lo ya publicado: sirve para una copia guardada que venció después.
 */
export function publishCenter(c: PreviewCenter, now = Date.now()): PreviewCenter {
  const current = isCenterConfirmed(c, now);
  const expires = expiresAt(c);
  return {
    ...c,
    last_confirmed_at: confirmedAt(c) || undefined,
    operational_status: c.operational_status === 'activo' && !current ? 'por_confirmar' : c.operational_status,
    confirmation_status: current ? 'vigente' : 'por_confirmar',
    confirmation_expires_at: Number.isFinite(expires) ? new Date(expires).toISOString() : undefined,
    confirmation_note: c.confirmation_basis && NOTES[c.confirmation_basis],
  };
}

export const publishCenters = (centers: readonly PreviewCenter[], now = Date.now()): PreviewCenter[] => centers.map((c) => publishCenter(c, now));
