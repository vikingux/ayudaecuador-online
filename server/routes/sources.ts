import { type Express, type Request } from 'express';
import QRCode from 'qrcode';
import { requireRole, resolveActor } from '../auth/actor.ts';
import { isTeam } from '../auth/routeGuards.ts';
import { validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { generateCode128BSvg, resolvePublicOrigin } from '../shortLinksStore.ts';
import {
  createSourceRecord,
  exportSourcesLnd,
  getSourceByCodeOrId,
  listSources,
  reviewSourceRecord,
  type SourceOriginKind,
  TIER_LABELS,
  type TrustTier,
} from '../sourcesStore.ts';

/** Repositorio de fuentes verificables. */

/** Una fuente en cuarentena o repetida no se abre ni con su código, salvo para el equipo. */
const findSource = (req: Request, code: string) => {
  const rec = getSourceByCodeOrId(code);
  const reviewed = rec?.verification_status === 'verificada' || rec?.verification_status === 'revocada';
  return reviewed || isTeam(req) ? rec : null;
};

const SOURCE_REVIEWER_ROLES = new Set(['super_admin', 'coordinator', 'official_media']);

export function registerSourceRoutes(app: Express): void {
  app.get('/api/v1/sources', (req, res) => {
    const tierRaw = Number(req.query.tier || 0);
    const tier = [1, 2, 3, 4].includes(tierRaw) ? tierRaw : undefined;
    const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined;
    const province = typeof req.query.province === 'string' && req.query.province.trim() ? req.query.province.trim() : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const origin = resolvePublicOrigin(req);

    const items = listSources({ tier, status, province, search }).filter((s) => s.verification_status === 'verificada' || isTeam(req)).map((s) => ({
      ...s,
      tier_label: TIER_LABELS[s.trust_tier],
      verify_url: `${origin}/r/${s.short_code}`,
      canonical_url: `${origin}/#fuente-${encodeURIComponent(s.code)}`,
    }));

    res.json({
      origin,
      counts: {
        total: listSources().length,
        verified: listSources({ status: 'verificada' }).length,
        quarantined: listSources({ status: 'cuarentena_no_verificada' }).length,
        duplicates: listSources({ status: 'duplicado_posible' }).length,
        revoked: listSources({ status: 'revocada' }).length,
      },
      sources: items,
    });
  });

  app.get('/api/v1/sources/export.lnd', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(exportSourcesLnd(origin));
  });

  app.get('/api/v1/sources/:code', (req, res) => {
    const rec = findSource(req, req.params.code);
    if (!rec) {
      res.status(404).json({ error: 'Fuente no encontrada en el repositorio.' });
      return;
    }
    const origin = resolvePublicOrigin(req);
    res.json({
      source: {
        ...rec,
        tier_label: TIER_LABELS[rec.trust_tier],
        verify_url: `${origin}/r/${rec.short_code}`,
        canonical_url: `${origin}/#fuente-${encodeURIComponent(rec.code)}`,
      },
    });
  });

  app.get('/api/v1/sources/:code/qr', async (req, res) => {
    const rec = findSource(req, req.params.code);
    if (!rec) {
      res.status(404).json({ error: 'Fuente no encontrada.' });
      return;
    }
    const origin = resolvePublicOrigin(req);
    const internalUrl = `${origin}/r/${rec.short_code}`;
    try {
      const qrSvg = await QRCode.toString(internalUrl, {
        type: 'svg',
        width: 240,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#1c1917', light: '#ffffff' },
      });
      const barcodeSvg = generateCode128BSvg(rec.code);
      res.json({
        code: rec.code,
        title: rec.title,
        trust_tier: rec.trust_tier,
        trust_weight: rec.trust_weight,
        verification_status: rec.verification_status,
        internal_url: internalUrl,
        canonical_url: `${origin}/#fuente-${encodeURIComponent(rec.code)}`,
        evidence_sha256: rec.evidence_sha256,
        qr_svg: qrSvg,
        barcode_svg: barcodeSvg,
      });
    } catch {
      res.status(500).json({ error: 'No se pudo generar el QR verificador.' });
    }
  });

  app.post('/api/v1/sources', (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const issuerName = typeof req.body?.issuer_name === 'string' ? req.body.issuer_name.trim() : '';
    const province = typeof req.body?.province === 'string' ? req.body.province.trim() : 'Ecuador';
    const canton = typeof req.body?.canton === 'string' ? req.body.canton.trim() : 'Por precisar';
    const addressSummary = typeof req.body?.address_summary === 'string' ? req.body.address_summary.trim() : '';
    const itemsSummary = typeof req.body?.items_summary === 'string' ? req.body.items_summary.trim() : '';
    const sourceUrl = typeof req.body?.source_url === 'string' && req.body.source_url.trim() ? req.body.source_url.trim() : null;
    const actorRole = resolveActor(req).role;
    const rawKind = typeof req.body?.origin_kind === 'string' ? req.body.origin_kind : 'post_x';
    const validKinds: SourceOriginKind[] = ['pdf_oficial', 'imagen_oficial', 'collage_no_verificado', 'post_x', 'rss_oficial', 'medio_privado'];
    const originKind: SourceOriginKind = validKinds.includes(rawKind as SourceOriginKind) ? (rawKind as SourceOriginKind) : 'post_x';
    const rawTier = Number(req.body?.requested_tier || 4);
    const requestedTier: TrustTier = [1, 2, 3, 4].includes(rawTier) ? (rawTier as TrustTier) : 4;

    if (title.length < 5 || issuerName.length < 3 || addressSummary.length < 6) {
      res.status(400).json({ error: 'Completa título, emisor y descripción/ubicación mínima.' });
      return;
    }
    if (sourceUrl && !validateSafePublicHttpsUrl(sourceUrl).valid) {
      res.status(400).json({ error: 'La URL de fuente debe ser un enlace HTTPS público válido.' });
      return;
    }

    const created = createSourceRecord({
      title,
      issuer_name: issuerName,
      origin_kind: originKind,
      province,
      canton,
      address_summary: addressSummary,
      items_summary: itemsSummary,
      source_url: sourceUrl,
      requested_tier: requestedTier,
      actor_role: actorRole,
    });

    const origin = resolvePublicOrigin(req);
    res.status(201).json({
      duplicate_detected: created.duplicate_detected,
      source: {
        ...created.record,
        tier_label: TIER_LABELS[created.record.trust_tier],
        verify_url: `${origin}/r/${created.record.short_code}`,
        canonical_url: `${origin}/#fuente-${encodeURIComponent(created.record.code)}`,
      },
    });
  });

  app.patch('/api/v1/sources/:code/review', (req, res) => {
    const actor = requireRole(
      req,
      res,
      SOURCE_REVIEWER_ROLES,
      'Solo Coordinador, Periodista verificado o Super Admin pueden cambiar el estado de una fuente.'
    );
    if (!actor) return;
    const action = typeof req.body?.action === 'string' ? req.body.action : '';
    if (!['approve', 'revoke', 'mark_duplicate', 'restore_quarantine'].includes(action)) {
      res.status(400).json({ error: 'Acción de revisión inválida.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    const newTierRaw = Number(req.body?.new_tier || 0);
    const newTier: TrustTier | undefined = [1, 2, 3].includes(newTierRaw) ? (newTierRaw as TrustTier) : undefined;
    const dupOf = typeof req.body?.duplicate_of_code === 'string' ? req.body.duplicate_of_code : null;

    const result = reviewSourceRecord({
      codeOrId: req.params.code,
      action: action as 'approve' | 'revoke' | 'mark_duplicate' | 'restore_quarantine',
      actor_role: actor.role,
      reason,
      new_tier: newTier,
      duplicate_of_code: dupOf,
    });

    if (result.error || !result.record) {
      res.status(result.statusCode || 400).json({ error: result.error || 'Error actualizando fuente.' });
      return;
    }

    const origin = resolvePublicOrigin(req);
    res.json({
      source: {
        ...result.record,
        tier_label: TIER_LABELS[result.record.trust_tier],
        verify_url: `${origin}/r/${result.record.short_code}`,
        canonical_url: `${origin}/#fuente-${encodeURIComponent(result.record.code)}`,
      },
    });
  });
}
