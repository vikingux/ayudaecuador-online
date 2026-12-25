import { type Express } from 'express';
import { ECUADOR_PROVINCES } from '../../src/types/sitedeck.ts';
import { actorLabel, requireRole } from '../auth/actor.ts';
import { isTeam } from '../auth/routeGuards.ts';
import { isNeedCategory } from '../centersRouter.ts';
import { CENTER_ENTITY_TYPES, rebuildCenters, sectorOf } from '../centersStore.ts';
import { readConsent } from '../consent.ts';
import { validateEcuadorId } from '../ecuadorId.ts';
import {
  appendAuditLog,
  assignEntityManager,
  type CenterRequestDetails,
  type EntityApprovalStatus,
  type EntityDocumentEvidence,
  type GovernanceSector,
  listAuditLogs as listGovernanceAuditLogs,
  listPublicEntityApplications,
  readEntityContact,
  registerEntityApplication,
  toOpenEntity,
  transitionEntityStatus,
  verifyAuditChain,
} from '../governanceStore.ts';
import { oneLine } from '../plainText.ts';
import { createRateLimiter } from '../rateLimit.ts';
import { GOVERNANCE_ADMIN_ROLES } from './common.ts';

/** Entidades, gestores y auditoría. */

const VALID_SECTORS = new Set<GovernanceSector>(['publico', 'privado', 'ong', 'ciudadano']);

const VALID_ENTITY_STATUSES = new Set<EntityApprovalStatus>([
  'pendiente',
  'en_revision',
  'verificado',
  'rechazado',
  'suspendido',
]);

export function registerGovernanceRoutes(app: Express): void {
  app.get('/api/v1/governance/entities', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const team = isTeam(req);
    const items = listPublicEntityApplications(status)
      .filter((e) => team || e.status === 'verificado')
      .map((e) => (team ? e : toOpenEntity(e)));
    res.json({ count: items.length, entities: items });
  });

  app.post('/api/v1/governance/entities', createRateLimiter('entity_requests', 10, 60_000), (req, res) => {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? oneLine(body.name) : '';
    const sector = VALID_SECTORS.has(body.sector) ? (body.sector as GovernanceSector) : 'ong';
    const rucOrId = typeof body.ruc_or_id === 'string' ? oneLine(body.ruc_or_id) : '';
    const province = typeof body.province === 'string' ? oneLine(body.province) : '';
    const canton = typeof body.canton === 'string' ? oneLine(body.canton) : '';
    const addressLine = typeof body.address_line === 'string' ? oneLine(body.address_line) : '';
    const repName = typeof body.representative_name === 'string' ? oneLine(body.representative_name) : '';
    const privateContact = typeof body.private_contact === 'string' ? oneLine(body.private_contact) : '';
    const documents = Array.isArray(body.documents) ? (body.documents as EntityDocumentEvidence[]) : [];
    const idempotencyKey =
      (typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : null) ||
      (typeof body.idempotency_key === 'string' ? body.idempotency_key : null);

    if (name.length < 3 || rucOrId.length < 8 || !province || !addressLine || repName.length < 3 || privateContact.length < 5) {
      res.status(422).json({
        error: 'Completa nombre de la entidad, RUC/cédula, ubicación, representante y contacto privado.',
      });
      return;
    }

    const lat = Number(body.latitude);
    const lng = Number(body.longitude);

    let center: CenterRequestDetails | undefined;
    if (body.center && typeof body.center === 'object') {
      const accepted = Array.isArray(body.center.accepted_types) ? [...new Set<unknown>(body.center.accepted_types)].filter(isNeedCategory) : [];
      const entityType = CENTER_ENTITY_TYPES.includes(body.center.entity_type) ? body.center.entity_type : 'colectivo_ciudadano';
      if (!(lat > -5.2 && lat < 1.8 && lng > -92.3 && lng < -75)) {
        res.status(422).json({ error: 'Marca dónde queda el centro. El punto tiene que estar en Ecuador.' });
        return;
      }
      if (!ECUADOR_PROVINCES.includes(province) || !accepted.length) {
        res.status(422).json({ error: 'Elige la provincia y qué recibe el centro.' });
        return;
      }
      const { valid, reason } = validateEcuadorId(rucOrId);
      center = {
        entity_type: entityType,
        operating_hours: typeof body.center.operating_hours === 'string' && oneLine(body.center.operating_hours)
          ? oneLine(body.center.operating_hours).slice(0, 120) : 'Por consultar',
        accepted_types: accepted,
        evidence_note: typeof body.center.evidence_note === 'string' ? body.center.evidence_note.trim().slice(0, 1000) : '',
        id_check: { valid, reason },
      };
    }

    const { application, deduplicated } = registerEntityApplication({
      name,
      center,
      sector: center ? sectorOf(center.entity_type) : sector,
      ruc_or_id: rucOrId,
      province,
      canton: canton || province,
      address_line: addressLine,
      latitude: Number.isFinite(lat) && lat !== 0 ? lat : null,
      longitude: Number.isFinite(lng) && lng !== 0 ? lng : null,
      representative_name: repName,
      private_contact: privateContact,
      consent: readConsent(body),
      documents,
      idempotency_key: idempotencyKey,
      ip: req.ip,
      user_agent: req.headers['user-agent'],
    });

    res.status(deduplicated ? 200 : 201).json({
      entity: application,
      deduplicated,
      message: deduplicated
        ? `Solicitud ya registrada (${application.code}).`
        : `Solicitud ${application.code} ingresada en estado Pendiente para revisión.`,
    });
  });

  app.patch('/api/v1/governance/entities/:id/status', (req, res) => {
    const actor = requireRole(
      req,
      res,
      GOVERNANCE_ADMIN_ROLES,
      'Solo un rol superior (super_admin, coordinador o medio acreditado) puede aprobar o suspender entidades.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    if (!VALID_ENTITY_STATUSES.has(nextStatus as EntityApprovalStatus)) {
      res.status(422).json({ error: 'Estado de aprobación no válido.' });
      return;
    }

    const result = transitionEntityStatus({
      id: req.params.id,
      next_status: nextStatus as EntityApprovalStatus,
      actor_role: actorRole,
      actor_label: actorLabel(actor),
      note: typeof req.body?.note === 'string' ? req.body.note : undefined,
      ip: req.ip,
      user_agent: req.headers['user-agent'],
    });
    if (result.error) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    rebuildCenters();
    res.json({ entity: result.application });
  });

  // Para llamar a quien pide el registro antes de aprobarlo. Cada lectura queda en la auditoría.
  app.post('/api/v1/governance/entities/:id/contact', (req, res) => {
    const actor = requireRole(req, res, new Set(['super_admin', 'coordinator']), 'Solo coordinación puede ver el contacto.');
    if (!actor) return;
    const found = readEntityContact(req.params.id);
    if (!found) {
      res.status(404).json({ error: 'No encontramos esa solicitud.' });
      return;
    }
    appendAuditLog({
      actor_role: actor.role,
      actor_label: actorLabel(actor),
      ip: req.ip,
      user_agent: req.headers['user-agent'],
      action: 'entity.contact_viewed',
      target_type: 'entity',
      target_id: found.code,
      note: 'Vio el contacto privado para revisar la solicitud.',
    });
    res.setHeader('Cache-Control', 'no-store, private');
    if (!found.contact) {
      res.status(409).json({ error: 'Este contacto se guardó con otra clave y ya no se puede leer.' });
      return;
    }
    res.json({ representative: found.representative, contact: found.contact });
  });

  app.post('/api/v1/governance/entities/:id/assign-manager', (req, res) => {
    const actor = requireRole(
      req,
      res,
      GOVERNANCE_ADMIN_ROLES,
      'No tienes permisos para asignar un Gestor de Centro.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const managerLabel = typeof req.body?.manager_label === 'string' ? req.body.manager_label.trim() : '';
    if (managerLabel.length < 3) {
      res.status(422).json({ error: 'Indica el nombre o alias del Gestor de Centro.' });
      return;
    }

    const result = assignEntityManager({
      id: req.params.id,
      manager_label: managerLabel,
      actor_role: actorRole,
      actor_label: actorLabel(actor),
      ip: req.ip,
      user_agent: req.headers['user-agent'],
    });
    if (result.error) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({ entity: result.application });
  });

  app.get('/api/v1/audit', (req, res) => {
    const targetId = typeof req.query.target_id === 'string' ? req.query.target_id : undefined;
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) ? limitRaw : 80;
    res.json({
      chain: verifyAuditChain(),
      entries: listGovernanceAuditLogs({ target_id: targetId, limit }),
    });
  });

  app.get('/api/v1/audit/verify', (_req, res) => {
    res.json(verifyAuditChain());
  });
}
