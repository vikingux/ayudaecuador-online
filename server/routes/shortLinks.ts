import { type Express } from 'express';
import QRCode from 'qrcode';
import { PORTABLE_SQL_SCHEMA } from '../aiBudgetGate.ts';
import { requireRole, resolveActor } from '../auth/actor.ts';
import { CENTER_TEAM, hasRole } from '../auth/routeGuards.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { getPublicDonationLot } from '../donationsStore.ts';
import { isRedirApiSuccess, resolveRedirBearerToken } from '../redirApi.ts';
import { createBrandedDomainProxy, createCustomRedirLink, getRedirPageStatus } from '../redirPageClient.ts';
import { validateSafeExternalUrlWithDns, validateSafePublicHttpsUrl } from '../safeUrls.ts';
import {
  attachExternalRedirAlias,
  generateCode128BSvg,
  getOrCreateShortLink,
  getShortLink,
  listShortLinks,
  recordShortLinkScan,
  resolvePublicOrigin,
} from '../shortLinksStore.ts';
import { getSourceByCodeOrId } from '../sourcesStore.ts';
import { INTAKE_CURATOR_ROLES } from './common.ts';

/** Enlaces cortos, códigos QR y redir.page. */

// ---------------------------------------------------------------------------
// 6B. Internal Redirect Engine (/r/:code) + Optional redir.page Alias (Phase 1 ONLY)
// ---------------------------------------------------------------------------
function escapeHtmlSimple(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// 11. Offline/Mesh Ed25519 UCAN Capabilities & redir.page Branded QR Proxy
//     - ucan1 tokens (storacha/ucanto-inspired) validate identity, packages,
//       pets, protected Phase 2 cases, and access permissions offline/mesh.
//     - redir.page branded domain & short links are STRICTLY Fase 1 only.
// ---------------------------------------------------------------------------
const UCAN_VALID_SHORT_KINDS = new Set(['center', 'donation_lot', 'source_verification']);

export function registerShortLinkRoutes(app: Express): void {
  app.get('/r/:code', (req, res) => {
    const link = getShortLink(req.params.code);
    if (!link) {
      res.status(404).type('html').send(
        `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Enlace no encontrado — ayudaecuador.online</title></head><body style="font-family:system-ui,sans-serif;background:#f4f1ea;color:#23211c;padding:2rem;max-width:560px;margin:4rem auto;border:1px solid #ddd6c9;border-radius:12px"><h1 style="margin:0 0 .5rem;font-size:1.3rem">Enlace de verificación no encontrado</h1><p style="line-height:1.6">El código <code>${escapeHtmlSimple(req.params.code)}</code> no existe o fue emitido en otro entorno.</p><p><a href="/" style="color:#2f5d4f;font-weight:600">Ir a ayudaecuador.online</a></p></body></html>`
      );
      return;
    }

    recordShortLinkScan(link.code);
    if (link.status === 'revocado') {
      res.status(410).type('html').send(
        `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fuente revocada — ayudaecuador.online</title></head><body style="font-family:system-ui,sans-serif;background:#fdf2f2;color:#7f1d1d;padding:2rem;max-width:560px;margin:4rem auto;border:1px solid #fecaca;border-radius:12px"><h1 style="margin:0 0 .5rem;font-size:1.3rem">Alerta: enlace o fuente revocada</h1><p style="line-height:1.6">No utilices este punto ni compartas esta información. Motivo registrado: <strong>${escapeHtmlSimple(link.revoked_reason || 'Retirada por verificación')}</strong></p><p><a href="/" style="color:#2f5d4f;font-weight:600">Consultar fuentes oficiales activas</a></p></body></html>`
      );
      return;
    }

    const origin = resolvePublicOrigin(req);
    res.redirect(302, `${origin}${link.canonical_path}`);
  });

  app.get('/api/v1/short-links', (req, res) => {
    const rawKind = typeof req.query.kind === 'string' ? req.query.kind : undefined;
    const kind =
      rawKind === 'center' || rawKind === 'donation_lot' || rawKind === 'source_verification'
        ? rawKind
        : undefined;
    const origin = resolvePublicOrigin(req);
    const team = hasRole(req, CENTER_TEAM);
    // El nombre del enlace cuenta de qué trata: lo que falta revisar solo lo ve el equipo
    const reviewed = (link: ReturnType<typeof listShortLinks>[number]) => {
      if (link.kind === 'center') return true;
      if (link.kind === 'donation_lot') {
        const lot = getPublicDonationLot(link.target_key);
        return Boolean(lot && lot.status !== 'comprometido');
      }
      const status = getSourceByCodeOrId(link.target_key)?.verification_status;
      return status === 'verificada' || status === 'revocada';
    };
    res.json({
      origin,
      links: listShortLinks(kind).filter((l) => team || reviewed(l)).map((l) => ({
        ...l,
        internal_url: `${origin}/r/${l.code}`,
        canonical_url: `${origin}${l.canonical_path}`,
      })),
    });
  });

  app.get('/api/v1/portable/schema.sql', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(PORTABLE_SQL_SCHEMA);
  });
}

export function registerCenterQrRoute(app: Express): void {
  app.get('/api/integrations/redir/center-qr/:slug', async (req, res) => {
    const rawSlug = String(req.params.slug || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    if (!rawSlug) {
      res.status(400).json({ error: 'Slug de centro inválido.' });
      return;
    }

    const center = PUBLIC_ALL_CENTERS.find((c) => c.slug === rawSlug);
    if (!center) {
      res.status(404).json({ error: 'Centro no encontrado.' });
      return;
    }
    const centerName = center.name;
    const origin = resolvePublicOrigin(req);
    const canonicalPath = `/#centro-${encodeURIComponent(rawSlug)}`;
    const targetUrl = `${origin}${canonicalPath}`;

    // Internal short link ALWAYS works — zero dead external URLs
    const shortLink = getOrCreateShortLink({
      kind: 'center',
      target_key: rawSlug,
      label: centerName,
      canonical_path: canonicalPath,
      actor_role: 'public',
      preferred_code: `ctr-${rawSlug}`,
    });

    const internalShortUrl = `${origin}/r/${shortLink.code}`;
    let externalShortUrl: string | null = shortLink.external_redir_url;
    let redirLinkId: string | null = shortLink.external_redir_id;
    let source: 'internal_plus_redir' | 'internal_engine' = externalShortUrl
      ? 'internal_plus_redir'
      : 'internal_engine';

    const redirApiUrl = process.env.REDIR_API_URL?.trim().replace(/\/+$/, '') || 'https://redir.page/api';
    const logoUrl = process.env.REDIR_QR_LOGO_URL?.trim() || '';
    const auth = resolveRedirBearerToken();

    // Optional external alias ONLY when API key is configured and responds OK
    if (!externalShortUrl && redirApiUrl && auth.token) {
      const safeCheck = await validateSafeExternalUrlWithDns(redirApiUrl);
      if (safeCheck.valid) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        try {
          const bodyPayload: Record<string, string> = {
            type: 'link',
            data: internalShortUrl,
            background: 'rgb(255,255,255)',
            foreground: 'rgb(28,25,23)',
            name: `Centro Verificado: ${centerName}`.slice(0, 96),
          };
          if (logoUrl && validateSafePublicHttpsUrl(logoUrl).valid) {
            bodyPayload.logo = logoUrl;
          }
          const upstream = await fetch(`${redirApiUrl}/qr/add`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${auth.token}`,
            },
            body: JSON.stringify(bodyPayload),
            redirect: 'manual',
            signal: controller.signal,
          });
          if (upstream.ok) {
            const json = (await upstream.json()) as Record<string, unknown>;
            if (isRedirApiSuccess(json)) {
              const candidateUrl = typeof json.link === 'string' ? json.link.trim() : '';
              if (candidateUrl && validateSafePublicHttpsUrl(candidateUrl).valid) {
                externalShortUrl = candidateUrl;
                if (json.id !== undefined && json.id !== null) redirLinkId = String(json.id);
                attachExternalRedirAlias(shortLink.code, candidateUrl, redirLinkId);
                source = 'internal_plus_redir';
              }
            }
          }
        } catch {
          // Internal /r/:code remains 100% live and functional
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
      const barcodeSvg = generateCode128BSvg(shortLink.code);

      res.json({
        center_slug: rawSlug,
        center_name: centerName,
        province: center?.province || null,
        canton: center?.canton || null,
        address_line: center?.address_line || null,
        operating_hours: center?.operating_hours || null,
        target_url: targetUrl,
        short_url: internalShortUrl,
        external_redir_url: externalShortUrl,
        redir_link_id: redirLinkId,
        short_code: shortLink.code,
        scan_count: shortLink.scan_count,
        utm_whatsapp_example: `${internalShortUrl}?utm_source=whatsapp&utm_campaign=ayuda_ecuador`,
        source,
        auth_mode: auth.authMode,
        phase2_excluded: true,
        cached: false,
        qr_svg: qrSvg,
        barcode_svg: barcodeSvg,
      });
    } catch {
      res.status(500).json({ error: 'No se pudo generar el código QR SVG para este centro.' });
    }
  });
}

export function registerRedirRoutes(app: Express): void {
  app.get('/api/v1/redir/status', (_req, res) => {
    res.json(getRedirPageStatus());
  });

  app.post('/api/v1/redir/branded-domain', async (req, res) => {
    const body = req.body ?? {};
    const actor = requireRole(
      req,
      res,
      INTAKE_CURATOR_ROLES,
      'Solo Coordinador o Super Admin puede registrar o validar un dominio de marca en redir.page.'
    );
    if (!actor) return;
    const domain = typeof body.domain === 'string' ? body.domain : '';
    try {
      const outcome = await createBrandedDomainProxy(domain, validateSafeExternalUrlWithDns);
      res.status(outcome.ok ? 200 : 502).json(outcome);
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.post('/api/v1/redir/custom-link', async (req, res) => {
    const body = req.body ?? {};
    const actorRole = resolveActor(req).role;
    const kindRaw = typeof body.kind === 'string' ? body.kind.trim() : 'center';
    if (!UCAN_VALID_SHORT_KINDS.has(kindRaw)) {
      res.status(422).json({
        error: 'Tipo inválido. Permitidos en redir.page: center, donation_lot, source_verification (Fase 1).',
      });
      return;
    }

    const targetKey = typeof body.target_key === 'string' ? body.target_key.trim() : '';
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    const canonicalPath = typeof body.canonical_path === 'string' ? body.canonical_path.trim() : '';
    const customSlug = typeof body.custom_slug === 'string' ? body.custom_slug.trim() : undefined;

    if (!targetKey || !canonicalPath) {
      res.status(422).json({ error: 'target_key y canonical_path son obligatorios.' });
      return;
    }

    try {
      const result = await createCustomRedirLink(
        {
          kind: kindRaw as 'center' | 'donation_lot' | 'source_verification',
          target_key: targetKey,
          label: label || targetKey,
          canonical_path: canonicalPath,
          custom_slug: customSlug,
          actor_role: actorRole,
        },
        req,
        validateSafeExternalUrlWithDns
      );
      res.status(201).json(result);
    } catch (err) {
      const message = (err as Error).message;
      const isPrivacyBlock = /LOPDP|Fase 2|Phase 2/i.test(message);
      res.status(isPrivacyBlock ? 403 : 422).json({ error: message });
    }
  });
}
