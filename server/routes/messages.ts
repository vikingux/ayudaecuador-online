import express, { type Express } from 'express';
import { actorLabel, resolveActor } from '../auth/actor.ts';
import { worksAtCenter } from '../centersStore.ts';
import { readConsent } from '../consent.ts';
import { appendAuditLog } from '../governanceStore.ts';
import {
  appendMessageToThread,
  createMessageThread,
  createVerifiedIdentitySession,
  flagOrBlockThread,
  listThreadsForActor,
  looksLikeStaff,
  resolveSessionFromAuthHeader,
} from '../messagingStore.ts';
import { createRateLimiter } from '../rateLimit.ts';
import { CENTER_OPERATION_ROLES } from './common.ts';

/** Mensajes entre personas identificadas y entidades. */

/** El equipo modera todo; un gestor, solo lo que le escriben a sus centros. */
const moderatesThread = (actor: ReturnType<typeof resolveActor>, slug: string) =>
  actor.role === 'center_admin' ? worksAtCenter(actor, slug) : CENTER_OPERATION_ROLES.has(actor.role);

function threadsFor(req: express.Request, session: ReturnType<typeof resolveSessionFromAuthHeader>, target_slug?: string) {
  const actor = resolveActor(req);
  const own = new Set(listThreadsForActor({ session, isModerator: false, target_slug }));
  return listThreadsForActor({ session, isModerator: true, target_slug })
    .filter((thread) => own.has(thread) || moderatesThread(actor, thread.target_slug));
}

export function registerMessageRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // 6H. Anti-Fraud Verified Identity & Internal Traceable Messaging
  // ---------------------------------------------------------------------------
  app.post('/api/v1/identity/session', createRateLimiter('identity_session', 20, 60_000), (req, res) => {
    const body = req.body ?? {};
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
    const idDocument = typeof body.id_document === 'string' ? body.id_document.trim() : '';
    const organization = typeof body.organization === 'string' ? body.organization.trim() : '';
    const validRoles = new Set(['ciudadano', 'empresa', 'ong', 'entidad_publica', 'voluntario']);
    const roleDeclared = validRoles.has(body.role_declared) ? body.role_declared : 'ciudadano';

    if (fullName.length < 3 || idDocument.length < 6) {
      res.status(422).json({
        error: 'Para escribir a una entidad debes identificarte con tu nombre y cédula/RUC (se almacena solo su hash cifrado).',
      });
      return;
    }

    if (looksLikeStaff(fullName, organization)) {
      res.status(422).json({ error: 'Escribe tu nombre y tu organización reales. No uses nombres del equipo de la plataforma.' });
      return;
    }

    const { token, session } = createVerifiedIdentitySession({
      full_name: fullName,
      id_document: idDocument,
      organization,
      role_declared: roleDeclared,
      consent: readConsent(body),
    });

    appendAuditLog({
      actor_role: roleDeclared,
      actor_label: session.display_name,
      ip: req.ip,
      user_agent: req.headers['user-agent'],
      action: 'identity.session_created',
      target_type: 'identity',
      target_id: session.sender_id,
      note: `Identidad verificada para mensajería interna (${session.organization}).`,
    });

    res.status(201).json({ token, session });
  });

  app.get('/api/v1/messages/threads', (req, res) => {
    const session = resolveSessionFromAuthHeader(req.headers.authorization);
    const isModerator = CENTER_OPERATION_ROLES.has(resolveActor(req).role);
    if (!session && !isModerator) {
      res.status(401).json({ error: 'Inicia tu identidad verificada para consultar conversaciones.' });
      return;
    }
    const targetSlug = typeof req.query.target_slug === 'string' ? req.query.target_slug : undefined;
    const threads = threadsFor(req, session, targetSlug);
    res.json({ count: threads.length, threads });
  });

  app.post('/api/v1/messages/threads', (req, res) => {
    const session = resolveSessionFromAuthHeader(req.headers.authorization);
    if (!session) {
      res.status(401).json({ error: 'Identidad verificada requerida antes de contactar a un centro.' });
      return;
    }
    const body = req.body ?? {};
    const targetSlug = typeof body.target_slug === 'string' ? body.target_slug.trim() : '';
    const targetName = typeof body.target_name === 'string' ? body.target_name.trim() : targetSlug;
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!targetSlug || subject.length < 3 || message.length < 8) {
      res.status(422).json({ error: 'Completa asunto y mensaje inicial (mín. 8 caracteres).' });
      return;
    }

    const thread = createMessageThread({
      session,
      target_slug: targetSlug,
      target_name: targetName,
      subject,
      initial_message: message,
    });

    appendAuditLog({
      actor_role: session.role_declared,
      actor_label: session.display_name,
      ip: req.ip,
      user_agent: req.headers['user-agent'],
      action: 'message.thread_created',
      target_type: 'message_thread',
      target_id: thread.folio,
      note: `Contacto interno hacia ${thread.target_name} (${subject}).`,
    });

    res.status(201).json({ thread });
  });

  app.post('/api/v1/messages/threads/:id/reply', (req, res) => {
    const session = resolveSessionFromAuthHeader(req.headers.authorization);
    const actorRole = resolveActor(req).role;
    const target = threadsFor(req, session).find((t) => t.id === req.params.id || t.folio === req.params.id);
    const isModerator = Boolean(target && moderatesThread(resolveActor(req), target.target_slug));
    const bodyText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (bodyText.length < 2) {
      res.status(422).json({ error: 'Escribe una respuesta.' });
      return;
    }

    const result = appendMessageToThread({
      thread_id: target?.id ?? req.params.id,
      session,
      moderator_role: isModerator ? actorRole : null,
      body: bodyText,
    });
    if (result.error) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }

    appendAuditLog({
      actor_role: isModerator || !session ? actorRole : session.role_declared,
      actor_label: isModerator || !session ? actorLabel(resolveActor(req)) : session.display_name,
      ip: req.ip,
      user_agent: req.headers['user-agent'],
      action: 'message.replied',
      target_type: 'message_thread',
      target_id: result.thread?.folio || req.params.id,
      note: 'Mensaje registrado en historial auditable.',
    });

    res.json({ thread: result.thread });
  });

  app.patch('/api/v1/messages/threads/:id/flag', (req, res) => {
    const session = resolveSessionFromAuthHeader(req.headers.authorization);
    const actorRole = resolveActor(req).role;
    const visible = threadsFor(req, session).find((t) => t.id === req.params.id || t.folio === req.params.id);
    const isModerator = visible ? moderatesThread(resolveActor(req), visible.target_slug) : CENTER_OPERATION_ROLES.has(actorRole);
    const nextStatus = req.body?.status === 'bloqueado' ? 'bloqueado' : 'denunciado';
    if (nextStatus === 'bloqueado' && !isModerator) {
      res.status(403).json({ error: 'Solo moderadores o gestores verificados pueden bloquear hilos.' });
      return;
    }
    if (!session && !isModerator) {
      res.status(401).json({ error: 'Identificación requerida para denunciar una conversación.' });
      return;
    }
    if (visible?.status === 'bloqueado' && !isModerator) {
      res.status(403).json({ error: 'Esta conversación está bloqueada; solo moderación puede cambiarla.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'Posible uso indebido / fraude';
    const updated = visible && flagOrBlockThread({ thread_id: visible.id, status: nextStatus, reason });
    if (!updated) {
      res.status(404).json({ error: 'Conversación no encontrada.' });
      return;
    }

    appendAuditLog({
      actor_role: isModerator || !session ? actorRole : session.role_declared,
      actor_label: isModerator || !session ? actorLabel(resolveActor(req)) : session.display_name,
      ip: req.ip,
      user_agent: req.headers['user-agent'],
      action: `message.thread_${nextStatus}`,
      target_type: 'message_thread',
      target_id: updated.folio,
      note: reason,
    });

    res.json({ thread: updated });
  });
}
