/** Versión del aviso de privacidad que la persona aceptó. Si el texto cambia de fondo, cambia la versión. */
export const LOPDP_CONSENT_VERSION = 'lopdp-ec-2026.3';

export interface ConsentRecord {
  version: string;
  accepted_at: string;
}

/**
 * Constancia de que la persona aceptó el aviso. Si falta, el envío entra igual y queda sin constancia:
 * los formularios guardados sin conexión en versiones anteriores no la traen, y no se pierde un registro por eso.
 */
export function readConsent(body: unknown): ConsentRecord | undefined {
  const accepted = (body as { lopdp_consent_accepted?: unknown } | null)?.lopdp_consent_accepted === true;
  return accepted ? { version: LOPDP_CONSENT_VERSION, accepted_at: new Date().toISOString() } : undefined;
}
