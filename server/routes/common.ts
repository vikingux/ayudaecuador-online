import express from 'express';
import { listFactChecks } from '../editorialStore.ts';
import { listSources } from '../sourcesStore.ts';

/** Lo que usan las rutas de más de un tema. */

/** Fuentes que puede ver cualquiera: solo las que el equipo ya verificó. */
export const publicSources = () => listSources({ status: 'verificada' });

/** Verificaciones terminadas. Lo que sigue en revisión es solo del equipo. */
export const publicFactChecks = () => listFactChecks().filter((fc) => fc.verdict !== 'en_revision');

export const EDITORIAL_ROLES = new Set(['super_admin', 'official_media']);

export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024; // 3 MB binary cap

export const NOT_STORED = {
  full: 'Hay demasiados envíos esperando revisión, así que este no se guardó. Vuelve a intentarlo más tarde.',
  photos_full: 'Hay demasiadas fotos esperando revisión. Vuelve a enviarlo sin la foto.',
  images_full: 'Hay demasiadas imágenes esperando revisión. Vuelve a enviarlo sin la imagen.',
  not_saved: 'No se pudo guardar, así que no se recibió. Vuelve a intentarlo.',
};

export function notSaved(res: express.Response): void {
  res.status(503).json({ error: 'No se pudo guardar el cambio, así que no se aplicó. Vuelve a intentarlo.' });
}

export const GOVERNANCE_ADMIN_ROLES = new Set(['super_admin', 'coordinator', 'official_media']);

export const CENTER_OPERATION_ROLES = new Set([...GOVERNANCE_ADMIN_ROLES, 'center_admin']);

export const INTAKE_CURATOR_ROLES = new Set(['super_admin', 'coordinator', 'official_media', 'field_reporter']);
