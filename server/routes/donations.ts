import express, { type Express } from 'express';
import QRCode from 'qrcode';
import { type DonationTrackingStatus, type EmergencyTypeId, type NeedCategory } from '../../src/types/sitedeck.ts';
import { actorLabel, resolveActor } from '../auth/actor.ts';
import { OTHER_CENTER } from '../centersRouter.ts';
import { publicCenters as PUBLIC_ALL_CENTERS, worksAtCenter } from '../centersStore.ts';
import { readConsent } from '../consent.ts';
import { readDonationBalances } from '../donationBalances.ts';
import {
  buildDonationQrShortUrl,
  computePriorityMatches,
  confirmDonationByQr,
  createDonationLot,
  getPublicDonationLot,
  listPublicDonationLots,
  normalizeActorType,
  normalizeCategory,
  normalizeIntent,
  transitionDonationStatus,
} from '../donationsStore.ts';
import { appendAuditLog } from '../governanceStore.ts';
import { asNumber, asText } from '../plainText.ts';
import { isRedirApiSuccess, resolveRedirBearerToken } from '../redirApi.ts';
import { validateSafeExternalUrlWithDns, validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { attachExternalRedirAlias, generateCode128BSvg, getOrCreateShortLink, resolvePublicOrigin } from '../shortLinksStore.ts';

/** Donaciones: registro, seguimiento y confirmación por QR. */

// ---------------------------------------------------------------------------
// 6C. Phase 1 Donations Portal, Automatic Prioritizer, Tracking QR & RSS/LND Feeds
//     Strictly isolated from Phase 2 missing persons/pets data
// ---------------------------------------------------------------------------
const VALID_EMERGENCY_IDS = new Set<EmergencyTypeId>([
  'inundaciones',
  'deslizamientos',
  'actividad_volcanica',
  'sismo',
  'incendios_forestales',
  'energia_contingencia',
  'sanitaria',
  'otra',
]);

/** Un gestor solo recibe y mueve lo que va a sus centros. */
function isOtherCenterLot(req: express.Request<{ folio: string }>, res: express.Response): boolean {
  const lot = getPublicDonationLot(req.params.folio);
  if (!lot || worksAtCenter(resolveActor(req), lot.target_center_slug)) return false;
  res.status(403).json({ error: `Este aporte va a ${lot.target_center_name}. ${OTHER_CENTER}` });
  return true;
}

export function registerDonationRoutes(app: Express): void {
  app.post('/api/v1/donations/match', async (req, res) => {
    const category = req.body?.category ? normalizeCategory(req.body.category) : '';
    if (category && category !== asText(req.body.category).trim().toLowerCase()) {
      res.status(422).json({ error: 'Categoría de donación no reconocida.' });
      return;
    }
    const province = typeof req.body?.province === 'string' ? req.body.province.trim().slice(0, 80) : '';
    const rawEm = typeof req.body?.emergency_type === 'string' ? req.body.emergency_type.trim() : '';
    const emergencyType = VALID_EMERGENCY_IDS.has(rawEm as EmergencyTypeId)
      ? (rawEm as EmergencyTypeId)
      : '';
    const rawLimit = asNumber(req.body?.limit);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(20, Math.floor(rawLimit))) : 8;

    const balances = await readDonationBalances(PUBLIC_ALL_CENTERS, category);
    if (!balances) {
      res.status(503).json({ error: 'No se pudo consultar el saldo de bodega. Vuelve a intentarlo.' });
      return;
    }
    const matches = computePriorityMatches({
      balances,
      category: category as NeedCategory | '',
      province,
      emergency_type: emergencyType,
      limit,
    });

    res.json({
      count: matches.length,
      criteria: { category: category || 'todas', province: province || 'todas', emergency_type: emergencyType || 'todas' },
      prioritizer_factors: [
        'Coincidencia exacta con necesidad activa o tipo de donación aceptado',
        'Nivel de urgencia reportado por la entidad (crítica / alta / media)',
        'Alertas de la provincia y del tipo de emergencia para pedidos vigentes',
        'Capacidad vigente y provincia de destino seleccionada',
      ],
      matches,
    });
  });

  app.get('/api/v1/donations', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    // Una sola vez por petición: comprobar la sesión en cada aporte dejaba frenar el servidor
    const actor = resolveActor(req);
    const lots = listPublicDonationLots({ status, category, q, team: (slug) => worksAtCenter(actor, slug) });
    res.json({
      count: lots.length,
      pii_redacted: true,
      donations: lots,
    });
  });

  app.post('/api/v1/donations', async (req, res) => {
    const body = req.body ?? {};
    const actorType = normalizeActorType(body.actor_type);
    const donorPublic = body.donor_public === true;
    const donorName = typeof body.donor_name === 'string' ? body.donor_name.trim() : '';
    const donorContact = typeof body.donor_contact === 'string' ? body.donor_contact.trim() : '';
    const intent = normalizeIntent(body.intent);
    const category = normalizeCategory(body.category);
    const itemDescription = typeof body.item_description === 'string' ? body.item_description.trim() : '';
    const quantity = typeof body.quantity === 'string' ? body.quantity.trim() : '';
    const originProvince = typeof body.origin_province === 'string' ? body.origin_province.trim() : 'Pichincha';
    const targetCenterSlug = typeof body.target_center_slug === 'string' ? body.target_center_slug.trim() : '';

    if ((donorPublic || donorName) && (donorName.length < 3 || donorName.length > 120)) {
      res.status(422).json({ error: 'Escribe el nombre que quieres mostrar (3 a 120 caracteres), o dona sin nombre.' });
      return;
    }
    // Quien dona sin nombre sigue su caja con el QR: no hace falta pedirle un contacto.
    if (donorContact && (donorContact.length < 6 || donorContact.length > 140)) {
      res.status(422).json({ error: 'Ingresa un correo o teléfono de contacto (se almacena cifrado y no se publica).' });
      return;
    }
    if (itemDescription.length < 4 || itemDescription.length > 240) {
      res.status(422).json({ error: 'Describe brevemente el aporte o equipo que entregarás.' });
      return;
    }
    if (quantity.length < 1 || quantity.length > 80) {
      res.status(422).json({ error: 'Indica la cantidad o alcance aproximado del aporte.' });
      return;
    }
    if (!targetCenterSlug) {
      res.status(422).json({ error: 'Selecciona la entidad verificada destino.' });
      return;
    }

    const balances = await readDonationBalances(PUBLIC_ALL_CENTERS, category);
    if (!balances) {
      res.status(503).json({ error: 'No se pudo consultar el saldo de bodega. Vuelve a intentarlo.' });
      return;
    }
    const balance = balances.get(targetCenterSlug);
    if (balance?.unassigned === 0 ||
        (body.balance_confirmed_at !== undefined && body.balance_confirmed_at !== balance?.confirmed_at)) {
      res.status(409).json({ error: 'El saldo de bodega cambió o venció. Revisa el destino antes de continuar.' });
      return;
    }
    const created = createDonationLot({
      balances,
      actor_type: actorType,
      donor_name: donorName,
      donor_public: donorPublic,
      donor_contact: donorContact,
      consent: readConsent(body),
      intent,
      category,
      item_description: itemDescription,
      quantity,
      origin_province: originProvince.slice(0, 80),
      target_center_slug: targetCenterSlug,
    });

    if ('error' in created) {
      res.status(422).json({ error: created.error });
      return;
    }

    res.status(201).json({
      donation: created,
      message: `Compromiso ${created.folio} registrado. Llévalo al centro que elegiste.`,
    });
  });

  app.patch('/api/v1/donations/:folio/status', (req, res) => {
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : undefined;
    const validStatuses = new Set<DonationTrackingStatus>([
      'comprometido',
      'almacenado',
      'en_transito',
      'recibido_en_destino',
      'entregado',
      'verificado',
    ]);
    if (!validStatuses.has(nextStatus as DonationTrackingStatus)) {
      res.status(422).json({ error: 'Estado de seguimiento no válido.' });
      return;
    }
    if (isOtherCenterLot(req, res)) return;

    const result = transitionDonationStatus(
      req.params.folio,
      nextStatus as DonationTrackingStatus,
      note
    );
    if (result.error) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    appendAuditLog({
      actor_role: resolveActor(req).role,
      actor_label: actorLabel(resolveActor(req)),
      ip: req.ip,
      user_agent: req.headers['user-agent'],
      action: `donation.status_${nextStatus}`,
      target_type: 'donation',
      target_id: result.lot?.folio ?? req.params.folio.toUpperCase(),
      note: note || `Estado actualizado a ${nextStatus}.`,
    });
    res.json({ donation: result.lot });
  });

  app.post('/api/v1/donations/:folio/confirm-qr', (req, res) => {
    if (isOtherCenterLot(req, res)) return;
    const body = req.body ?? {};
    const receiverName = typeof body.receiver_name === 'string' ? body.receiver_name.trim() : '';
    if (receiverName.length < 2) {
      res.status(422).json({ error: 'Indica el nombre de quien recibe el lote.' });
      return;
    }
    const idempotencyKey =
      (typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : null) ||
      (typeof body.idempotency_key === 'string' ? body.idempotency_key : null);
    const sourceMode = body.source_mode === 'offline_sync' ? 'offline_sync' : 'online';

    const result = confirmDonationByQr({
      folio: req.params.folio,
      receiver_name: receiverName,
      receiver_note: typeof body.receiver_note === 'string' ? body.receiver_note : undefined,
      signature_data_url: typeof body.signature_data_url === 'string' ? body.signature_data_url : null,
      evidence_photo_sha256: typeof body.evidence_photo_sha256 === 'string' ? body.evidence_photo_sha256 : null,
      source_mode: sourceMode,
      idempotency_key: idempotencyKey,
    });

    if (result.error) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }

    if (!result.deduplicated && result.lot) {
      appendAuditLog({
        actor_role: sourceMode === 'offline_sync' ? 'qr_offline_sync' : 'qr_scanner',
        actor_label: receiverName.slice(0, 60),
        ip: req.ip,
        user_agent: req.headers['user-agent'],
        action: 'donation.qr_confirmed',
        target_type: 'donation',
        target_id: result.lot.folio,
        note: `Recepción registrada por QR${result.lot.qr_confirmation?.has_signature ? ' con firma' : ''}.`,
      });
    }

    res.json({
      donation: result.lot,
      deduplicated: Boolean(result.deduplicated),
      message: result.deduplicated
        ? `Confirmación QR ya registrada (${result.lot?.folio}).`
        : `Recepción de ${result.lot?.folio} registrada por QR.`,
    });
  });

  app.get('/api/v1/donations/:folio/qr', async (req, res) => {
    const lot = getPublicDonationLot(req.params.folio);
    if (!lot) {
      res.status(404).json({ error: 'Folio de donación no encontrado.' });
      return;
    }

    const origin = resolvePublicOrigin(req);
    const canonicalPath = `/#lote-${encodeURIComponent(lot.folio)}`;
    const targetUrl = `${origin}${canonicalPath}`;

    const shortLink = getOrCreateShortLink({
      kind: 'donation_lot',
      target_key: lot.folio,
      label: `Lote ${lot.folio} -> ${lot.target_center_name}`,
      canonical_path: canonicalPath,
      actor_role: 'public',
      preferred_code: `lot-${lot.folio}`,
    });

    const internalShortUrl = `${origin}/r/${shortLink.code}`;
    let externalShortUrl: string | null = shortLink.external_redir_url;
    let source: 'internal_plus_redir' | 'internal_engine' = externalShortUrl
      ? 'internal_plus_redir'
      : 'internal_engine';

    const redirApiUrl = process.env.REDIR_API_URL?.trim().replace(/\/+$/, '') || 'https://redir.page/api';
    const auth = resolveRedirBearerToken();

    if (!externalShortUrl && redirApiUrl && auth.token) {
      const safeCheck = await validateSafeExternalUrlWithDns(redirApiUrl);
      if (safeCheck.valid) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        try {
          const upstream = await fetch(`${redirApiUrl}/qr/add`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${auth.token}`,
            },
            body: JSON.stringify({
              type: 'link',
              data: internalShortUrl,
              background: 'rgb(255,255,255)',
              foreground: 'rgb(28,25,23)',
              name: `Lote ${lot.folio} -> ${lot.target_center_name}`.slice(0, 96),
            }),
            redirect: 'manual',
            signal: controller.signal,
          });
          if (upstream.ok) {
            const json = (await upstream.json()) as Record<string, unknown>;
            if (isRedirApiSuccess(json)) {
              const candidate = typeof json.link === 'string' ? json.link.trim() : '';
              if (candidate && validateSafePublicHttpsUrl(candidate).valid) {
                externalShortUrl = candidate;
                attachExternalRedirAlias(shortLink.code, candidate, json.id ? String(json.id) : null);
                buildDonationQrShortUrl(lot.folio, internalShortUrl);
                source = 'internal_plus_redir';
              }
            }
          }
        } catch {
          // Internal /r/:code remains 100% live and printable
        } finally {
          clearTimeout(timeout);
        }
      }
    }

    try {
      const qrSvg = await QRCode.toString(internalShortUrl, {
        type: 'svg',
        width: 240,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#1c1917', light: '#ffffff' },
      });
      const barcodeSvg = generateCode128BSvg(lot.folio);

      res.json({
        folio: lot.folio,
        target_url: targetUrl,
        short_url: internalShortUrl,
        external_redir_url: externalShortUrl,
        short_code: shortLink.code,
        source,
        phase2_excluded: true,
        // Sin confirmar, el folio se puede adivinar: sale lo que va en la etiqueta, no lo que escribió quien dona
        donation: lot.status !== 'comprometido' || worksAtCenter(resolveActor(req), lot.target_center_slug)
          ? lot
          : {
              folio: lot.folio,
              status: lot.status,
              category: lot.category,
              quantity: lot.quantity,
              target_center_name: lot.target_center_name,
              target_province: lot.target_province,
            },
        qr_svg: qrSvg,
        barcode_svg: barcodeSvg,
      });
    } catch {
      res.status(500).json({ error: 'No se pudo generar el código QR SVG para este lote.' });
    }
  });
}
