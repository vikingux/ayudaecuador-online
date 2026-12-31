import { Router, type ErrorRequestHandler, type Request } from 'express';
import { HELP_HOURS, HELP_TYPES, helpWindow, type CenterHelp, type HelpReminder } from '../src/types/centerHelp.ts';
import { NEED_CATEGORIES, type NeedCategory, type PreviewNeed } from '../src/types/sitedeck.ts';
import { actorLabel, requireRole, type ResolvedActor } from './auth/actor.ts';
import {
  addCenterNeeds, assignManager, centerHelp, coverCenterNeed, findCenter, isSettableStatus, listBulletins, listHelpPlaces, listManagers, needsStatusChange, NotSavedError,
  publishBulletin, setCenterAccepts, setCenterHelp, setCenterStatus, withdrawBulletin, withdrawCenterHelp, worksAtCenter,
} from './centersStore.ts';
import { publishCenter } from '../src/lib/centerConfirmation.ts';
import { appendAuditLog } from './governanceStore.ts';
import { hasContact, oneLine } from './plainText.ts';

const REVIEWERS = new Set(['super_admin', 'coordinator', 'official_media']);
const OPERATORS = new Set([...REVIEWERS, 'center_admin']);
const ADMINS = new Set(['super_admin', 'coordinator']);
const CATEGORY_IDS = new Set<string>(NEED_CATEGORIES.map((c) => c.id));
const URGENCIES = new Set(['critica', 'alta', 'media']);

const text = (value: unknown, max: number) => (typeof value === 'string' ? oneLine(value).slice(0, max) : '');
export const isNeedCategory = (value: unknown): value is NeedCategory => typeof value === 'string' && CATEGORY_IDS.has(value);

function readNeed(raw: unknown): PreviewNeed | null {
  const n = (raw ?? {}) as Record<string, unknown>;
  const item = text(n.item_name, 120);
  if (!isNeedCategory(n.category) || item.length < 2) return null;
  return {
    category: n.category,
    item_name: item,
    urgency: URGENCIES.has(n.urgency as string) ? n.urgency as PreviewNeed['urgency'] : 'alta',
    quantity_needed: text(n.quantity_needed, 80) || 'Por confirmar',
  };
}

/** Devuelve lo que se va a publicar, o qué le falta. */
function readHelp(raw: unknown): Omit<CenterHelp, 'confirmed_at'> | string {
  const h = (raw ?? {}) as Record<string, unknown>;
  const asked: unknown[] = Array.isArray(h.types) ? h.types : [];
  const types = HELP_TYPES.map((t) => t.id).filter((id) => asked.includes(id));
  if (!types.length || asked.some((id) => !types.includes(id as never))) return 'Marca al menos una cosa que se entregue aquí.';
  const hours = text(h.hours, 120);
  if (hours.length < 3) return 'Escribe a qué hora se entrega.';
  const notes = text(h.notes, 240);
  if (hasContact(`${hours}\n${notes}`)) return 'Quita los teléfonos y correos: este texto lo ve cualquiera.';
  return { types, hours, notes };
}

function audit(req: Request, actor: ResolvedActor, action: string, target_type: string, target_id: string, note: string): void {
  appendAuditLog({
    actor_role: actor.role, actor_label: actorLabel(actor), ip: req.ip, user_agent: req.get('user-agent'), action, target_type, target_id, note,
  });
}

export const OTHER_CENTER = 'Tu cuenta no tiene asignado este centro. Pide a coordinación que te lo asigne.';

/** Cambios en los centros y avisos del equipo. */
export function createCentersRouter(): Router {
  const router = Router();

  router.get('/public/centers/help', (_req, res) => void res.json({ valid_hours: HELP_HOURS, places: listHelpPlaces() }));

  router.get('/v1/centers/help-reminders', (req, res) => {
    const actor = requireRole(req, res, OPERATORS, 'Tu credencial no puede cambiar centros.');
    if (!actor) return;
    const now = Date.now();
    const reminders: HelpReminder[] = listHelpPlaces()
      .filter(place => helpWindow(place.expires_at, now) === 'expiring' && worksAtCenter(actor, place.slug))
      .map(({ slug, name, expires_at }) => ({ slug, name, expires_at }))
      .sort((a, b) => a.expires_at.localeCompare(b.expires_at));
    res.setHeader('Cache-Control', 'no-store, private');
    res.json({ reminders });
  });

  router.get('/v1/centers/:slug/help', (req, res) => {
    const actor = requireRole(req, res, OPERATORS, 'Tu credencial no puede cambiar centros.');
    if (!actor) return;
    const center = findCenter(req.params.slug);
    if (!center) return void res.status(404).json({ error: 'No encontramos ese centro.' });
    if (!worksAtCenter(actor, center.slug)) return void res.status(403).json({ error: OTHER_CENTER });
    res.setHeader('Cache-Control', 'no-store, private');
    res.json({ help: centerHelp(center.slug) });
  });

  router.patch('/v1/centers/:slug', (req, res) => {
    const actor = requireRole(req, res, OPERATORS, 'Tu credencial no puede cambiar centros.');
    if (!actor) return;
    const center = findCenter(req.params.slug);
    if (!center) return void res.status(404).json({ error: 'No encontramos ese centro.' });
    if (!worksAtCenter(actor, center.slug)) return void res.status(403).json({ error: OTHER_CENTER });
    const by = actorLabel(actor);
    const { operational_status: status, add_needs: add, cover_need: cover, accepted_types: accepts, gives } = req.body ?? {};

    if (status !== undefined) {
      if (!isSettableStatus(status)) return void res.status(422).json({ error: 'Ese estado no existe.' });
      if (needsStatusChange(center, status)) {
        setCenterStatus(center, status, by);
        audit(req, actor, `center.status_${status}`, 'center', center.slug, `${center.operational_status} -> ${status}`);
      }
    } else if (Array.isArray(add) && add.length > 0 && add.length <= 30) {
      const needs = add.map(readNeed).filter((n) => n !== null);
      if (needs.length !== add.length) return void res.status(422).json({ error: 'Escribe qué necesita y elige el tipo.' });
      if (!addCenterNeeds(center, needs, by)) {
        return void res.status(409).json({ error: 'Este centro ya tiene demasiados pedidos abiertos. Marca primero los que ya se cubrieron.' });
      }
      audit(req, actor, 'center.needs_added', 'center', center.slug, needs.map((n) => `${n.item_name} (${n.quantity_needed})`).join(', '));
    } else if (accepts !== undefined) {
      const types = Array.isArray(accepts) ? [...new Set<unknown>(accepts)] : [];
      if (!types.length || !types.every(isNeedCategory)) return void res.status(422).json({ error: 'Marca al menos una cosa que reciba el centro.' });
      setCenterAccepts(center, types, by);
      audit(req, actor, 'center.accepts_changed', 'center', center.slug, types.join(', '));
    } else if (gives === null) {
      if (!withdrawCenterHelp(center, by)) return void res.status(404).json({ error: 'Este centro no tiene entregas publicadas.' });
      audit(req, actor, 'center.help_withdrawn', 'center', center.slug, 'Ya no sale en «Dónde hay ayuda».');
    } else if (gives !== undefined) {
      const help = readHelp(gives);
      if (typeof help === 'string') return void res.status(422).json({ error: help });
      setCenterHelp(center, help, by);
      audit(req, actor, 'center.help_published', 'center', center.slug, `${help.types.join(', ')}. ${help.hours}`);
    } else if (cover) {
      if (!isNeedCategory(cover.category) || !coverCenterNeed(center, { category: cover.category, item_name: text(cover.item_name, 120) }, by)) {
        return void res.status(404).json({ error: 'Ese pedido ya no está abierto.' });
      }
      audit(req, actor, 'center.need_covered', 'center', center.slug, text(cover.item_name, 120));
    } else {
      return void res.status(422).json({ error: 'No enviaste ningún cambio.' });
    }
    res.json({ center: publishCenter(findCenter(center.slug)!), help: centerHelp(center.slug) });
  });

  router.get('/v1/center-managers', (req, res) => {
    if (!requireRole(req, res, ADMINS, 'Solo coordinación puede ver quién gestiona cada centro.')) return;
    res.setHeader('Cache-Control', 'no-store, private');
    res.json({ managers: listManagers() });
  });

  router.put('/v1/centers/:slug/managers', (req, res) => {
    const actor = requireRole(req, res, ADMINS, 'Solo coordinación puede asignar gestores.');
    if (!actor) return;
    const assigned = req.body?.assigned === true;
    const account = text(req.body?.account, 200);
    // Retirar a alguien se puede siempre, aunque el centro esté suspendido y ya no salga en la lista
    const slug = findCenter(req.params.slug)?.slug
      ?? (!assigned && listManagers().find((m) => m.account === account)?.centers.find((s) => s === req.params.slug));
    const manager = slug && assignManager(slug, account, assigned, actorLabel(actor));
    if (!slug || !manager) return void res.status(404).json({ error: 'No encontramos ese centro o esa cuenta.' });
    audit(req, actor, assigned ? 'center.manager_assigned' : 'center.manager_removed', 'center', slug, manager.name);
    res.json({ managers: listManagers() });
  });

  router.get('/public/bulletins', (_req, res) => void res.json({ bulletins: listBulletins() }));

  router.post('/v1/bulletins', (req, res) => {
    const actor = requireRole(req, res, REVIEWERS, 'Tu credencial no puede publicar avisos.');
    if (!actor) return;
    const title = text(req.body?.title, 140);
    // El mensaje sí puede tener varias líneas
    const body = typeof req.body?.body === 'string' ? req.body.body.split(/\r?\n/).map(oneLine).join('\n').trim().slice(0, 1500) : '';
    const tier = req.body?.media_tier;
    const scope = text(req.body?.scope_label, 80);
    if (title.length < 5 || body.length < 10) return void res.status(422).json({ error: 'Escribe un título y un mensaje un poco más largos.' });
    if (!['nacional', 'provincial', 'cantonal'].includes(tier) || (tier !== 'nacional' && !scope)) {
      return void res.status(422).json({ error: 'Indica para qué lugar es el aviso.' });
    }
    const bulletin = publishBulletin({
      title,
      body,
      media_tier: tier,
      scope_label: tier === 'nacional' ? 'Todo Ecuador' : scope,
      organization: text(req.body?.organization, 100) || 'Equipo de Ayuda Ecuador',
      severity: ['informativo', 'alerta', 'urgente'].includes(req.body?.severity) ? req.body.severity : 'informativo',
    }, actorLabel(actor));
    audit(req, actor, 'bulletin.published', 'bulletin', bulletin.id, title);
    res.status(201).json({ bulletin });
  });

  router.post('/v1/bulletins/:id/withdraw', (req, res) => {
    const actor = requireRole(req, res, REVIEWERS, 'Tu credencial no puede retirar avisos.');
    if (!actor) return;
    if (!withdrawBulletin(req.params.id, actorLabel(actor))) return void res.status(404).json({ error: 'Ese aviso ya no está publicado.' });
    audit(req, actor, 'bulletin.withdrawn', 'bulletin', req.params.id, 'Aviso retirado. Queda guardado.');
    res.json({ ok: true });
  });

  const notSaved: ErrorRequestHandler = (err, _req, res, next) => {
    if (!(err instanceof NotSavedError)) return next(err);
    res.status(503).json({ error: 'No pudimos guardar el cambio. Vuelve a intentarlo.' });
  };
  router.use(notSaved);
  return router;
}
