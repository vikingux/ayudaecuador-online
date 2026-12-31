import { type Express } from 'express';
import { actorLabel, requireRole, resolveActor } from '../auth/actor.ts';
import { CENTER_TEAM, hasRole } from '../auth/routeGuards.ts';
import { readConsent } from '../consent.ts';
import { appendAuditLog } from '../governanceStore.ts';
import { asText } from '../plainText.ts';
import { validateSafePublicHttpsUrl } from '../safeUrls.ts';
import {
  claimWorkerTask,
  getActivityReceipt,
  getVolunteerSummaryStats,
  isValidActivityCategory,
  isValidAvailability,
  isValidWorkerKind,
  listPublicActivities,
  listPublicVolunteers,
  listWorkerTasks,
  logVolunteerActivity,
  registerVolunteer,
  reviewVolunteer,
  submitWorkerTaskResult,
  toPublicActivity,
  verifyActivityChain,
  verifyVolunteerActivity,
} from '../volunteersStore.ts';

/** Voluntarios, actividades y tareas desde casa. */

// ---------------------------------------------------------------------------
// 6E. Volunteers Registry & Activity Log (Online/Offline Idempotent Sync) +
//     Datos Abiertos Ecuador CKAN Proxy + Single Offline .lnd Pack
// ---------------------------------------------------------------------------
const VOLUNTEER_VERIFIER_ROLES = new Set(['coordinator', 'center_admin', 'super_admin', 'official_media']);

export function registerVolunteerRoutes(app: Express): void {
  app.get('/api/v1/volunteers', (req, res) => {
    const province = typeof req.query.province === 'string' ? req.query.province : undefined;
    const skill = typeof req.query.skill === 'string' ? req.query.skill : undefined;
    const items = listPublicVolunteers({ province, skill, team: hasRole(req, CENTER_TEAM) });
    res.json({
      count: items.length,
      summary: getVolunteerSummaryStats(),
      volunteers: items,
    });
  });

  app.post('/api/v1/volunteers', (req, res) => {
    const body = req.body ?? {};
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
    const province = typeof body.province === 'string' ? body.province.trim() : '';
    const canton = typeof body.canton === 'string' ? body.canton.trim() : '';
    const skills = Array.isArray(body.skills) ? body.skills.map(asText) : [];
    const availability = isValidAvailability(body.availability) ? body.availability : 'inmediata';
    const organization = typeof body.organization === 'string' ? body.organization.trim() : 'Independiente';
    const privateContact = typeof body.private_contact === 'string' ? body.private_contact.trim() : '';
    const idempotencyKey =
      (typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : null) ||
      (typeof body.idempotency_key === 'string' ? body.idempotency_key : null);
    const offlineCreatedAt = typeof body.offline_created_at === 'string' ? body.offline_created_at : null;

    if (fullName.length < 3) {
      res.status(422).json({ error: 'Ingresa tu nombre y apellido o alias de voluntario (mínimo 3 caracteres).' });
      return;
    }
    if (!province) {
      res.status(422).json({ error: 'Selecciona tu provincia de cobertura.' });
      return;
    }
    if (privateContact.length < 5) {
      res.status(422).json({ error: 'Indica un medio de contacto privado (no se publica en abierto).' });
      return;
    }

    const { volunteer, deduplicated } = registerVolunteer({
      full_name: fullName,
      province,
      canton: canton || province,
      skills,
      availability,
      organization,
      private_contact: privateContact,
      idempotency_key: idempotencyKey,
      offline_created_at: offlineCreatedAt,
      consent: readConsent(body),
    });

    res.status(deduplicated ? 200 : 201).json({
      volunteer,
      deduplicated,
      message: deduplicated
        ? `Registro sincronizado previamente (${volunteer.code}).`
        : `Voluntario registrado con código ${volunteer.code}. Saldrá en la lista cuando el equipo lo revise.`,
    });
  });

  app.patch('/api/v1/volunteers/:id/review', (req, res) => {
    const status = req.body?.status;
    if (status !== 'aprobado' && status !== 'rechazado') {
      res.status(422).json({ error: 'Indica si la inscripción queda aprobada o rechazada.' });
      return;
    }
    const { role } = resolveActor(req);
    const volunteer = reviewVolunteer(req.params.id, status, role);
    if (!volunteer) {
      res.status(404).json({ error: 'Voluntario no encontrado.' });
      return;
    }
    appendAuditLog({
      actor_role: role,
      actor_label: actorLabel(resolveActor(req)),
      ip: req.ip,
      user_agent: req.get('user-agent'),
      action: `volunteer.${status}`,
      target_type: 'volunteer',
      target_id: volunteer.code,
      note: `Inscripción: ${status}.`,
    });
    res.json({ volunteer });
  });

  app.get('/api/v1/volunteers/activities', (req, res) => {
    const province = typeof req.query.province === 'string' ? req.query.province : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const volunteerCode = typeof req.query.volunteer_code === 'string' ? req.query.volunteer_code : undefined;
    // El texto lo escribe cualquiera y puede traer teléfonos: sin revisar, solo lo ve el equipo
    const activities = listPublicActivities({ province, status: hasRole(req, CENTER_TEAM) ? status : 'verificado', volunteer_code: volunteerCode });
    res.json({
      count: activities.length,
      summary: getVolunteerSummaryStats(),
      activities: activities.map((a) => toPublicActivity(a, true)),
    });
  });

  app.post('/api/v1/volunteers/activities', (req, res) => {
    const body = req.body ?? {};
    const volunteerCode = typeof body.volunteer_code === 'string' ? body.volunteer_code.trim() : '';
    const volunteerName = typeof body.volunteer_display_name === 'string' ? body.volunteer_display_name.trim() : '';
    const province = typeof body.province === 'string' ? body.province.trim() : '';
    const centerSlug = typeof body.center_slug === 'string' ? body.center_slug.trim() : null;
    const category = isValidActivityCategory(body.category) ? body.category : 'otro';
    const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    const hours = Number(body.hours);
    const evidenceSha256 = typeof body.evidence_sha256 === 'string' ? body.evidence_sha256 : null;
    const sourceMode = body.source_mode === 'offline_sync' ? 'offline_sync' : 'online';
    const idempotencyKey =
      (typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : null) ||
      (typeof body.idempotency_key === 'string' ? body.idempotency_key : null);
    const clientCreatedAt = typeof body.client_created_at === 'string' ? body.client_created_at : null;

    if (volunteerCode.length < 3) {
      res.status(422).json({ error: 'Ingresa tu código de voluntario (ej. VOL-EC-2026-XXXX) o alias.' });
      return;
    }
    if (!province) {
      res.status(422).json({ error: 'Indica la provincia donde realizaste la actividad.' });
      return;
    }
    if (summary.length < 10) {
      res.status(422).json({ error: 'Describe brevemente la actividad realizada (mínimo 10 caracteres).' });
      return;
    }

    const { activity, deduplicated } = logVolunteerActivity({
      volunteer_code: volunteerCode,
      volunteer_display_name: volunteerName,
      worker_kind: isValidWorkerKind(body.worker_kind) ? body.worker_kind : undefined,
      worker_device_id: typeof body.worker_device_id === 'string' ? body.worker_device_id : null,
      province,
      center_slug: centerSlug,
      category,
      summary,
      hours,
      evidence_sha256: evidenceSha256,
      source_mode: sourceMode,
      idempotency_key: idempotencyKey,
      client_created_at: clientCreatedAt,
    });

    res.status(deduplicated ? 200 : 201).json({
      activity: toPublicActivity(activity, !deduplicated || hasRole(req, CENTER_TEAM)),
      deduplicated,
      message: deduplicated
        ? `Actividad ya sincronizada (${activity.folio}).`
        : activity.possible_duplicate_of_folio
          ? `Actividad ${activity.folio} registrada con aviso de posible duplicado respecto a ${activity.possible_duplicate_of_folio}.`
          : `Actividad ${activity.folio} registrada y sellada en cadena (#${activity.chain_index}).`,
    });
  });

  app.get('/api/v1/volunteers/activities/:folio/receipt', (req, res) => {
    const receipt = getActivityReceipt(req.params.folio);
    if (!receipt) {
      res.status(404).json({ error: 'Folio o actividad no encontrada.' });
      return;
    }
    res.json({ ...receipt, activity: toPublicActivity(receipt.activity, hasRole(req, CENTER_TEAM)) });
  });

  app.get('/api/v1/volunteers/chain/verify', (_req, res) => {
    res.json(verifyActivityChain());
  });

  app.get('/api/v1/volunteers/worker-tasks', (req, res) => {
    const team = hasRole(req, CENTER_TEAM);
    const tasks = listWorkerTasks().map((task) => team ? task : {
      ...task,
      title: 'Fuente por contrastar',
      description: 'Entra con tu cuenta del equipo para ver de qué trata.',
      claimed_by_code: null,
    });
    res.json({
      count: tasks.length,
      human_gate_required: true,
      note: 'Las tareas enviadas por PCs o móviles voluntarios generan un recibo firmado y pasan siempre a revisión humana.',
      tasks,
    });
  });

  app.post('/api/v1/volunteers/worker-tasks/:taskId/claim', (req, res) => {
    const volunteerCode =
      typeof req.body?.volunteer_code === 'string' ? req.body.volunteer_code.trim() : '';
    if (volunteerCode.length < 3) {
      res.status(422).json({ error: 'Ingresa tu código de voluntario o alias para reservar la tarea.' });
      return;
    }
    const claimed = claimWorkerTask(req.params.taskId, volunteerCode);
    if (!claimed) {
      res.status(404).json({ error: 'Tarea no encontrada.' });
      return;
    }
    res.json({ task: claimed });
  });

  app.post('/api/v1/volunteers/worker-tasks/:taskId/submit', (req, res) => {
    const body = req.body ?? {};
    const volunteerCode =
      typeof body.volunteer_code === 'string' ? body.volunteer_code.trim() : '';
    const findingSummary =
      typeof body.finding_summary === 'string' ? body.finding_summary.trim() : '';
    const evidenceUrl =
      typeof body.evidence_url === 'string' ? body.evidence_url.trim() : '';
    const evidenceSha256 =
      typeof body.evidence_sha256 === 'string' ? body.evidence_sha256.trim() : null;
    const workerKind = isValidWorkerKind(body.worker_kind) ? body.worker_kind : 'pc_cliente';
    const workerDeviceId =
      typeof body.worker_device_id === 'string' ? body.worker_device_id.trim() : null;
    const idempotencyKey =
      (typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : null) ||
      (typeof body.idempotency_key === 'string' ? body.idempotency_key : null);

    if (volunteerCode.length < 3) {
      res.status(422).json({ error: 'Ingresa tu código de voluntario o alias.' });
      return;
    }
    if (findingSummary.length < 10) {
      res.status(422).json({ error: 'Resume tu verificación o extracción con al menos 10 caracteres.' });
      return;
    }
    if (evidenceUrl) {
      const check = validateSafePublicHttpsUrl(evidenceUrl);
      if (!check.valid) {
        res.status(422).json({ error: check.reason });
        return;
      }
    }

    const submitted = submitWorkerTaskResult({
      task_id: req.params.taskId,
      volunteer_code: volunteerCode,
      worker_kind: workerKind,
      worker_device_id: workerDeviceId,
      finding_summary: findingSummary,
      evidence_url: evidenceUrl || null,
      evidence_sha256: evidenceSha256,
      idempotency_key: idempotencyKey,
    });

    if (!submitted) {
      res.status(404).json({ error: 'Tarea no encontrada.' });
      return;
    }

    res.status(submitted.deduplicated ? 200 : 201).json({
      ...submitted,
      activity: toPublicActivity(submitted.activity, true),
      message: `Resultado registrado con recibo sellado ${submitted.activity.folio} (#${submitted.activity.chain_index}). Pasa a revisión humana.`,
    });
  });

  app.patch('/api/v1/volunteers/activities/:id/verify', (req, res) => {
    const actor = requireRole(
      req,
      res,
      VOLUNTEER_VERIFIER_ROLES,
      'Solo coordinadores, administradores de centro, medios verificados o super_admin pueden validar horas.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const nextStatus = req.body?.status === 'rechazado' ? 'rechazado' : 'verificado';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    const updated = verifyVolunteerActivity(req.params.id, nextStatus, actorRole, note);
    if (!updated) {
      res.status(404).json({ error: 'Actividad no encontrada.' });
      return;
    }
    res.json({ activity: toPublicActivity(updated, true) });
  });
}
