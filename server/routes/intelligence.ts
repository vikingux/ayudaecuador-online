import { type Express } from 'express';
import crypto from 'node:crypto';
import { FACT_CHECK_VERDICT_LABELS, type IntelligenceFeedEntry } from '../../src/types/sitedeck.ts';
import { requireRole } from '../auth/actor.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { getActiveValidatedEmergencies, isValidEmergencyType, listFactChecks } from '../editorialStore.ts';
import { addRssSource, loadRssSources, type RegisteredRssSource, removeRssSource, rssSourcesStore } from '../rssSourcesStore.ts';
import { validateSafeExternalUrlWithDns, validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { EDITORIAL_ROLES, notSaved } from './common.ts';

/** Noticias que llegan por RSS. */

function stripXmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssItemsSafely(xml: string, maxItems = 4): Array<{ title: string; summary: string; link: string; pubDate: string }> {
  const items: Array<{ title: string; summary: string; link: string; pubDate: string }> = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, maxItems)) {
    const title = stripXmlText((block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const desc = stripXmlText((block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i) || [])[1] || '');
    const link = stripXmlText((block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || '');
    const pubDate = stripXmlText((block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1] || '');
    if (!title) continue;
    const safeLink = validateSafePublicHttpsUrl(link).valid ? link : '';
    items.push({
      title: title.slice(0, 180),
      summary: desc.slice(0, 320),
      link: safeLink,
      pubDate: pubDate.slice(0, 80),
    });
  }
  return items;
}

let rssFeedCache: { fetchedAt: number; liveEntries: IntelligenceFeedEntry[]; sourceChecks: Array<{ id: string; name: string; url: string; source_group: 'publico' | 'privado' | 'verificacion'; status: 'live_rss' | 'unavailable'; items_count: number; builtin: boolean }> } | null = null;

const RSS_CACHE_TTL_MS = 120_000;

export function registerRssSources(app: Express): void {
  loadRssSources((url) => validateSafePublicHttpsUrl(url).valid);
}

export function registerIntelligenceRoutes(app: Express): void {
  app.get('/api/v1/intelligence/rss-sources', (_req, res) => {
    res.json({
      count: rssSourcesStore.length,
      sources: rssSourcesStore,
    });
  });

  app.post('/api/v1/intelligence/rss-sources', async (req, res) => {
    const actor = requireRole(
      req,
      res,
      EDITORIAL_ROLES,
      'Solo periodistas verificados (official_media) o super_admin pueden agregar nuevas fuentes RSS.'
    );
    if (!actor) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const province = typeof req.body?.province === 'string' && req.body.province.trim()
      ? req.body.province.trim().slice(0, 60)
      : 'Ecuador';
    const emergencyType = isValidEmergencyType(req.body?.emergency_type) ? req.body.emergency_type : 'otra';

    if (name.length < 3) {
      res.status(422).json({ error: 'Ingresa un nombre claro para la fuente RSS (mínimo 3 caracteres).' });
      return;
    }
    const safe = await validateSafeExternalUrlWithDns(url);
    if (!safe.valid) {
      res.status(422).json({ error: `Enlace RSS rechazado: ${safe.reason}` });
      return;
    }
    if (rssSourcesStore.some((s) => s.url.toLowerCase() === url.toLowerCase())) {
      res.status(409).json({ error: 'Esta fuente RSS ya está registrada.' });
      return;
    }

    const created: RegisteredRssSource = {
      id: `rss_${crypto.randomBytes(4).toString('hex')}`,
      name,
      url,
      emergency_type: emergencyType,
      province,
      builtin: false,
      added_at: new Date().toISOString(),
      last_status: 'pending',
      last_items_count: 0,
      last_checked_at: null,
    };
    if (!addRssSource(created)) {
      notSaved(res);
      return;
    }
    rssFeedCache = null;
    res.status(201).json({ source: created });
  });

  app.delete('/api/v1/intelligence/rss-sources/:id', (req, res) => {
    const actor = requireRole(
      req,
      res,
      EDITORIAL_ROLES,
      'Solo periodistas verificados (official_media) o super_admin pueden quitar fuentes RSS.'
    );
    if (!actor) return;
    const idx = rssSourcesStore.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Fuente RSS no encontrada.' });
      return;
    }
    if (rssSourcesStore[idx].builtin) {
      res.status(422).json({ error: 'No se puede eliminar la fuente oficial base.' });
      return;
    }
    const removed = removeRssSource(idx);
    if (removed === 'not_saved') {
      notSaved(res);
      return;
    }
    rssFeedCache = null;
    res.json({ removed });
  });

  app.get('/api/v1/intelligence/feeds', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    let liveEntries: IntelligenceFeedEntry[] = [];
    let sourceChecks: Array<{
      id: string;
      name: string;
      url: string;
      source_group: 'publico' | 'privado' | 'verificacion';
      status: 'live_rss' | 'unavailable';
      items_count: number;
      builtin: boolean;
    }> = [];

    if (!forceRefresh && rssFeedCache && Date.now() - rssFeedCache.fetchedAt < RSS_CACHE_TTL_MS) {
      liveEntries = rssFeedCache.liveEntries;
      sourceChecks = rssFeedCache.sourceChecks;
    } else {
      const settled = await Promise.allSettled(
        rssSourcesStore.map(async (src) => {
          const group = src.source_group || 'privado';
          const safe = await validateSafeExternalUrlWithDns(src.url);
          if (!safe.valid) {
            src.last_status = 'unavailable';
            src.last_items_count = 0;
            src.last_checked_at = new Date().toISOString();
            return {
              items: [] as IntelligenceFeedEntry[],
              check: { id: src.id, name: src.name, url: src.url, source_group: group, status: 'unavailable' as const, items_count: 0, builtin: src.builtin },
            };
          }
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);
          try {
            const upstream = await fetch(src.url, {
              headers: {
                Accept: 'application/rss+xml, application/xml, text/xml;q=0.9',
                'User-Agent': 'AyudaEcuadorRSS/1.0 (+https://ayudaecuador.online)',
              },
              redirect: 'manual',
              signal: controller.signal,
            });
            if (!upstream.ok) {
              throw new Error(`HTTP ${upstream.status}`);
            }
            const xml = await upstream.text();
            const parsed = parseRssItemsSafely(xml, 3);
            const items: IntelligenceFeedEntry[] = parsed.map((item, idx) => ({
              id: `live-${src.id}-${idx}`,
              source_name: src.name,
              source_kind: group === 'verificacion' ? 'verificacion_periodistica' : 'rss_oficial',
              source_group: group,
              source_status: 'live_rss',
              emergency_type: src.emergency_type,
              alert_level: 'informativa',
              province: src.province,
              title: item.title,
              summary: item.summary || `Titular obtenido directamente vía RSS de ${src.name}.`,
              url: item.link || src.url,
              published_at: item.pubDate || 'RSS en vivo',
            }));
            const status = parsed.length > 0 ? ('live_rss' as const) : ('unavailable' as const);
            src.last_status = status;
            src.last_items_count = parsed.length;
            src.last_checked_at = new Date().toISOString();
            return {
              items,
              check: { id: src.id, name: src.name, url: src.url, source_group: group, status, items_count: parsed.length, builtin: src.builtin },
            };
          } catch {
            src.last_status = 'unavailable';
            src.last_items_count = 0;
            src.last_checked_at = new Date().toISOString();
            return {
              items: [] as IntelligenceFeedEntry[],
              check: { id: src.id, name: src.name, url: src.url, source_group: group, status: 'unavailable' as const, items_count: 0, builtin: src.builtin },
            };
          } finally {
            clearTimeout(timeout);
          }
        })
      );

      const nextLive: IntelligenceFeedEntry[] = [];
      const nextChecks: typeof sourceChecks = [];
      for (const r of settled) {
        if (r.status === 'fulfilled') {
          nextLive.push(...r.value.items);
          nextChecks.push(r.value.check);
        }
      }
      // Order RSS entries: public official institutions first, then verification, then private media
      const groupRank = (g?: string) => (g === 'publico' ? 0 : g === 'verificacion' ? 1 : 2);
      nextLive.sort((a, b) => groupRank(a.source_group) - groupRank(b.source_group));
      liveEntries = nextLive;
      sourceChecks = nextChecks;
      rssFeedCache = { fetchedAt: Date.now(), liveEntries, sourceChecks };
    }

    // Strictly combine ONLY real live RSS items + validated registered emergencies + published journalist fact-checks
    const validatedEmergencies = getActiveValidatedEmergencies();
    const emergencyEntries: IntelligenceFeedEntry[] = validatedEmergencies.map((em) => ({
      id: em.id,
      source_name: `${em.issuing_org} · ${em.code}`,
      source_kind: 'emergencia_validada',
      source_status: 'validated_registry',
      emergency_type: em.category,
      alert_level: em.alert_level,
      province: em.provinces[0] || 'Nacional',
      title: em.title,
      summary: em.summary,
      url: em.sources[0]?.url || '',
      published_at: em.event_date,
    }));

    const factCheckEntries: IntelligenceFeedEntry[] = listFactChecks()
      .filter((fc) => fc.verdict !== 'en_revision')
      .slice(0, 6)
      .map((fc) => ({
        id: fc.id,
        source_name: `Verificación · ${fc.folio}`,
        source_kind: 'verificacion_periodistica',
        source_status: 'validated_registry',
        emergency_type: 'otra',
        alert_level: fc.verdict === 'falso_manipulado' ? 'roja' : fc.verdict === 'fuera_de_contexto' ? 'naranja' : 'informativa',
        province: fc.province || 'Nacional',
        title: `[${FACT_CHECK_VERDICT_LABELS[fc.verdict]}] ${fc.headline}`,
        summary: fc.explanation || fc.claim_summary,
        url: fc.reference_sources[0]?.url || fc.source_url || '',
        published_at: fc.published_at ? fc.published_at.slice(0, 10) : fc.created_at.slice(0, 10),
        verdict: fc.verdict,
      }));

    const criticalCount = PUBLIC_ALL_CENTERS.reduce(
      (sum, c) => sum + c.needs.filter((n) => n.urgency === 'critica' || n.urgency === 'alta').length,
      0
    );

    res.json({
      updated_at: new Date().toISOString(),
      live_rss_count: liveEntries.length,
      validated_emergencies_count: validatedEmergencies.length,
      fact_checks_count: factCheckEntries.length,
      source_checks: sourceChecks,
      emergencies: validatedEmergencies,
      outbound_rss: [
        { id: 'all', label: 'Todo el flujo', url: '/api/v1/feeds/all.rss' },
        { id: 'emergencies', label: 'Emergencias validadas', url: '/api/v1/feeds/emergencies.rss' },
        { id: 'factcheck', label: 'Verificaciones', url: '/api/v1/feeds/factcheck.rss' },
        { id: 'needs', label: 'Necesidades críticas', url: '/api/v1/feeds/needs.rss' },
      ],
      lnd_summary: {
        feed_url: '/api/v1/public/centers.lnd',
        verified_centers: PUBLIC_ALL_CENTERS.length,
        critical_needs: criticalCount,
        emergency_types_tracked: validatedEmergencies.length,
      },
      entries: [...emergencyEntries, ...factCheckEntries, ...liveEntries],
    });
  });
}
