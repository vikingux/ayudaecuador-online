import { type Express } from 'express';
import crypto from 'node:crypto';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { getActiveValidatedEmergencies } from '../editorialStore.ts';
import { EL_NINO_2026_CUTOFF, PUBLIC_EL_NINO_RECORDS } from '../elNino2026Seed.ts';
import { extractCleanDocument } from '../fastExtract.ts';
import { buildActivitiesAttributionCsv, buildAlertsJsonFeed, buildCentersCsv, buildFeedsManifest } from '../flatFileFeeds.ts';
import { searchInProcess } from '../inProcessIndex.ts';
import { buildOfflinePackLnd } from '../lndPack.ts';
import { validateSafeExternalUrlWithDns, validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { resolvePublicOrigin } from '../shortLinksStore.ts';
import { getVolunteerSummaryStats, listPublicActivities } from '../volunteersStore.ts';
import { publicFactChecks, publicSources } from './common.ts';

/** Lectura de notas, búsqueda y datos abiertos. */

// Pure TypeScript fast HTML/text extractor (zero-browser, SSRF-guarded, auto-redacts PII)
/** Lee solo el comienzo: una página enorme no debe llenar la memoria. */
async function readBounded(upstream: globalThis.Response, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of upstream.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= maxBytes) break;
  }
  return Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8');
}

export function registerOpenDataRoutes(app: Express): void {
  app.post('/api/v1/extract/clean', async (req, res) => {
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';

    if (!rawContent && !rawUrl) {
      res.status(422).json({ error: 'Pega texto/HTML público o proporciona una URL HTTPS válida.' });
      return;
    }

    let sourceToExtract = rawContent;
    let fetchedUrl: string | null = rawUrl || null;

    if (!sourceToExtract && rawUrl) {
      const safeCheck = await validateSafeExternalUrlWithDns(rawUrl);
      if (!safeCheck.valid) {
        res.status(422).json({ error: safeCheck.reason });
        return;
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const upstream = await fetch(rawUrl, {
          headers: {
            Accept: 'text/html,text/plain,application/xhtml+xml;q=0.9',
            'User-Agent': 'ayudaecuador.online/1.0 (civic verification extractor)',
          },
          redirect: 'manual',
          signal: controller.signal,
        });
        if (!upstream.ok || upstream.status >= 300) {
          res.status(502).json({
            error: 'No se pudo leer esa URL directamente (bloqueo o redirección). Puedes copiar y pegar el texto público abajo.',
          });
          return;
        }
        const ctype = (upstream.headers.get('content-type') || '').toLowerCase();
        if (!ctype.includes('text/') && !ctype.includes('html') && !ctype.includes('xml')) {
          res.status(415).json({ error: 'Solo se admiten páginas HTML o texto plano.' });
          return;
        }
        sourceToExtract = (await readBounded(upstream, 1_000_000)).slice(0, 120_000);
        fetchedUrl = rawUrl;
      } catch {
        res.status(502).json({
          error: 'El sitio remoto no respondió a tiempo. Pega el contenido HTML o texto directamente para extraerlo en local.',
        });
        return;
      } finally {
        clearTimeout(timeout);
      }
    }

    const extracted = extractCleanDocument(sourceToExtract, fetchedUrl);
    res.json({
      extracted,
      quarantine_required: true,
      note: 'Extracción limpia completada en memoria. Todo dato personal sensible fue redactado automáticamente; nunca se publica sin revisión humana.',
    });
  });

  // Zero-daemon in-process search index with Ecuadorian humanitarian ontology expansion
  app.get('/api/v1/search/semantic', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
    const province = typeof req.query.province === 'string' ? req.query.province.trim() : undefined;
    const limit = Number(req.query.limit) || 18;
    const result = searchInProcess(
      q,
      {
        centers: PUBLIC_ALL_CENTERS,
        sources: publicSources(),
        activities: listPublicActivities({ status: 'verificado' }),
      },
      { limit, province }
    );
    res.json(result);
  });

  // Open flat-file feeds (RFC 4180 formula-safe CSV, JSON Feed 1.1 & SHA-256 diff manifest)
  app.get('/api/v1/public/centers.csv', (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ayudaecuador-centros-verificados.csv"');
    res.send(buildCentersCsv(PUBLIC_ALL_CENTERS));
  });

  app.get('/api/v1/public/activities.csv', (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ayudaecuador-bitacora-firmada.csv"');
    res.send(buildActivitiesAttributionCsv(listPublicActivities({ status: 'verificado' })));
  });

  app.get('/api/v1/public/alerts.json', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.setHeader('Content-Type', 'application/feed+json; charset=utf-8');
    res.json(buildAlertsJsonFeed(origin, PUBLIC_ALL_CENTERS, publicSources(), listPublicActivities({ status: 'verificado' })));
  });

  app.get('/api/v1/public/feeds-manifest.json', (req, res) => {
    const origin = resolvePublicOrigin(req);
    const sources = publicSources();
    const activities = listPublicActivities({ status: 'verificado' });
    const centersCsv = buildCentersCsv(PUBLIC_ALL_CENTERS);
    const activitiesCsv = buildActivitiesAttributionCsv(activities);
    const alertsJson = JSON.stringify(buildAlertsJsonFeed(origin, PUBLIC_ALL_CENTERS, sources, activities));
    res.json(
      buildFeedsManifest(
        origin,
        centersCsv,
        activitiesCsv,
        alertsJson,
        PUBLIC_ALL_CENTERS.length,
        sources.length,
        activities.length
      )
    );
  });

  // Safe official proxy to Datos Abiertos Ecuador CKAN API (never fabricates datasets)
  app.get('/api/v1/datos-abiertos/search', async (req, res) => {
    // Al recortar, un emoji puede quedar por la mitad y ya no se puede poner en una dirección
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120).replace(/[\uD800-\uDFFF]/gu, '') : 'emergencia';
    const q = rawQuery || 'emergencia';
    const officialPortalUrl = `https://www.datosabiertos.gob.ec/dataset/?q=${encodeURIComponent(q)}`;
    const ckanUrl = `https://www.datosabiertos.gob.ec/api/3/action/package_search?q=${encodeURIComponent(q)}&rows=8`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const upstream = await fetch(ckanUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ayudaecuador.online/1.0 (civic open data viewer)',
        },
        redirect: 'manual',
        signal: controller.signal,
      });
      const contentType = upstream.headers.get('content-type') || '';
      if (!upstream.ok || !contentType.includes('application/json')) {
        res.json({
          source: 'datosabiertos.gob.ec',
          status: 'blocked_by_upstream',
          query: q,
          official_search_url: officialPortalUrl,
          datasets: [],
          message: 'El portal estatal restringió la consulta automatizada desde este servidor. Abre la búsqueda oficial directa para descargar los archivos.',
        });
        return;
      }

      const payload = (await upstream.json()) as {
        success?: boolean;
        result?: {
          count?: number;
          results?: Array<{
            id?: string;
            name?: string;
            title?: string;
            notes?: string;
            metadata_modified?: string;
            organization?: { title?: string };
            resources?: Array<{ name?: string; format?: string; url?: string }>;
          }>;
        };
      };

      const datasets = (payload.result?.results || []).map((ds) => ({
        id: ds.id || ds.name || '',
        title: ds.title || ds.name || 'Conjunto de datos',
        summary: (ds.notes || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260),
        organization: ds.organization?.title || 'Institución pública',
        updated_at: ds.metadata_modified ? ds.metadata_modified.slice(0, 10) : '',
        url: ds.name ? `https://www.datosabiertos.gob.ec/dataset/${encodeURIComponent(ds.name)}` : officialPortalUrl,
        formats: Array.from(
          new Set(
            (ds.resources || [])
              .map((r) => (r.format || '').toUpperCase().trim())
              .filter(Boolean)
          )
        ).slice(0, 5),
        resources: (ds.resources || [])
          .filter((r) => r.url && validateSafePublicHttpsUrl(r.url).valid)
          .slice(0, 3)
          .map((r) => ({
            name: r.name || 'Recurso',
            format: (r.format || 'WEB').toUpperCase(),
            url: r.url as string,
          })),
      }));

      res.json({
        source: 'datosabiertos.gob.ec',
        status: 'live_ckan',
        total_found: payload.result?.count ?? datasets.length,
        query: q,
        official_search_url: officialPortalUrl,
        datasets,
      });
    } catch {
      res.json({
        source: 'datosabiertos.gob.ec',
        status: 'unavailable',
        query: q,
        official_search_url: officialPortalUrl,
        datasets: [],
        message: 'No se pudo conectar con Datos Abiertos Ecuador en este momento. Usa el enlace oficial directo.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  // Single self-contained LANDDY .lnd 1.1 pack for online + offline search & viewing
  app.get('/api/v1/public/offline-pack.lnd', (_req, res) => {
    const output = buildOfflinePackLnd({
      centers: PUBLIC_ALL_CENTERS,
      emergencies: getActiveValidatedEmergencies(),
      elNinoRecords: PUBLIC_EL_NINO_RECORDS,
      factChecks: publicFactChecks(),
      volunteerStats: getVolunteerSummaryStats(),
      cutoff: EL_NINO_2026_CUTOFF,
    });
    const fullSha = crypto.createHash('sha256').update(output, 'utf8').digest('hex');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.setHeader('X-AyudaEC-SHA256', fullSha);
    res.send(output);
  });
}
