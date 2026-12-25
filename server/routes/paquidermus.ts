import { type Express } from 'express';
import { requireRole } from '../auth/actor.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { getActiveValidatedEmergencies } from '../editorialStore.ts';
import { EL_NINO_2026_CUTOFF, PUBLIC_EL_NINO_RECORDS } from '../elNino2026Seed.ts';
import { buildPaquidermusSyncDocuments } from '../paquidermusSync.ts';
import {
  listPaquidermusApps,
  registerPaquidermusApp,
  revokePaquidermusApp,
  ROLE_DEFAULT_SCOPES,
  rotatePaquidermusAppToken,
  verifyPaquidermusBearerToken,
} from '../paquidermusTokensStore.ts';
import { asNumber } from '../plainText.ts';
import { validateSafeExternalUrlWithDns } from '../safeUrls.ts';
import { getVolunteerSummaryStats } from '../volunteersStore.ts';
import { publicFactChecks } from './common.ts';

/** Paquidermus: búsqueda, envío de documentos, aplicaciones y claves. */

// ---------------------------------------------------------------------------
// 6B. Paquidermus Index v0.5.1 Integration (Phase 1 ONLY — verified .lnd feed)
//     Strictly excluded from Phase 2 reunification data and PII
// ---------------------------------------------------------------------------
function resolvePaquidermusConfig(): {
  baseUrl: string;
  mcpUrl: string;
  namespace: string;
  adminToken: string;
  readToken: string;
} {
  const rawNs = (process.env.PAQUIDERMUS_NAMESPACE || 'ayudaecuador').trim().toLowerCase();
  const namespace = /^[a-z0-9][a-z0-9_-]{0,62}$/.test(rawNs) ? rawNs : 'ayudaecuador';
  const configuredMcp = (process.env.PAQUIDERMUS_MCP_URL || '').trim().replace(/\/+$/, '');
  let baseUrl = (process.env.PAQUIDERMUS_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!baseUrl && configuredMcp) {
    baseUrl = configuredMcp.replace(/\/mcp\/[^/]+$/, '');
  }
  const mcpUrl = configuredMcp || (baseUrl ? `${baseUrl}/mcp/${namespace}` : '');
  const adminToken = (process.env.PAQUIDERMUS_MCP_TOKEN || '').trim();
  const readToken = (process.env.PAQUIDERMUS_READ_TOKEN || '').trim() || adminToken;
  return { baseUrl, mcpUrl, namespace, adminToken, readToken };
}

function decodeMcpResponsePayload(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  for (const line of trimmed.split(/\r?\n/)) {
    if (line.startsWith('data:')) {
      const jsonPart = line.slice(5).trim();
      if (jsonPart.startsWith('{')) {
        try {
          return JSON.parse(jsonPart) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 8. Paquidermus App & Token Manager (no-CLI UI, SHA-256 hash only)
// ---------------------------------------------------------------------------
const PAQUIDERMUS_ADMIN_ROLES = new Set(['super_admin', 'coordinator']);

export function registerPaquidermusSearchRoutes(app: Express): void {
  app.get('/api/integrations/paquidermus/status', async (_req, res) => {
    const cfg = resolvePaquidermusConfig();
    if (!cfg.baseUrl || !cfg.readToken) {
      res.json({
        connected: false,
        namespace: cfg.namespace,
        phase2_excluded: true,
        reason: 'PAQUIDERMUS_BASE_URL o token de lectura no configurados.',
      });
      return;
    }

    const statusUrl = `${cfg.baseUrl}/status`;
    const safe = await validateSafeExternalUrlWithDns(statusUrl);
    if (!safe.valid) {
      res.status(400).json({ connected: false, phase2_excluded: true, reason: safe.reason });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const [healthRes, statusRes] = await Promise.all([
        fetch(`${cfg.baseUrl}/healthz`, { redirect: 'manual', signal: controller.signal }),
        fetch(statusUrl, {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${cfg.readToken}`,
          },
          redirect: 'manual',
          signal: controller.signal,
        }),
      ]);

      const health = healthRes.ok ? await healthRes.json() : null;
      const status = statusRes.ok ? await statusRes.json() : null;

      res.json({
        connected: statusRes.ok,
        http_status: statusRes.status,
        namespace: cfg.namespace,
        base_url: cfg.baseUrl,
        phase2_excluded: true,
        health,
        status,
      });
    } catch {
      res.json({
        connected: false,
        namespace: cfg.namespace,
        phase2_excluded: true,
        reason: 'No se pudo consultar Paquidermus Index en este momento.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  app.post('/api/integrations/paquidermus/sync', async (_req, res) => {
    const cfg = resolvePaquidermusConfig();
    if (!cfg.baseUrl || !cfg.adminToken) {
      res.status(503).json({
        connected: false,
        namespace: cfg.namespace,
        phase2_excluded: true,
        error: 'PAQUIDERMUS_BASE_URL y PAQUIDERMUS_MCP_TOKEN (write/admin) son requeridos.',
      });
      return;
    }

    const documents = buildPaquidermusSyncDocuments({
      centers: PUBLIC_ALL_CENTERS,
      emergencies: getActiveValidatedEmergencies(),
      elNinoRecords: PUBLIC_EL_NINO_RECORDS,
      factChecks: publicFactChecks(),
      volunteerStats: getVolunteerSummaryStats(),
      cutoff: EL_NINO_2026_CUTOFF,
    });

    const ingestBase = `${cfg.baseUrl}/ingest/${cfg.namespace}`;
    const safe = await validateSafeExternalUrlWithDns(`${ingestBase}/centers.lnd`);
    if (!safe.valid) {
      res.status(400).json({ connected: false, phase2_excluded: true, error: safe.reason });
      return;
    }

    const uploadDocument = async (doc: (typeof documents)[number]) => {
      const ingestUrl = `${ingestBase}/${doc.filename}`;
      const fileSafe = await validateSafeExternalUrlWithDns(ingestUrl);
      if (!fileSafe.valid) {
        return { ok: false as const, status: 400, error: fileSafe.reason, data: null };
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(ingestUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            Accept: 'application/json',
            Authorization: `Bearer ${cfg.adminToken}`,
          },
          body: doc.body,
          redirect: 'manual',
          signal: controller.signal,
        });
        const data = upstream.headers.get('content-type')?.includes('application/json')
          ? await upstream.json()
          : null;
        return { ok: upstream.ok, status: upstream.status, error: null, data };
      } catch {
        return { ok: false as const, status: 502, error: `No se pudo subir ${doc.filename}.`, data: null };
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      const uploads = [];
      // El paquete relevante ya incluye centros; se sube primero para que un fallo
      // posterior no deje el índice sin el bloque de búsqueda principal.
      const ordered = [...documents].sort((a, b) =>
        a.filename === 'offline-pack.lnd' ? -1 : b.filename === 'offline-pack.lnd' ? 1 : 0
      );

      for (const doc of ordered) {
        let result = await uploadDocument(doc);
        if (!result.ok) result = await uploadDocument(doc);
        uploads.push({
          filename: doc.filename,
          ok: result.ok,
          http_status: result.status,
          bytes_sent: doc.bytes,
          sha256_sent: doc.sha256,
          response: result.data,
        });
        if (!result.ok) {
          const uploaded = uploads.filter((item) => item.ok).map((item) => item.filename);
          res.status(result.status === 400 ? 400 : 502).json({
            connected: false,
            partial: uploaded.length > 0,
            http_status: result.status,
            namespace: cfg.namespace,
            phase2_excluded: true,
            documents: uploads.map(({ response: _response, ...rest }) => rest),
            indexed_files: uploaded,
            error: result.error || `Paquidermus rechazó ${doc.filename}. Reintenta la sincronización para completar el índice.`,
          });
          return;
        }
      }

      const bytesSent = documents.reduce((sum, doc) => sum + doc.bytes, 0);
      res.json({
        connected: true,
        partial: false,
        http_status: 200,
        namespace: cfg.namespace,
        phase2_excluded: true,
        bytes_sent: bytesSent,
        sha256_sent: documents[0]?.sha256,
        documents: uploads.map(({ response: _response, ...rest }) => rest),
        indexed_files: documents.map((doc) => doc.filename),
      });
    } catch {
      res.status(502).json({
        connected: false,
        partial: false,
        namespace: cfg.namespace,
        phase2_excluded: true,
        error: 'Error al sincronizar el feed .lnd con Paquidermus Index.',
      });
    }
  });

  app.post('/api/integrations/paquidermus/search', async (req, res) => {
    const cfg = resolvePaquidermusConfig();
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 240) : '';
    const mode = req.body?.mode === 'context' || req.body?.mode === 'recall' ? req.body.mode : 'search';
    const rawLimit = asNumber(req.body?.limit);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(20, Math.floor(rawLimit))) : 8;

    if (query.length < 2) {
      res.status(400).json({ error: 'Ingresa al menos 2 caracteres para buscar en el índice.' });
      return;
    }

    if (!cfg.mcpUrl || !cfg.readToken) {
      res.status(503).json({
        connected: false,
        namespace: cfg.namespace,
        phase2_excluded: true,
        error: 'PAQUIDERMUS_MCP_URL y token de lectura no configurados.',
      });
      return;
    }

    const safe = await validateSafeExternalUrlWithDns(cfg.mcpUrl);
    if (!safe.valid) {
      res.status(400).json({ connected: false, phase2_excluded: true, error: safe.reason });
      return;
    }

    const toolArgs =
      mode === 'context'
        ? { question: query, max_tokens: 800, summaries: true }
        : mode === 'recall'
          ? { query, max: limit, max_tokens: 800 }
          : { text: query, max: limit };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(cfg.mcpUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${cfg.readToken}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: mode,
            arguments: toolArgs,
          },
        }),
        redirect: 'manual',
        signal: controller.signal,
      });

      const rawText = await upstream.text();
      const envelope = decodeMcpResponsePayload(rawText);
      const resultObj = (envelope?.result && typeof envelope.result === 'object'
        ? envelope.result
        : null) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean } | null;

      const firstText = resultObj?.content?.[0]?.text;
      let parsedContent: unknown = firstText ?? resultObj ?? null;
      if (typeof firstText === 'string' && (firstText.trim().startsWith('{') || firstText.trim().startsWith('['))) {
        try {
          parsedContent = JSON.parse(firstText);
        } catch {
          parsedContent = firstText;
        }
      }

      res.status(upstream.ok ? 200 : 502).json({
        connected: upstream.ok && !resultObj?.isError,
        http_status: upstream.status,
        namespace: cfg.namespace,
        mode,
        query,
        phase2_excluded: true,
        result: parsedContent,
      });
    } catch {
      res.status(502).json({
        connected: false,
        namespace: cfg.namespace,
        phase2_excluded: true,
        error: 'No se pudo consultar el endpoint MCP de Paquidermus Index.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });
}

export function registerPaquidermusAppRoutes(app: Express): void {
  app.get('/api/v1/paquidermus/apps', (_req, res) => {
    res.json({
      namespace_default: process.env.PAQUIDERMUS_NAMESPACE || 'ayudaecuador',
      base_url: process.env.PAQUIDERMUS_BASE_URL || 'https://index.ayudaecuador.online',
      mcp_url: process.env.PAQUIDERMUS_MCP_URL || 'https://index.ayudaecuador.online/mcp/ayudaecuador',
      role_default_scopes: ROLE_DEFAULT_SCOPES,
      apps: listPaquidermusApps(),
    });
  });

  app.post('/api/v1/paquidermus/apps', (req, res) => {
    const actor = requireRole(
      req,
      res,
      PAQUIDERMUS_ADMIN_ROLES,
      'Solo los roles super_admin o coordinator pueden registrar apps y emitir tokens de Paquidermus.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const organization = typeof req.body?.organization === 'string' ? req.body.organization.trim() : '';
    if (!name || name.length < 3) {
      res.status(422).json({ error: 'Indica un nombre válido para la app o agente (mínimo 3 caracteres).' });
      return;
    }

    const created = registerPaquidermusApp({
      name,
      organization: organization || 'Organización colaboradora',
      namespace: typeof req.body?.namespace === 'string' ? req.body.namespace : undefined,
      role: typeof req.body?.role === 'string' ? req.body.role : 'reader',
      scopes: Array.isArray(req.body?.scopes) ? req.body.scopes : undefined,
      expiry_days: Number(req.body?.expiry_days) || 90,
      notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
      created_by_role: actorRole,
    });
    if (created === 'not_saved') {
      res.status(503).json({ error: 'No se pudo guardar la app, así que no se creó. Vuelve a intentarlo.' });
      return;
    }

    res.status(201).json({
      ...created,
      warning: 'Guarda este token ahora: se muestra una sola vez y en servidor solo se almacena su hash SHA-256.',
    });
  });

  app.post('/api/v1/paquidermus/apps/:id/rotate', (req, res) => {
    const actor = requireRole(
      req,
      res,
      PAQUIDERMUS_ADMIN_ROLES,
      'Solo super_admin o coordinator pueden rotar tokens.'
    );
    if (!actor) return;
    const rotated = rotatePaquidermusAppToken(req.params.id);
    if (!rotated) {
      res.status(404).json({ error: 'App no encontrada.' });
      return;
    }
    if (rotated === 'not_saved') {
      res.status(503).json({ error: 'No se pudo guardar la clave nueva. La anterior sigue igual. Vuelve a intentarlo.' });
      return;
    }
    res.json({
      ...rotated,
      warning: 'Token anterior invalidado. Guarda el nuevo token ahora: no podrá verse nuevamente.',
    });
  });

  app.post('/api/v1/paquidermus/apps/:id/revoke', (req, res) => {
    const actor = requireRole(
      req,
      res,
      PAQUIDERMUS_ADMIN_ROLES,
      'Solo super_admin o coordinator pueden revocar apps.'
    );
    if (!actor) return;
    const revoked = revokePaquidermusApp(req.params.id);
    if (!revoked) {
      res.status(404).json({ error: 'App no encontrada.' });
      return;
    }
    if (!revoked.saved) {
      res.status(503).json({
        error: 'La app ya no tiene acceso, pero no se pudo guardar el cambio. Quítale el acceso otra vez para que se mantenga al reiniciar.',
      });
      return;
    }
    res.json({ app: revoked.app });
  });

  app.post('/api/v1/paquidermus/verify-token', (req, res) => {
    const appRecord = verifyPaquidermusBearerToken(req.headers.authorization);
    if (!appRecord) {
      res.status(401).json({ valid: false, error: 'Token Bearer inválido, revocado o expirado.' });
      return;
    }
    res.json({ valid: true, app: appRecord });
  });
}
