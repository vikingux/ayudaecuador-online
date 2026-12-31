import { type Express } from 'express';
import { actorLabel, requireRole, resolveActor } from '../auth/actor.ts';
import { CENTER_TEAM, hasRole } from '../auth/routeGuards.ts';
import { appendAuditLog } from '../governanceStore.ts';
import {
  createInfrastructureReport,
  isValidInfraCategory,
  isValidInfraStatus,
  isValidInfraUrgency,
  listInfrastructureReports,
  updateInfrastructureReport,
} from '../infrastructureStore.ts';
import { validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { CENTER_OPERATION_ROLES } from './common.ts';

/** Vías y daños. */

export function registerInfrastructureRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // 6G. Expanded Emergency & Infrastructure Reports (offline-first idempotent)
  // ---------------------------------------------------------------------------
  app.get('/api/v1/infrastructure', (req, res) => {
    const items = listInfrastructureReports({
      province: typeof req.query.province === 'string' ? req.query.province : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      urgency: typeof req.query.urgency === 'string' ? req.query.urgency : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });
    if (!hasRole(req, CENTER_TEAM)) {
      // Un reporte ciudadano sale al público cuando el equipo lo revisa o cuando trae fuente
      const visible = items
        .filter((r) => r.source_uri || r.status !== 'reportado')
        .map((r) => ({ ...r, idempotency_key: null, history: [] }));
      res.json({ count: visible.length, reports: visible });
      return;
    }
    res.json({ count: items.length, reports: items });
  });

  app.post('/api/v1/infrastructure', (req, res) => {
    const body = req.body ?? {};
    const category = isValidInfraCategory(body.category) ? body.category : 'dano_estructural';
    const urgency = isValidInfraUrgency(body.urgency) ? body.urgency : 'alta';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const province = typeof body.province === 'string' ? body.province.trim() : '';
    const canton = typeof body.canton === 'string' ? body.canton.trim() : '';
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    const evidenceUrlRaw = typeof body.evidence_url === 'string' ? body.evidence_url.trim() : '';
    const safeEvidenceUrl =
      evidenceUrlRaw && validateSafePublicHttpsUrl(evidenceUrlRaw).valid ? evidenceUrlRaw : null;
    const idempotencyKey =
      (typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : null) ||
      (typeof body.idempotency_key === 'string' ? body.idempotency_key : null);
    const sourceMode = body.source_mode === 'offline_sync' ? 'offline_sync' : 'online';

    if (title.length < 5 || description.length < 10 || !province) {
      res.status(422).json({
        error: 'Completa título, descripción (mín. 10 caracteres) y provincia del incidente.',
      });
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      res.status(422).json({ error: 'Indica coordenadas geográficas válidas (latitud/longitud).' });
      return;
    }

    const { report, deduplicated } = createInfrastructureReport({
      category,
      title,
      description,
      urgency,
      province,
      canton: canton || province,
      latitude: lat,
      longitude: lng,
      evidence_url: safeEvidenceUrl,
      evidence_sha256: typeof body.evidence_sha256 === 'string' ? body.evidence_sha256 : null,
      source_mode: sourceMode,
      idempotency_key: idempotencyKey,
    });

    if (!deduplicated) {
      appendAuditLog({
        actor_role: sourceMode === 'offline_sync' ? 'field_offline' : 'reporter',
        actor_label: 'Reporte ciudadano',
        ip: req.ip,
        user_agent: req.headers['user-agent'],
        action: `infra.reported_${category}`,
        target_type: 'infrastructure',
        target_id: report.folio,
        note: `${title} (${province}, urgencia ${urgency}).`,
      });
    }

    res.status(deduplicated ? 200 : 201).json({ report: { ...report, idempotency_key: null }, deduplicated });
  });

  app.patch('/api/v1/infrastructure/:id', (req, res) => {
    const actor = requireRole(
      req,
      res,
      CENTER_OPERATION_ROLES,
      'No tienes permisos para actualizar el estado de atención.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const status = isValidInfraStatus(req.body?.status) ? req.body.status : 'en_evaluacion';
    const updated = updateInfrastructureReport({
      id: req.params.id,
      status,
      assigned_entity: typeof req.body?.assigned_entity === 'string' ? req.body.assigned_entity : undefined,
      actor_role: actorRole,
      note: typeof req.body?.note === 'string' ? req.body.note : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Reporte de infraestructura no encontrado.' });
      return;
    }
    appendAuditLog({
      actor_role: actorRole,
      actor_label: actorLabel(resolveActor(req)),
      ip: req.ip,
      user_agent: req.headers['user-agent'],
      action: `infra.status_${status}`,
      target_type: 'infrastructure',
      target_id: updated.folio,
      note: `Asignado: ${updated.assigned_entity || 'sin asignar'}.`,
    });
    res.json({ report: updated });
  });
}
