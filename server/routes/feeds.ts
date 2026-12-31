import { type Express } from 'express';
import { FACT_CHECK_VERDICT_LABELS } from '../../src/types/sitedeck.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { getActiveValidatedEmergencies, listFactChecks } from '../editorialStore.ts';
import { CENTERS_CONFIRMED_AT } from '../elNino2026Seed.ts';
import { resolvePublicOrigin } from '../shortLinksStore.ts';
import { MAX_ATTACHMENT_BYTES } from './common.ts';

/** Canales RSS que publica la app y manifiesto de sincronización. */

function escapeXml(raw: string): string {
  return raw
    // XML no admite caracteres de control: uno solo rompe todo el canal
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toRfc822(value?: string | null): string {
  if (!value) return new Date().toUTCString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date().toUTCString() : parsed.toUTCString();
}

interface OutboundRssItem {
  guid: string;
  title: string;
  description: string;
  link: string;
  pubDate: string;
  category: string;
}

function buildRssXml(meta: {
  title: string;
  link: string;
  description: string;
  selfUrl: string;
  items: OutboundRssItem[];
}): string {
  const itemsXml = meta.items
    .map(
      (item) => `    <item>
      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <description>${escapeXml(item.description)}</description>
      <category>${escapeXml(item.category)}</category>
      <pubDate>${escapeXml(toRfc822(item.pubDate))}</pubDate>
    </item>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(meta.title)}</title>
    <link>${escapeXml(meta.link)}</link>
    <description>${escapeXml(meta.description)}</description>
    <language>es-ec</language>
    <lastBuildDate>${escapeXml(new Date().toUTCString())}</lastBuildDate>
    <atom:link href="${escapeXml(meta.selfUrl)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>`;
}

// Outbound RSS 2.0 public feeds (strictly zero PII, never Phase 2)

function buildEmergencyRssItems(origin: string): OutboundRssItem[] {
  return getActiveValidatedEmergencies().map((em) => ({
    guid: `ayudaec-emg-${em.code}`,
    title: `[${em.alert_level.toUpperCase()}] ${em.title} (${em.provinces.join(', ')})`,
    description: `${em.summary} | Fuente: ${em.issuing_org} | Código: ${em.code}`,
    link: em.sources[0]?.url || `${origin}/`,
    pubDate: em.updated_at || em.created_at,
    category: `emergencia/${em.category}`,
  }));
}

function buildFactCheckRssItems(origin: string): OutboundRssItem[] {
  return listFactChecks()
    .filter((fc) => fc.verdict !== 'en_revision')
    .map((fc) => ({
      guid: `ayudaec-fc-${fc.folio}`,
      title: `[${FACT_CHECK_VERDICT_LABELS[fc.verdict]}] ${fc.headline}`,
      description: `${fc.explanation || fc.claim_summary} | Plataforma: ${fc.platform} | Provincia: ${fc.province} | SHA-256: ${fc.content_sha256.slice(0, 16)}...`,
      link: fc.reference_sources[0]?.url || fc.source_url || `${origin}/`,
      pubDate: fc.published_at || fc.updated_at,
      category: `verificacion/${fc.verdict}`,
    }));
}

function buildNeedsRssItems(origin: string): OutboundRssItem[] {
  const items: OutboundRssItem[] = [];
  for (const center of PUBLIC_ALL_CENTERS) {
    if (center.operational_status === 'cerrado_temporal') continue;
    for (const need of center.needs) {
      if (need.urgency !== 'critica' && need.urgency !== 'alta') continue;
      items.push({
        guid: `ayudaec-need-${center.slug}-${need.category}-${need.item_name}`,
        title: `[${need.urgency.toUpperCase()}] ${need.item_name} — ${center.name} (${center.province})`,
        description: `Centro verificado en ${center.canton}, ${center.province}. Cantidad requerida: ${need.quantity_needed}. Categoría: ${need.category}. Confirmado: ${center.last_confirmed_at || CENTERS_CONFIRMED_AT}.`,
        link: center.official_source_url || `${origin}/#centro-${center.slug}`,
        pubDate: center.last_confirmed_at || CENTERS_CONFIRMED_AT,
        category: `necesidad/${need.category}`,
      });
    }
  }
  return items;
}

export function registerFeedRoutes(app: Express): void {
  app.get('/api/v1/feeds/emergencies.rss', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.send(
      buildRssXml({
        title: 'ayudaecuador.online — Emergencias validadas',
        link: origin,
        description: 'Emergencias activas o en monitoreo en Ecuador respaldadas con fuente HTTPS verificable.',
        selfUrl: `${origin}/api/v1/feeds/emergencies.rss`,
        items: buildEmergencyRssItems(origin),
      })
    );
  });

  app.get('/api/v1/feeds/factcheck.rss', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.send(
      buildRssXml({
        title: 'ayudaecuador.online — Verificaciones y desmentidos',
        link: origin,
        description: 'Veredictos periodísticos publicados contra desinformación en emergencias (sin PII).',
        selfUrl: `${origin}/api/v1/feeds/factcheck.rss`,
        items: buildFactCheckRssItems(origin),
      })
    );
  });

  app.get('/api/v1/feeds/needs.rss', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.send(
      buildRssXml({
        title: 'ayudaecuador.online — Necesidades críticas verificadas',
        link: origin,
        description: 'Insumos urgentes solicitados por centros de acopio verificados en Ecuador.',
        selfUrl: `${origin}/api/v1/feeds/needs.rss`,
        items: buildNeedsRssItems(origin),
      })
    );
  });

  app.get('/api/v1/feeds/all.rss', (req, res) => {
    const origin = resolvePublicOrigin(req);
    const combined = [
      ...buildEmergencyRssItems(origin),
      ...buildFactCheckRssItems(origin),
      ...buildNeedsRssItems(origin),
    ];
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.send(
      buildRssXml({
        title: 'ayudaecuador.online — Flujo humanitario abierto',
        link: origin,
        description: 'Feed unificado sin PII: emergencias validadas, verificaciones periodísticas y urgencias críticas.',
        selfUrl: `${origin}/api/v1/feeds/all.rss`,
        items: combined,
      })
    );
  });

  // Machine-readable Offline Sync & Integration Manifest
  app.get('/api/v1/sync/manifest.json', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.json({
      platform: 'ayudaecuador.online',
      version: '2026.2',
      contribution_of: 'https://entusideas.com',
      license: 'LicenseRef-MITNC-1.0',
      license_url: 'https://github.com/the-shop/mitnc',
      spec_url: `${origin}/docs/ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md`,
      timezone: 'America/Guayaquil',
      offline_sync: {
        client_storage: ['IndexedDB', 'SQLite/SQLCipher'],
        idempotency_header: 'Idempotency-Key (UUIDv7)',
        conflict_policy: {
          editorial_verdicts: 'server_wins',
          emergencies_status: 'server_wins',
          field_evidence: 'append_only',
          donation_tracking: 'monotonic_forward',
        },
        allowed_evidence_mimes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain'],
        max_evidence_bytes: MAX_ATTACHMENT_BYTES,
        strip_exif_on_client: true,
      },
      rss_feeds: {
        all: `${origin}/api/v1/feeds/all.rss`,
        emergencies: `${origin}/api/v1/feeds/emergencies.rss`,
        factcheck: `${origin}/api/v1/feeds/factcheck.rss`,
        needs: `${origin}/api/v1/feeds/needs.rss`,
        manage_sources: `${origin}/api/v1/intelligence/rss-sources`,
      },
      provision_channels: {
        openapi: `${origin}/api/v1/openapi.json`,
        agent_playbook: `${origin}/api/v1/agent-playbook.json`,
        geojson: `${origin}/api/v1/public/centers.geojson`,
        landdy_lnd: `${origin}/api/v1/public/centers.lnd`,
        odbc_strategy: 'read_only_views_over_wireguard_or_ssh_tunnel_never_public_db_port',
        file_imports: ['csv', 'xlsx', 'geojson', 'lnd', 'cap-xml'],
      },
      companion_services: {
        apprise_api_url: process.env.APPRISE_API_URL?.trim() || null,
        authentik_issuer_url: process.env.AUTHENTIK_ISSUER_URL?.trim() || null,
        paquidermus_url: process.env.PAQUIDERMUS_BASE_URL?.trim() || null,
        datos_abiertos_url: 'https://www.datosabiertos.gob.ec/dataset/',
      },
      isolation_notice: 'Phase 2 (reunification of persons and pets) is strictly excluded from RSS, ODBC, Apprise, redir.page, and Paquidermus.',
    });
  });
}
