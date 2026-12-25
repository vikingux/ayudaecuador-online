import { type Express } from 'express';
import { type A2AResearchSubmission, buildA2AAgentCard, buildA2ARules, listA2AReports, submitA2AReport } from '../a2aProtocol.ts';
import { verifyPaquidermusBearerToken } from '../paquidermusTokensStore.ts';
import { createRateLimiter } from '../rateLimit.ts';
import { validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { resolvePublicOrigin } from '../shortLinksStore.ts';

/** Protocolo entre agentes (A2A). */

// ---------------------------------------------------------------------------
// 9. A2A Verifiable Research Protocol & Agent Card
// ---------------------------------------------------------------------------
const A2A_ALLOWED_CATS = new Set<A2AResearchSubmission['category']>([
  'acopio',
  'albergue',
  'necesidad',
  'organizacion',
  'alerta',
  'via',
]);

export function registerA2ARoutes(app: Express): void {
  app.get(['/.well-known/agent.json', '/api/v1/a2a/agent-card.json'], (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.json(buildA2AAgentCard(origin));
  });

  app.get('/api/v1/a2a/rules.json', (_req, res) => {
    res.json(buildA2ARules());
  });

  app.get('/api/v1/a2a/reports', (_req, res) => {
    const reports = listA2AReports();
    res.json({ count: reports.length, reports });
  });

  app.post('/api/v1/a2a/reports', createRateLimiter('a2a_reports', 20, 60_000), (req, res) => {
    const body = req.body ?? {};
    const tokenApp = verifyPaquidermusBearerToken(req.headers.authorization);
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    const sourceUri = typeof body.source_uri === 'string' ? body.source_uri.trim() : '';

    if (!A2A_ALLOWED_CATS.has(category as A2AResearchSubmission['category'])) {
      res.status(422).json({
        error: 'Categoría no admitida. Categorías válidas: acopio, albergue, necesidad, organizacion, alerta, via. No se aceptan casos Fase 2.',
      });
      return;
    }
    if (!title || !summary) {
      res.status(422).json({ error: 'Los campos title y summary son obligatorios.' });
      return;
    }

    const urlCheck = validateSafePublicHttpsUrl(sourceUri);
    if (!urlCheck.valid) {
      res.status(422).json({ error: `source_uri inválido: ${urlCheck.reason}` });
      return;
    }

    const confidence =
      body.confidence === 'alta' || body.confidence === 'media' || body.confidence === 'baja'
        ? body.confidence
        : 'media';

    const record = submitA2AReport({
      agent_id: tokenApp?.id || (typeof body.agent_id === 'string' ? body.agent_id : 'agente_sin_token'),
      app_name: tokenApp?.name || (typeof body.app_name === 'string' ? body.app_name : 'Envío A2A en cuarentena'),
      category: category as A2AResearchSubmission['category'],
      title,
      summary,
      province: typeof body.province === 'string' && body.province.trim() ? body.province.trim() : 'Por confirmar',
      city: typeof body.city === 'string' ? body.city.trim() : '',
      address_or_ref: typeof body.address_or_ref === 'string' ? body.address_or_ref : null,
      public_contact: typeof body.public_contact === 'string' ? body.public_contact : null,
      source_uri: sourceUri,
      published_at_utc5:
        typeof body.published_at_utc5 === 'string' && body.published_at_utc5.trim()
          ? body.published_at_utc5.trim()
          : new Date().toISOString(),
      confidence,
      needs_verification: Boolean(body.needs_verification),
      verification_note: typeof body.verification_note === 'string' ? body.verification_note : null,
      authenticated_by_token: Boolean(tokenApp && tokenApp.scopes.includes('a2a:research')),
    });
    if (record === 'not_saved') {
      res.status(503).json({ error: 'No se pudo guardar el reporte, así que no se recibió. Vuelve a intentarlo.' });
      return;
    }

    res.status(201).json({
      report: record,
      human_gate: 'Recibido en status=cuarentena_a2a; requiere verificación humana antes de publicar en canales oficiales.',
    });
  });
}
