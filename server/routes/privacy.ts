import { type Express } from 'express';
import { RIGHTS } from '../../src/types/rightsRequests.ts';
import { encryptionEnabled } from '../atRest.ts';
import { LOPDP_CONSENT_VERSION } from '../consent.ts';
import { adminRightsRouter, publicRightsRouter, RIGHTS_DAYS } from '../rightsRequests.ts';

/** Política de datos y solicitudes de derechos (LOPDP). */

export function registerPrivacyRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // 1C. LOPDP Ecuador (Ley Orgánica de Protección de Datos Personales) Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/public/lopdp/policy', (_req, res) => {
    res.json({
      framework: 'Ley Orgánica de Protección de Datos Personales del Ecuador (LOPDP)',
      consent_version: LOPDP_CONSENT_VERSION,
      controller: 'Plataforma cívica ayudaecuador.online — aporte abierto de entusideas.com (licencia MITNC-1.0)',
      dpo_contact: process.env.LOPDP_DPO_EMAIL?.trim() || 'info@ayudaecuador.online',
      legal_basis: [
        'Consentimiento libre, específico, informado e inequívoco del titular (Art. 7 y 8 LOPDP)',
        'Interés público y asistencia humanitaria verificada en situaciones de emergencia (Art. 7 num. 5 y 6 LOPDP)',
      ],
      safeguards: [
        'Los datos públicos (mapa, RSS y exportaciones) no incluyen cédulas, correos, teléfonos personales ni direcciones IP',
        encryptionEnabled
          ? 'Los pedidos de ayuda, sus fotos, los registros del panel y estas solicitudes se guardan cifrados (AES-256)'
          : 'Los pedidos de ayuda y estas solicitudes se guardan en un servidor privado. El cifrado en disco todavía no está activado',
        'Las fichas de menores de edad no se publican ni aceptan fotos',
        'El navegador quita la ubicación escondida de las fotos antes de enviarlas',
        'Las fichas de personas y mascotas se borran al vencer su plazo. Los demás datos no se borran solos: pídelo con este formulario',
      ],
      sla_days: RIGHTS_DAYS,
      available_rights: RIGHTS.map((item) => item.id),
    });
  });

  app.use('/api/public/lopdp/arco-requests', publicRightsRouter(LOPDP_CONSENT_VERSION));

  app.use('/api/admin/lopdp/arco-requests', adminRightsRouter());
}
