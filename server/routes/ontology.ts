import { GoogleGenAI } from '@google/genai';
import { type Express } from 'express';
import { checkAiBudget, getAiBudgetSnapshot, recordAiCallUsed } from '../aiBudgetGate.ts';
import {
  type AtlasPublicItem,
  getAtlasObject,
  getAtlasOntologyDocument,
  listAtlasLinks,
  listAtlasObjects,
  listAtlasSyncRuns,
  loadAtlasObjectSet,
} from '../atlasLocal.ts';
import { requireCurator, requireOntologyAdmin } from '../auth/actor.ts';
import { isTeam } from '../auth/routeGuards.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import {
  type AllowedMcpTool,
  AUTO_ONTOLOGY_ALLOWED_TOOLS,
  getExternalConnectorsStatus,
  queryAutoOntologyMcp,
  syncGraphToAtlas,
} from '../externalGraphClients.ts';
import { getGeminiClient } from '../geminiClient.ts';
import { verifyOntologyEdgesAgainstData } from '../graphVerify.ts';
import { getPublicIntakeForFeeds, listIntakeItems, previewIntakeTransitionImpact } from '../intakeStore.ts';
import {
  addOntologyEdge,
  ALLOWED_RELATIONS,
  confirmOntologyEdgeByHuman,
  deleteOntologyEdge,
  exportOntologyJson,
  exportOntologyMermaid,
  getCandidateTypes,
  listEntityTypes,
  listOntologyEdges,
  listOntologyVersions,
  type OntologyEntityTypeDef,
  type OntologyRelation,
  publishOntologyCandidate,
  upsertEntityType,
} from '../ontologyRegistry.ts';
import { validateSafeExternalUrlWithDns } from '../safeUrls.ts';
import { notSaved } from './common.ts';

/** Tipos de datos, conexiones y Atlas. */

// ---------------------------------------------------------------------------
// 13. Adaptive Ontology, Configurable Operational Types, Impact Graph,
//     auto-ontology-mcp (allow-listed read tools) & Atlas External Connector
// ---------------------------------------------------------------------------
function toAtlasPublicItems(): AtlasPublicItem[] {
  return getPublicIntakeForFeeds().map((i) => ({
    code: i.code,
    category: i.category,
    title: i.title,
    province: i.province,
    city: i.city,
    address_or_ref: i.address_or_ref,
    alternate_route: i.alternate_route,
    operational_status: i.operational_status,
    verification_tier: i.verification_tier,
    last_confirmed_at: i.last_confirmed_at,
    flow: i.flow,
  }));
}

// Dynamic cross-ontology report aggregation (Fase 1 only, zero PII, zero Fase 2)
function buildOntologyReportSummary() {
  const types = listEntityTypes();
  const edges = listOntologyEdges();
  const { items } = listIntakeItems({ include_discarded: false });

  const byType = types.map((t) => {
    const matching = items.filter((it) => it.category === t.id);
    const stateCounts: Record<string, number> = {};
    for (const s of t.states) stateCounts[s.id] = 0;
    let staleCount = 0;
    let criticalCount = 0;
    const provCounts: Record<string, number> = {};

    for (const it of matching) {
      stateCounts[it.operational_status] = (stateCounts[it.operational_status] || 0) + 1;
      if (it.is_stale) staleCount += 1;
      const stDef = t.states.find((s) => s.id === it.operational_status);
      if (stDef?.tone === 'critical') criticalCount += 1;
      const prov = it.province || 'Por confirmar';
      provCounts[prov] = (provCounts[prov] || 0) + 1;
    }

    return {
      id: t.id,
      label: t.label,
      flow: t.flow,
      default_severity: t.default_severity,
      default_ttl_hours: t.default_ttl_hours,
      is_builtin: t.is_builtin,
      total: matching.length,
      stale_count: staleCount,
      critical_count: criticalCount,
      states: t.states.map((s) => ({
        id: s.id,
        label: s.label,
        tone: s.tone,
        count: stateCounts[s.id] || 0,
      })),
      provinces: Object.entries(provCounts)
        .map(([province, count]) => ({ province, count }))
        .sort((a, b) => b.count - a.count),
    };
  });

  // Cross-province matrix unifying intake items + verified official centers
  const provinceMap = new Map<
    string,
    { province: string; intake_total: number; verified_centers: number; critical_items: number; stale_items: number; linked_edges: number; by_type: Record<string, number> }
  >();
  const ensureProv = (prov: string) => {
    const key = (prov || 'Por confirmar').trim() || 'Por confirmar';
    let entry = provinceMap.get(key);
    if (!entry) {
      entry = { province: key, intake_total: 0, verified_centers: 0, critical_items: 0, stale_items: 0, linked_edges: 0, by_type: {} };
      provinceMap.set(key, entry);
    }
    return entry;
  };

  for (const it of items) {
    const p = ensureProv(it.province);
    p.intake_total += 1;
    p.by_type[it.category] = (p.by_type[it.category] || 0) + 1;
    if (it.is_stale) p.stale_items += 1;
    const tDef = types.find((t) => t.id === it.category);
    const stDef = tDef?.states.find((s) => s.id === it.operational_status);
    if (stDef?.tone === 'critical') p.critical_items += 1;
  }

  for (const c of PUBLIC_ALL_CENTERS) {
    const p = ensureProv(c.province);
    p.verified_centers += 1;
  }

  const codeToProv = new Map<string, string>();
  for (const it of items) codeToProv.set(it.code, it.province || 'Por confirmar');
  for (const ed of edges) {
    const prov = codeToProv.get(ed.from_code) || codeToProv.get(ed.to_code);
    if (prov) ensureProv(prov).linked_edges += 1;
  }

  const provinces = Array.from(provinceMap.values()).sort(
    (a, b) => b.critical_items - a.critical_items || (b.intake_total + b.verified_centers) - (a.intake_total + a.verified_centers)
  );

  const edgeByRelation: Record<string, number> = {};
  for (const ed of edges) {
    edgeByRelation[ed.relation] = (edgeByRelation[ed.relation] || 0) + 1;
  }

  return {
    generated_at: new Date().toISOString(),
    phase2_excluded: true,
    totals: {
      entity_types: types.length,
      custom_types: types.filter((t) => !t.is_builtin).length,
      intake_items: items.length,
      verified_centers: PUBLIC_ALL_CENTERS.length,
      edges: edges.length,
      stale_items: items.filter((i) => i.is_stale).length,
      critical_items: byType.reduce((sum, t) => sum + t.critical_count, 0),
    },
    by_type: byType,
    provinces,
    edge_by_relation: edgeByRelation,
    ai_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}

export function registerOntologyRoutes(app: Express): void {
  app.get('/api/v1/ontology/schema', (_req, res) => {
    const items = listIntakeItems({ include_discarded: true }).items;
    const verification = verifyOntologyEdgesAgainstData(items);
    res.json({
      types: listEntityTypes(),
      candidate_types: getCandidateTypes(),
      versions: listOntologyVersions(),
      edges: listOntologyEdges(),
      relations: Array.from(ALLOWED_RELATIONS),
      connectors: getExternalConnectorsStatus(),
      verification,
    });
  });

  app.get('/api/v1/ontology/versions', (_req, res) => {
    res.json(listOntologyVersions());
  });

  app.post('/api/v1/ontology/versions/publish', (req, res) => {
    if (!requireOntologyAdmin(req, res)) return;
    const published = publishOntologyCandidate();
    if (published === 'not_saved') {
      notSaved(res);
      return;
    }
    res.json({
      idempotent: published.idempotent,
      version: published.version.version,
      content_hash: published.version.content_hash,
      types: listEntityTypes(),
      versions: listOntologyVersions(),
    });
  });

  app.get('/api/v1/ontology/export.json', (_req, res) => {
    res.json(exportOntologyJson());
  });

  app.get('/api/v1/ontology/graph.mmd', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(exportOntologyMermaid());
  });

  app.post('/api/v1/ontology/types', (req, res) => {
    if (!requireOntologyAdmin(req, res)) return;
    const body = req.body ?? {};
    try {
      const saved = upsertEntityType(body as OntologyEntityTypeDef);
      if (saved === 'not_saved') {
        notSaved(res);
        return;
      }
      res.status(201).json({
        type: saved,
        candidate: true,
        types: listEntityTypes(),
        candidate_types: getCandidateTypes(),
        versions: listOntologyVersions(),
      });
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.post('/api/v1/ontology/edges', (req, res) => {
    if (!requireCurator(req, res)) return;
    const body = req.body ?? {};
    try {
      const edge = addOntologyEdge({
        from_code: String(body.from_code || ''),
        to_code: String(body.to_code || ''),
        relation: String(body.relation || 'conecta_a') as OntologyRelation,
        source: 'curador',
        verified_by_human: true,
        note: typeof body.note === 'string' ? body.note : null,
      });
      if (edge === 'not_saved') {
        notSaved(res);
        return;
      }
      res.status(201).json({ edge, edges: listOntologyEdges() });
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.post('/api/v1/ontology/edges/:edgeId/verify', (req, res) => {
    if (!requireCurator(req, res)) return;
    try {
      const edge = confirmOntologyEdgeByHuman(req.params.edgeId);
      if (!edge) {
        res.status(404).json({ error: 'Relación no encontrada.' });
        return;
      }
      if (edge === 'not_saved') {
        notSaved(res);
        return;
      }
      res.json({ edge, edges: listOntologyEdges() });
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/v1/ontology/edges/:edgeId', (req, res) => {
    if (!requireCurator(req, res)) return;
    const removed = deleteOntologyEdge(req.params.edgeId);
    if (removed === 'not_saved') {
      notSaved(res);
      return;
    }
    if (!removed) {
      res.status(404).json({ error: 'Relación no encontrada.' });
      return;
    }
    res.json({ deleted: true, edges: listOntologyEdges() });
  });

  app.post('/api/v1/ontology/impact-preview', (req, res) => {
    const itemId = typeof req.body?.item_id === 'string' ? req.body.item_id.trim() : '';
    const targetState = typeof req.body?.target_state === 'string' ? req.body.target_state.trim() : '';
    if (!itemId || !targetState) {
      res.status(422).json({ error: 'item_id y target_state son obligatorios.' });
      return;
    }
    const preview = previewIntakeTransitionImpact(itemId, targetState);
    if (!preview) {
      res.status(404).json({ error: 'Registro no encontrado.' });
      return;
    }
    res.json({ impact_preview: preview });
  });

  app.get('/api/v1/ontology/mcp/status', (_req, res) => {
    res.json(getExternalConnectorsStatus().auto_ontology_mcp);
  });

  app.post('/api/v1/ontology/mcp/query', async (req, res) => {
    const toolRaw = typeof req.body?.tool === 'string' ? req.body.tool.trim() : 'search_terms';
    if (!AUTO_ONTOLOGY_ALLOWED_TOOLS.has(toolRaw as AllowedMcpTool)) {
      res.status(422).json({
        error: `Herramienta MCP no permitida. Permitidas: ${Array.from(AUTO_ONTOLOGY_ALLOWED_TOOLS).join(', ')}.`,
      });
      return;
    }
    const args = req.body?.arguments && typeof req.body.arguments === 'object'
      ? (req.body.arguments as Record<string, unknown>)
      : {};
    try {
      const out = await queryAutoOntologyMcp(toolRaw as AllowedMcpTool, args, validateSafeExternalUrlWithDns, isTeam(req));
      res.json(out);
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.get('/api/v1/ontology/atlas/status', (_req, res) => {
    res.json(getExternalConnectorsStatus().atlas);
  });

  app.post('/api/v1/ontology/atlas/sync', async (req, res) => {
    if (!requireCurator(req, res)) return;
    const publicItems = getPublicIntakeForFeeds();
    const result = await syncGraphToAtlas(publicItems, validateSafeExternalUrlWithDns);
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.get('/api/v1/atlas/ontology', (_req, res) => {
    res.json(getAtlasOntologyDocument());
  });

  app.get('/api/v1/atlas/objects/:type', (req, res) => {
    const listed = listAtlasObjects(req.params.type, req.query as Record<string, unknown>, toAtlasPublicItems());
    if ('error' in listed) {
      res.status(422).json(listed);
      return;
    }
    res.json({ ...listed, phase2_excluded: true, source: 'atlas_local' });
  });

  app.get('/api/v1/atlas/objects/:type/:id', (req, res) => {
    const obj = getAtlasObject(req.params.type, req.params.id, toAtlasPublicItems());
    if (!obj) {
      res.status(404).json({ error: 'Objeto Atlas no encontrado o no publicado.' });
      return;
    }
    res.json({ object: obj, phase2_excluded: true });
  });

  app.get('/api/v1/atlas/objects/:type/:id/links/:linkName', (req, res) => {
    const linked = listAtlasLinks(req.params.type, req.params.id, req.params.linkName, toAtlasPublicItems());
    if ('error' in linked) {
      res.status(linked.status).json({ error: linked.error });
      return;
    }
    res.json({ ...linked, phase2_excluded: true });
  });

  app.get('/api/v1/atlas/links/:name', (req, res) => {
    const approved = toAtlasPublicItems();
    const type = typeof req.query.type === 'string' ? req.query.type : 'Centro';
    const id = typeof req.query.id === 'string' ? req.query.id : '';
    if (!id) {
      res.status(422).json({ error: 'Indica ?id=CODIGO del objeto origen.' });
      return;
    }
    const linked = listAtlasLinks(type, id, req.params.name, approved);
    if ('error' in linked) {
      res.status(linked.status).json({ error: linked.error });
      return;
    }
    res.json({ ...linked, phase2_excluded: true });
  });

  app.post('/api/v1/atlas/objectSets/load', (req, res) => {
    const loaded = loadAtlasObjectSet(req.body ?? {}, toAtlasPublicItems());
    res.json({ ...loaded, phase2_excluded: true, source: 'atlas_local' });
  });

  app.get('/api/v1/atlas/sync-runs', (_req, res) => {
    res.json({ runs: listAtlasSyncRuns(), phase2_excluded: true });
  });

  app.get('/api/v1/ontology/reports/summary', (_req, res) => {
    res.json(buildOntologyReportSummary());
  });

  app.post('/api/v1/ontology/reports/ai-plan', async (req, res) => {
    const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim().slice(0, 400) : '';
    const summary = buildOntologyReportSummary();

    const budget = checkAiBudget('medio');
    if (!budget.allowed) {
      res.status(429).json({
        error: `Cuota IA alcanzada temporalmente (${budget.reason}). La vista determinista sigue operativa.`,
        ai_budget: getAiBudgetSnapshot(),
      });
      return;
    }

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch {
      res.status(503).json({
        error: 'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets o .env para activar la autogestión IA.',
      });
      return;
    }

    const startedAt = Date.now();
    try {
      recordAiCallUsed();
      const compactContext = {
        totals: summary.totals,
        types: summary.by_type.map((t) => ({
          id: t.id,
          label: t.label,
          flow: t.flow,
          severity: t.default_severity,
          total: t.total,
          critical: t.critical_count,
          stale: t.stale_count,
          states: t.states.filter((s) => s.count > 0).map((s) => `${s.id}:${s.count}`),
        })),
        top_provinces: summary.provinces.slice(0, 10).map((p) => ({
          province: p.province,
          intake: p.intake_total,
          verified_centers: p.verified_centers,
          critical: p.critical_items,
          stale: p.stale_items,
          edges: p.linked_edges,
        })),
        edge_by_relation: summary.edge_by_relation,
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'Eres el planificador operativo de reportes de ayudaecuador.online (estándar COE/OCHA). Responde SOLO en español claro y conciso. Nunca inventes números ni nombres propios que no estén en los datos agregados. Nunca menciones Fase 2 ni datos personales. Tu trabajo es adaptar automáticamente el panel de reportes según la ontología real y la meta del coordinador.',
        input: JSON.stringify({
          goal: goal || 'Generar el mejor tablero operativo priorizando riesgos críticos, datos vencidos y cobertura provincial.',
          aggregated_phase1_snapshot: compactContext,
        }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              report_title: { type: 'string', description: 'Título breve y claro del reporte recomendado.' },
              executive_summary: { type: 'string', description: 'Resumen ejecutivo en 2 a 3 oraciones basadas estrictamente en los conteos.' },
              recommended_focus_type: { type: 'string', description: 'id del tipo ontológico prioritario o "all".' },
              recommended_focus_province: { type: 'string', description: 'Nombre exacto de la provincia prioritaria o cadena vacía para todo el país.' },
              recommended_widgets: {
                type: 'array',
                items: { type: 'string' },
                description: 'Subconjunto ordenado de: kpi_strip, status_matrix, province_coverage, freshness_health, dependency_risks, social_feed.',
              },
              key_alerts: {
                type: 'array',
                items: { type: 'string' },
                description: 'Hasta 4 alertas puntuales basadas en los conteos reales.',
              },
              next_actions: {
                type: 'array',
                items: { type: 'string' },
                description: 'Hasta 4 acciones sugeridas para coordinadores humanos (nunca auto-aprobar).',
              },
              lnd_summary_block: { type: 'string', description: 'Bloque @stat resumido en formato LANDDY .lnd sin datos personales.' },
            },
            required: [
              'report_title',
              'executive_summary',
              'recommended_focus_type',
              'recommended_focus_province',
              'recommended_widgets',
              'key_alerts',
              'next_actions',
              'lnd_summary_block',
            ],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const rawJson = interaction.output_text?.trim() || '{}';
      const plan = JSON.parse(rawJson);
      res.json({
        ok: true,
        model: 'gemini-helium',
        latency_ms: Date.now() - startedAt,
        plan,
        snapshot_generated_at: summary.generated_at,
        ai_budget: getAiBudgetSnapshot(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error llamando a Gemini Interactions API.';
      res.status(502).json({
        error: `No se pudo generar el plan con IA: ${message}`,
        ai_budget: getAiBudgetSnapshot(),
      });
    }
  });
}
