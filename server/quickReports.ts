import crypto from 'node:crypto';
import { json, Router, type ErrorRequestHandler, type RequestHandler, type Response } from 'express';
import { ECUADOR_PROVINCES } from '../src/types/sitedeck.ts';
import {
  MAX_PHOTOS,
  QUICK_TOPICS,
  topicLabel,
  type QuickReport,
  type QuickReportKind,
  type QuickReportStatus,
} from '../src/types/quickReports.ts';
import { UnreadableFileError } from './atRest.ts';
import { readQuickReportConsent } from './consent.ts';
import { actorLabel, requireOntologyAdmin, type ResolvedActor } from './auth/actor.ts';
import { appendAuditLog } from './governanceStore.ts';
import { createIntakeReport } from './intakeStore.ts';
import { decodePhoto, EXTENSION, privateFiles as storage, readRecord } from './privateFiles.ts';

const STATUSES = new Set<QuickReportStatus>(['nuevo', 'en_atencion', 'resuelto']);

type StoredQuickReport = QuickReport & { tracking_hash?: string };
const TRACKING_HASH = /^[a-f0-9]{64}$/;
const TRACKING_KEY = /^[a-f0-9]{32}$/;
const REPORT_ID = /^AY-[A-F0-9]{8}$/;

const reports = new Map<string, StoredQuickReport>();
const inFlight = new Map<string, Promise<StoredQuickReport>>();
let loading: Promise<void> | null = null;
/** Clave de envío → código de lo que se borró a pedido de la persona: un teléfono que vuelve a enviar tarde no lo crea otra vez. */
const erased = new Map<string, string>();
/** Pedidos que no se pueden abrir. No deben impedir que entren otros, pero el equipo tiene que saberlo. */
let unreadable = 0;

const recordKey = (id: string) => `reports/${id}.json`;

/** Carga los reportes guardados una sola vez; si falla, el siguiente intento reintenta. */
function ensureLoaded(): Promise<void> {
  loading ??= (async () => {
    let lost = 0;
    const keys = (await storage.list('reports')).filter((k) => k.endsWith('.json'));
    for (let i = 0; i < keys.length; i += 20) {
      const records = await Promise.all(keys.slice(i, i + 20).map((k) => readRecord<StoredQuickReport>(k).catch((err: Error) => {
        if (!(err instanceof UnreadableFileError)) throw err;
        console.error('[quick-reports]', err.message);
        lost += 1;
        return null;
      })));
      for (const report of records) if (report) reports.set(report.id, { ...report, revision: report.revision ?? 0 });
    }
    for (const file of await storage.list('erased')) {
      const mark = await readRecord<{ id: string; idempotency_key: string }>(file).catch((err: Error) => {
        if (!(err instanceof UnreadableFileError)) throw err;
        console.error('[quick-reports]', err.message);
        return null;
      });
      if (mark) erased.set(mark.idempotency_key, mark.id);
    }
    unreadable = lost;
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

async function save(report: StoredQuickReport): Promise<void> {
  await storage.put(recordKey(report.id), Buffer.from(JSON.stringify(report)));
  reports.set(report.id, report);
}

/** Un cambio a la vez: dos personas en el mismo pedido no se pisan. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const run = turn.then(task);
  turn = run.catch(() => undefined);
  return run;
}
class RevisionConflict extends Error {}

function checkRevision(report: StoredQuickReport, expectedRevision?: number): void {
  if (expectedRevision !== undefined && report.revision !== expectedRevision) throw new RevisionConflict();
}

function readExpectedRevision(value: unknown, res: Response): number | undefined | false {
  if (value === undefined) return undefined;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  res.status(422).json({ error: 'Revisión inválida.' });
  return false;
}

function change(id: string, by: string, edit: (r: StoredQuickReport) => { set: Partial<StoredQuickReport>; action: NonNullable<QuickReport['history']>[number]['action'] } | null, expectedRevision?: number): Promise<StoredQuickReport | null> {
  return inTurn(async () => {
    const current = reports.get(id);
    if (!current) return null;
    checkRevision(current, expectedRevision);
    const next = edit(current);
    if (!next) return current;
    const at = new Date().toISOString();
    const report = { ...current, ...next.set, revision: current.revision + 1, updated_at: at, history: [...(current.history ?? []), { at, by, action: next.action }].slice(-200) };
    await save(report);
    return report;
  });
}

type Photo = { body: Buffer; type: string };
type Draft = Omit<StoredQuickReport, 'archived_at' | 'history' | 'id' | 'photos' | 'relayed' | 'status' | 'revision' | 'published_code' | 'created_at' | 'updated_at'>;

function parseBody(raw: unknown): { error: string } | { draft: Draft; photos: Photo[] } {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: string, max: number) =>
    typeof body[key] === 'string' ? (body[key] as string).trim().slice(0, max) : '';

  if (body.kind !== 'ayuda' && body.kind !== 'reporte') return { error: 'Tipo de reporte inválido.' };
  const kind: QuickReportKind = body.kind;
  const topic = text('topic', 40);
  if (!QUICK_TOPICS[kind].some((t) => t.id === topic)) return { error: 'Elige qué está pasando.' };

  const details = text('details', 1000);
  const phone = text('phone', 30);
  const digits = phone.replace(/\D/g, '').length;
  if (phone && (digits < 7 || digits > 13)) return { error: 'Revisa el teléfono: le faltan o le sobran números.' };
  if (kind === 'ayuda' && !phone) return { error: 'Escribe un teléfono para poder contactarte.' };

  const province = text('province', 60);
  if (province && !ECUADOR_PROVINCES.includes(province)) return { error: 'Provincia inválida.' };
  const place = text('place', 220);

  let latitude: number | null = null;
  let longitude: number | null = null;
  if (body.latitude != null || body.longitude != null) {
    if (typeof body.latitude !== 'number' || typeof body.longitude !== 'number') {
      return { error: 'Ubicación inválida.' };
    }
    latitude = body.latitude;
    longitude = body.longitude;
    if (!(latitude > -5.2 && latitude < 1.8 && longitude > -92.3 && longitude < -75)) {
      return { error: 'Tu ubicación aparece fuera de Ecuador. Escribe la provincia y el lugar.' };
    }
  }
  if (latitude === null && (!province || place.length < 3)) {
    return { error: 'Indica dónde es: usa tu ubicación, o elige provincia y escribe el lugar.' };
  }

  const rawPhotos = body.photos === undefined ? [] : body.photos;
  if (!Array.isArray(rawPhotos) || rawPhotos.length > MAX_PHOTOS) {
    return { error: `Puedes subir hasta ${MAX_PHOTOS} fotos.` };
  }
  const photos: Photo[] = [];
  for (const item of rawPhotos) {
    const photo = decodePhoto(item);
    if ('error' in photo) return photo;
    photos.push(photo);
  }
  if (kind === 'reporte' && !details && photos.length === 0) {
    return { error: 'Agrega una foto o cuenta brevemente qué pasa.' };
  }

  // Hora del teléfono: solo orienta. Se ignora si no es creíble o si llegó enseguida.
  // Un pedido espera sin plazo en el teléfono: puede llegar meses después, y el equipo tiene que saberlo.
  const written = Date.parse(text('written_at', 40));
  const age = Date.now() - written;
  const late = age > 5 * 60_000 && age < 366 * 86_400_000;

  return {
    draft: {
      idempotency_key: text('idempotency_key', 80) || null,
      kind, topic, details, phone, province, place, latitude, longitude,
      ...(kind === 'ayuda' && typeof body.tracking_hash === 'string' && TRACKING_HASH.test(body.tracking_hash)
        ? { tracking_hash: body.tracking_hash } : {}),
      consent: readQuickReportConsent(body),
      ...(late && { written_at: new Date(written).toISOString() }),
    },
    photos,
  };
}

/** Fotos por conexión y hora. Un albergue puede compartir una sola: al pasarse, el pedido entra igual, sin fotos. */
const PHOTOS_PER_HOUR = 90;
const photoLog = new Map<string, number[]>();
function photosAllowed(ip: string, count: number): boolean {
  const since = Date.now() - 3_600_000;
  if (photoLog.size > 5000) for (const [k, v] of photoLog) if (!v.some((t) => t > since)) photoLog.delete(k);
  const recent = (photoLog.get(ip) ?? []).filter((t) => t > since);
  const ok = recent.length + count <= PHOTOS_PER_HOUR;
  if (ok) recent.push(...Array<number>(count).fill(Date.now()));
  photoLog.set(ip, recent);
  return ok;
}

const storePhotos = (id: string, photos: Photo[]) => Promise.all(photos.map(async (photo, i) => {
  const key = `photos/${id}-${i}.${EXTENSION[photo.type]}`;
  await storage.put(key, photo.body);
  return { key, type: photo.type };
}));

async function createReport(draft: Draft, photos: Photo[], left?: Left): Promise<StoredQuickReport> {
  const id = `AY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const stored = await storePhotos(id, photos);
  const now = new Date().toISOString();
  const report: StoredQuickReport = {
    ...draft, id, photos: stored, status: 'nuevo', revision: 0, published_code: null, created_at: now, updated_at: now,
    ...(left && { relayed: { at: now, ...left } }),
  };
  await save(report);
  return report;
}

/** Lo que no cupo en el QR de un pedido que trajo otra persona. */
type Left = { photos: number; cut: boolean };

/**
 * Llegó el teléfono original de un pedido que otra persona trajo antes: se agrega lo que no cupo en el QR.
 * `missing`: fotos que envió y no se guardaron. El teléfono ya no las repite, así que el aviso se queda.
 */
async function complete(id: string, draft: Draft, photos: Photo[], missing: number): Promise<StoredQuickReport | null> {
  const stored = await storePhotos(id, photos);
  const report = await change(id, 'el teléfono original', (r) => {
    if (!r.relayed || (missing && r.relayed.lost)) return null;
    const relayed = missing ? { ...r.relayed, photos: missing, cut: false, lost: true } : undefined;
    // La huella de su clave tampoco viaja en el QR: con ella ya puede consultar su pedido.
    return { set: { details: draft.details, photos: stored, relayed, tracking_hash: draft.tracking_hash }, action: missing ? 'completado_sin_fotos' : 'completado' };
  });
  // Si lo borraron mientras llegaban, sus fotos tampoco se quedan.
  if (!report) await Promise.all(stored.map((p) => storage.remove(p.key)));
  return report;
}

/** `receipt`: lo que recibe el teléfono de quien lo escribió. */
type Submitted = { error: string } | { receipt: { id: string; photos_saved?: number; tracking_enabled?: boolean }; created: boolean };

/** Guarda un pedido o reporte una sola vez, llegue por donde llegue. `left`: lo trajo otra persona (ver relay.ts). */
export async function submitQuickReport(raw: unknown, ip: string, left?: Left): Promise<Submitted> {
  const parsed = parseBody(raw);
  if ('error' in parsed) return parsed;
  const { draft, photos } = parsed;
  const key = draft.idempotency_key;
  await ensureLoaded();
  // El texto de un pedido nunca se rechaza por espacio: solo se dejan fuera las fotos.
  const allowed = async () => {
    const room = await storage.hasRoom(photos.reduce((n, p) => n + p.body.length, 0), 0.95);
    return !photos.length || (room && photosAllowed(ip, photos.length)) ? photos : [];
  };
  const existing = key ? [...reports.values()].find((r) => r.idempotency_key === key) : undefined;
  const gone = !existing && key && erased.get(key);
  if (gone) return { receipt: { id: gone }, created: false };
  let pending = existing ? Promise.resolve(existing) : key ? inFlight.get(key) : undefined;
  if (!pending) {
    pending = allowed().then((kept) => createReport(draft, kept, left));
    if (key) {
      inFlight.set(key, pending);
      const clear = () => inFlight.delete(key);
      pending.then(clear, clear);
    }
  }
  const report = await pending;
  if (!report.relayed || left) return { receipt: submissionResponse(report, draft), created: !existing };
  const kept = await allowed();
  const full = await complete(report.id, draft, kept, photos.length - kept.length);
  return { receipt: submissionResponse(full ?? report, draft), created: !existing };
}

function storageError(res: Response, err: unknown): void {
  if (err instanceof RevisionConflict) {
    res.status(409).json({ error: 'Otra persona cambió este reporte. Pulsa «Actualizar» y revisa el estado y el historial antes de volver a intentarlo.' });
    return;
  }
  console.error('[quick-reports]', (err as Error).message);
  res.status(503).json({ error: 'No pudimos guardar o leer los datos. Intenta otra vez en un momento.' });
}

function withoutTracking({ tracking_hash: _hash, ...report }: StoredQuickReport): QuickReport {
  return report;
}

function sameTrackingHash(stored: string | undefined, candidate: string): boolean {
  const valid = typeof stored === 'string' && TRACKING_HASH.test(stored);
  const expected = valid ? stored : '0'.repeat(64);
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(candidate, 'hex')) && valid;
}

function submissionResponse(report: StoredQuickReport, draft: Draft) {
  const enabled = !report.archived_at && report.kind === 'ayuda' && draft.kind === 'ayuda' && draft.tracking_hash
    && sameTrackingHash(report.tracking_hash, draft.tracking_hash);
  return { id: report.id, photos_saved: report.photos.length, ...(enabled ? { tracking_enabled: true } : {}) };
}

/** Se monta antes de los parsers de fotos y de los límites del alta y del resto de la API. */
export function createQuickReportStatusRouter(statusLimiter: RequestHandler): Router {
  const router = Router();
  const missing = (res: Response) => res.status(404).json({ error: 'No pudimos consultar ese pedido con esos datos.' });
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, private');
    next();
  }, statusLimiter);
  router.post('/', json({ limit: '1kb' }), async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body.id !== 'string' || !REPORT_ID.test(body.id)
      || typeof body.tracking_key !== 'string' || !TRACKING_KEY.test(body.tracking_key)) {
      missing(res);
      return;
    }
    try {
      await ensureLoaded();
      const report = reports.get(body.id);
      const digest = crypto.createHash('sha256').update(body.tracking_key, 'utf8').digest('hex');
      const matches = sameTrackingHash(report?.tracking_hash, digest);
      if (!matches || !report || report.kind !== 'ayuda' || report.archived_at) {
        missing(res);
        return;
      }
      res.json({ status: report.status, updated_at: report.updated_at });
    } catch {
      res.status(503).json({ error: 'No pudimos consultar el pedido. Intenta otra vez en un momento.' });
    }
  });
  const invalidBody: ErrorRequestHandler = (_err, _req, res, _next) => { missing(res); };
  router.use(invalidBody);
  router.use((_req, res) => { missing(res); });
  return router;
}

const INTAKE_CATEGORY: Record<string, string> = { via_cerrada: 'via', puente: 'via', deslizamiento: 'via' };

/** Canal privado: cualquiera envía, solo coordinación y administración leen. */
export function createQuickReportsRouter(submitLimiter: RequestHandler): Router {
  const router = Router();

  router.post('/', submitLimiter, async (req, res) => {
    try {
      const result = await submitQuickReport(req.body, req.ip ?? '');
      if ('error' in result) res.status(422).json({ error: result.error });
      else res.status(result.created ? 201 : 200).json(result.receipt);
    } catch (err) {
      storageError(res, err);
    }
  });

  // Todo lo que sigue exige credencial verificada en el servidor.
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const actor = requireOntologyAdmin(req, res);
    if (!actor) return;
    res.locals.actor = actor;
    next();
  });

  router.get('/', async (_req, res) => {
    try {
      await ensureLoaded();
      const items = [...reports.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json({ count: items.length, unreadable, reports: items.map(withoutTracking) });
    } catch (err) {
      storageError(res, err);
    }
  });

  /** Para la campana del panel: solo cantidades, sin datos de nadie. */
  router.get('/summary', async (_req, res) => {
    try {
      await ensureLoaded();
      const waiting = [...reports.values()].filter((r) => r.kind === 'ayuda' && r.status === 'nuevo' && !r.archived_at);
      const latest = waiting.reduce((max, r) => (r.created_at > max ? r.created_at : max), '');
      res.json({ waiting: waiting.length, latest });
    } catch (err) {
      storageError(res, err);
    }
  });

  router.param('id', async (_req, res, next, id: string) => {
    try {
      await ensureLoaded();
      if (reports.has(id)) next();
      else res.status(404).json({ error: 'Reporte no encontrado.' });
    } catch (err) {
      storageError(res, err);
    }
  });

  router.get('/:id/photos/:index', async (req, res) => {
    try {
      const photo = reports.get(req.params.id)?.photos[Number(req.params.index)];
      const body = photo ? await storage.get(photo.key) : null;
      if (!photo || !body) {
        res.status(404).json({ error: 'Foto no encontrada.' });
        return;
      }
      res.type(photo.type).send(body);
    } catch (err) {
      storageError(res, err);
    }
  });

  router.patch('/:id', async (req, res) => {
    const expectedRevision = readExpectedRevision(req.body?.expected_revision, res);
    if (expectedRevision === false) return;
    const { status, archived } = (req.body ?? {}) as { status?: QuickReportStatus; archived?: unknown };
    if (status !== undefined ? !STATUSES.has(status) : typeof archived !== 'boolean') {
      res.status(422).json({ error: 'Estado inválido.' });
      return;
    }
    try {
      const report = await change(req.params.id, actorLabel(res.locals.actor as ResolvedActor), (r) => {
        if (status !== undefined) return r.status === status ? null : { set: { status }, action: status };
        if (Boolean(r.archived_at) === archived) return null;
        return archived
          ? { set: { archived_at: new Date().toISOString() }, action: 'archivado' }
          : { set: { archived_at: null }, action: 'recuperado' };
      }, expectedRevision);
      if (!report) res.status(404).json({ error: 'Reporte no encontrado.' });
      else res.json({ report: withoutTracking(report) });
    } catch (err) {
      storageError(res, err);
    }
  });

  // Pasa un reporte a la cola editorial existente, sin teléfono, fotos ni coordenadas.
  router.post('/:id/publish', async (req, res) => {
    const expectedRevision = readExpectedRevision(req.body?.expected_revision, res);
    if (expectedRevision === false) return;
    try {
      const report = await change(req.params.id, actorLabel(res.locals.actor as ResolvedActor), (r) => {
        if (r.kind !== 'reporte' || r.published_code) return null;
        const { item } = createIntakeReport({
          raw_input: `${topicLabel(r.kind, r.topic)}: ${r.details || r.place || r.province}`,
          category: INTAKE_CATEGORY[r.topic] || 'alerta',
          province: r.province || null,
          address_or_ref: r.place || null,
          idempotency_key: `quick_${r.id}`,
        });
        return { set: { published_code: item.code }, action: 'a_revision' };
      }, expectedRevision);
      if (!report) res.status(404).json({ error: 'Reporte no encontrado.' });
      else if (report.kind !== 'reporte') res.status(422).json({ error: 'Los pedidos de ayuda son privados y no se publican.' });
      else res.json({ report: withoutTracking(report) });
    } catch (err) {
      storageError(res, err);
    }
  });

  // Lo normal es archivar. Borrar existe solo para cumplir cuando la persona pide que eliminen sus datos.
  router.delete('/:id', async (req, res) => {
    const actor = res.locals.actor as ResolvedActor;
    if (actor.role !== 'super_admin') {
      res.status(403).json({ error: 'Solo administración puede borrar un pedido. Puedes archivarlo.' });
      return;
    }
    const expectedRevision = readExpectedRevision(req.body?.expected_revision, res);
    if (expectedRevision === false) return;
    try {
      const done = await inTurn(async () => {
        const report = reports.get(req.params.id);
        if (!report) return null;
        checkRevision(report, expectedRevision);
        if (!report.archived_at) return false;
        const { id, idempotency_key } = report;
        // Solo quedan el código y la clave al azar: nada de la persona.
        if (idempotency_key) await storage.put(`erased/${id}.json`, Buffer.from(JSON.stringify({ id, idempotency_key })));
        await Promise.all(report.photos.map((p) => storage.remove(p.key)));
        await storage.remove(recordKey(id));
        if (idempotency_key) erased.set(idempotency_key, id);
        return reports.delete(id);
      });
      if (done === null) {
        res.status(404).json({ error: 'Reporte no encontrado.' });
        return;
      }
      if (!done) {
        res.status(409).json({ error: 'Archívalo primero.' });
        return;
      }
      appendAuditLog({
        actor_role: actor.role, actor_label: actorLabel(actor), ip: req.ip, user_agent: req.get('user-agent'),
        action: 'quick_report.erased', target_type: 'quick_report', target_id: req.params.id, note: 'Borrado definitivo a pedido de la persona.',
      });
      res.status(204).end();
    } catch (err) {
      storageError(res, err);
    }
  });

  return router;
}
