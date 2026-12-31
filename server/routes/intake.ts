import { type Express } from 'express';
import { actorLabel, resolveActor } from '../auth/actor.ts';
import { isTeam } from '../auth/routeGuards.ts';
import { listEmergencies } from '../editorialStore.ts';
import { PUBLIC_EL_NINO_RECORDS } from '../elNino2026Seed.ts';
import { appendAuditLog } from '../governanceStore.ts';
import {
  createIntakeReport,
  importLiveReports,
  type IntakeCategory,
  type IntakeOperationalStatus,
  type IntakeVerificationTier,
  listIntakeItems,
  performIntakeAction,
  unreviewedSource,
} from '../intakeStore.ts';
import { createLiveReports, LIVE_REPORTS_URL } from '../liveReports.ts';
import { isKnownCategory, listEntityTypes } from '../ontologyRegistry.ts';
import { buildHistory } from '../publicHistory.ts';
import { validateSafePublicHttpsUrl } from '../safeUrls.ts';
import { redactSensitiveData } from '../sourcesStore.ts';
import { INTAKE_CURATOR_ROLES } from './common.ts';

/** Reportes que llegan y lo que ya se revisó. */

const INTAKE_VALID_CATEGORIES = new Set<IntakeCategory>([
  'acopio',
  'albergue',
  'necesidad',
  'organizacion',
  'alerta',
  'via',
]);

const INTAKE_VALID_STATUSES = new Set<IntakeOperationalStatus>([
  'activo',
  'casi_lleno',
  'saturado',
  'cerrado_temporal',
  'reubicado',
]);

const INTAKE_VALID_TIERS = new Set<IntakeVerificationTier>([
  'oficial',
  'centro',
  'medio',
  'ciudadano',
  'por_confirmar',
]);

function validateFlyerDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=\r\n]+$/.test(trimmed)) {
    return null;
  }
  if (trimmed.length > 2_000_000) return null; // ~1.5 MB binary max
  return trimmed;
}

function redactPublicContacts(value: string) {
  return redactSensitiveData(value).sanitized
    .replace(/\+\d(?:[\s().-]*\d){7,14}\b/g, '[TELÉFONO REDACTADO]')
    .replace(/(?:\+?593[\s().-]*|\b0)(?:9(?:[\s().-]*\d){8}|[2-7](?:[\s().-]*\d){7})\b/g, '[TELÉFONO REDACTADO]')
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[CORREO OMITIDO]');
}

function publicListText(value: string | null): string | null {
  if (!value) return value;
  return redactPublicContacts(value.replace(/(?:https?:\/\/|(?:www\.)?wa\.me\/)\S+/gi, '[ENLACE OMITIDO]'));
}

type IntakeCoordinates =
  | { provided: false }
  | { provided: true; latitude: number | null; longitude: number | null }
  | { error: string };

function readIntakeCoordinates(rawLat: unknown, rawLng: unknown): IntakeCoordinates {
  const missing = (value: unknown) => value === undefined || value === null || value === '';
  if (missing(rawLat) && missing(rawLng)) {
    // Ambos en null quitan el punto (edit_fields); si no vienen, no se toca.
    if (rawLat === null && rawLng === null) return { provided: true, latitude: null, longitude: null };
    return { provided: false };
  }
  if (missing(rawLat) || missing(rawLng)) {
    return { error: 'Coordenadas inválidas: envía latitud y longitud dentro de Ecuador.' };
  }
  const latitude = typeof rawLat === 'number' ? rawLat : Number(rawLat);
  const longitude = typeof rawLng === 'number' ? rawLng : Number(rawLng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !(latitude > -5.2 && latitude < 1.8 && longitude > -92.3 && longitude < -75)) {
    return { error: 'Coordenadas inválidas: envía latitud y longitud dentro de Ecuador.' };
  }
  return { provided: true, latitude, longitude };
}

const REOPENED_ROAD_MS = 48 * 3_600_000;
/** Vías y alertas urgentes sin esperar un despliegue. En pruebas y desarrollo no se lee nada, salvo que se indique la dirección. */
const checkLiveReports = createLiveReports({
  url: process.env.LIVE_REPORTS_URL ?? (process.env.NODE_ENV === 'production' ? LIVE_REPORTS_URL : ''),
  save: importLiveReports,
});

export function registerHistoryRoute(app: Express): void {
  /** Qué ha pasado con las vías y las alertas, con lo que ya terminó. */
  app.get('/api/public/history', (_req, res) => {
    const { items } = listIntakeItems({ curation_state: 'aprobado', include_discarded: false });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ generated_at: new Date().toISOString(), events: buildHistory(items, PUBLIC_EL_NINO_RECORDS, redactPublicContacts) });
  });
}

export function registerIntakeRoutes(app: Express): void {
  app.get('/api/public/reviewed', async (_req, res) => {
    // La primera visita tras 10 minutos espera la lectura, pero poco: la lista nunca depende de ella
    await Promise.race([checkLiveReports(), new Promise((resolve) => setTimeout(resolve, 1_500))]);
    const { items } = listIntakeItems({ curation_state: 'aprobado', include_discarded: false });
    const now = Date.now();
    // Una vía que se reabrió interesa unos días; después ya es la vía de siempre.
    const reopened = (i: (typeof items)[number]) => i.category === 'via' && i.operational_status === 'habilitada'
      && i.verification_tier !== 'por_confirmar' && now - Date.parse(i.last_confirmed_at) < REOPENED_ROAD_MS;
    // Una alerta que ya es emergencia sale en su propia lista. Si el equipo la cerró allí, no debe volver por aquí.
    const emergencies = new Set(listEmergencies({ includeUnvalidated: true }).map((e) => e.id));
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      generated_at: new Date().toISOString(),
      items: items
        .filter((i) =>
          (i.category === 'alerta' && ['vigente', 'en_monitoreo', 'escalada'].includes(i.operational_status) && !emergencies.has(i.id.replace(/^in_/, 'emg_'))) ||
          ((i.category === 'albergue' || i.category === 'acopio') && i.operational_status === 'activo') ||
          (i.category === 'necesidad' && i.operational_status === 'abierta') ||
          (i.category === 'via' && ['cerrada', 'cerrada_total', 'paso_parcial'].includes(i.operational_status)) ||
          reopened(i)
        )
        .map((i) => {
          // La nota que contó el cierre no prueba la reapertura: vale solo una fuente agregada al reabrirla.
          const sources = reopened(i) ? i.sources.filter((s) => Date.parse(s.added_at) >= Date.parse(i.last_confirmed_at) - 600_000) : i.sources;
          const source = sources.find(({ url }) => {
            try {
              const parsed = new URL(url);
              if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return false;
              if (/(^|\.)(wa\.me|whatsapp\.com)\.?$/i.test(parsed.hostname)) return false;
              const decoded = decodeURIComponent(url);
              const query = [...parsed.searchParams.values()].join(' ');
              return redactPublicContacts(decoded) === decoded && redactPublicContacts(query) === query;
            } catch {
              return false;
            }
          });
          return {
            id: i.id,
            category: i.category,
            operational_status: i.operational_status,
            curation_state: 'aprobado',
            title: publicListText(i.title),
            summary: publicListText(i.summary),
            city: publicListText(i.city),
            province: publicListText(i.province),
            address_or_ref: publicListText(i.address_or_ref),
            latitude: i.latitude,
            longitude: i.longitude,
            items_or_capacity: publicListText(i.items_or_capacity),
            verification_tier: i.verification_tier,
            last_confirmed_at: i.last_confirmed_at,
            ttl_hours: i.ttl_hours,
            operating_hours: publicListText(i.operating_hours),
            alternate_route: publicListText(i.alternate_route),
            sources: source ? [{ url: source.url }] : [],
            help_types: i.help_types ?? null,
            // El número de la troncal, para dibujar la carretera de la vía en el mapa.
            route_ref: i.route_ref ?? null,
            // Entró solo: la app dice quién lo publicó y que falta revisarlo.
            unreviewed_source: publicListText(unreviewedSource(i)),
          };
        }),
    });
  });

  app.get('/api/v1/intake', (req, res) => {
    void checkLiveReports();
    const flow = typeof req.query.flow === 'string' ? req.query.flow : undefined;
    // Lo que nadie ha revisado puede traer teléfonos y fotos: solo lo ve el equipo
    const team = isTeam(req);
    const curationState = !team ? 'aprobado' : typeof req.query.curation_state === 'string' ? req.query.curation_state : undefined;
    const province = typeof req.query.province === 'string' ? req.query.province : undefined;
    const includeDiscarded = team && (req.query.include_discarded === 'true' || req.query.include_discarded === '1');

    const result = listIntakeItems({
      flow,
      curation_state: curationState,
      province,
      include_discarded: includeDiscarded,
    });

    res.json({
      timezone: 'America/Guayaquil',
      phase2_excluded: true,
      ttl_policy_hours: { vias_y_alertas: 6, necesidades: 12, acopios_y_albergues: 48 },
      ...result,
      items: team
        ? result.items
        : result.items.map((i) => ({ ...i, raw_text: '', ocr_text: null, flyer_image_data_url: null, curator_note: null, idempotency_key: null })),
    });
  });

  app.post('/api/v1/intake', (req, res) => {
    const body = req.body ?? {};
    const rawInput = typeof body.raw_input === 'string' ? body.raw_input.trim() : '';
    const sourceUrl = typeof body.source_url === 'string' ? body.source_url.trim() : '';
    const ocrText = typeof body.ocr_text === 'string' ? body.ocr_text.trim() : '';
    const flyerDataUrl = validateFlyerDataUrl(body.flyer_image_data_url);

    if (!rawInput && !sourceUrl && !flyerDataUrl && !ocrText) {
      res.status(422).json({
        error: 'Pega al menos un enlace, un texto corto o una foto del flyer. No se exige cédula, RUC ni coordenadas.',
      });
      return;
    }

    if (sourceUrl) {
      const check = validateSafePublicHttpsUrl(sourceUrl);
      if (!check.valid) {
        res.status(422).json({ error: `Enlace inválido: ${check.reason}` });
        return;
      }
    }

    const coords = readIntakeCoordinates(body.latitude, body.longitude);
    if ('error' in coords) {
      res.status(422).json({ error: coords.error });
      return;
    }

    const idemHeader = req.get('Idempotency-Key') || (typeof body.idempotency_key === 'string' ? body.idempotency_key : '');
    const catRaw = typeof body.category === 'string' ? body.category.trim().toLowerCase() : '';
    const dynamicTypeIds = new Set(listEntityTypes().map((t) => t.id));
    if (catRaw && !INTAKE_VALID_CATEGORIES.has(catRaw as IntakeCategory) && !dynamicTypeIds.has(catRaw) && !isKnownCategory(catRaw)) {
      res.status(422).json({ error: `Categoría desconocida «${catRaw}». No se trata como centro de acopio.` });
      return;
    }
    const category =
      catRaw && (INTAKE_VALID_CATEGORIES.has(catRaw as IntakeCategory) || dynamicTypeIds.has(catRaw) || isKnownCategory(catRaw))
        ? (catRaw as IntakeCategory)
        : undefined;

    try {
    const created = createIntakeReport({
      raw_input: rawInput,
      source_url: sourceUrl || null,
      category,
      address_or_ref: typeof body.address_or_ref === 'string' ? body.address_or_ref : null,
      public_contact: typeof body.public_contact === 'string' ? body.public_contact : null,
      province: typeof body.province === 'string' ? body.province : null,
      city: typeof body.city === 'string' ? body.city : null,
      flyer_image_data_url: flyerDataUrl,
      ocr_text: ocrText || null,
      note_tweet: typeof body.note_tweet === 'string' ? body.note_tweet : null,
      idempotency_key: idemHeader || null,
      source_published_at: typeof body.source_published_at === 'string' ? body.source_published_at : null,
      ...(coords.provided ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
    });

    res.status(created.deduplicated ? 200 : 201).json(created);
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.post('/api/v1/intake/:id/action', (req, res) => {
    const body = req.body ?? {};
    const actor = resolveActor(req);
    const actorRole = actor.role;
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    const allowedActions = new Set([
      'confirm_active',
      'approve',
      'mark_needs_verification',
      'update_status',
      'transition_state',
      'merge_into',
      'discard',
      'edit_fields',
    ]);
    if (!allowedActions.has(action)) {
      res.status(422).json({ error: 'Acción de curación no válida.' });
      return;
    }

    // Todas cambian lo publicado o devuelven el reporte completo, con su contacto
    if (!actor.authenticated || !INTAKE_CURATOR_ROLES.has(actorRole)) {
      res.status(actor.authenticated ? 403 : 401).json({
        error: 'Se requiere credencial de curación válida para esta acción. El rol declarado por el cliente no autoriza.',
      });
      return;
    }

    const nextStatusRaw =
      typeof body.target_state === 'string' && body.target_state.trim()
        ? body.target_state.trim()
        : typeof body.operational_status === 'string'
          ? body.operational_status.trim()
          : '';
    const tierRaw = typeof body.verification_tier === 'string' ? body.verification_tier.trim() : '';
    const tier = INTAKE_VALID_TIERS.has(tierRaw as IntakeVerificationTier)
      ? (tierRaw as IntakeVerificationTier)
      : undefined;

    if (typeof body.source_url === 'string' && body.source_url.trim()) {
      const check = validateSafePublicHttpsUrl(body.source_url.trim());
      if (!check.valid) {
        res.status(422).json({ error: `source_url inválido: ${check.reason}` });
        return;
      }
    }

    const coords = readIntakeCoordinates(body.latitude, body.longitude);
    if ('error' in coords) {
      res.status(422).json({ error: coords.error });
      return;
    }

    const outcome = performIntakeAction(req.params.id, {
      action: action as
        | 'confirm_active'
        | 'approve'
        | 'mark_needs_verification'
        | 'update_status'
        | 'transition_state'
        | 'merge_into'
        | 'discard'
        | 'edit_fields',
      actor_role: actorRole,
      operational_status: nextStatusRaw || undefined,
      target_state: nextStatusRaw || undefined,
      verification_tier: tier,
      new_address: typeof body.new_address === 'string' ? body.new_address : undefined,
      alternate_route: typeof body.alternate_route === 'string' ? body.alternate_route : undefined,
      double_confirmed: Boolean(body.double_confirmed),
      province: typeof body.province === 'string' ? body.province : undefined,
      city: typeof body.city === 'string' ? body.city : undefined,
      address_or_ref: typeof body.address_or_ref === 'string' ? body.address_or_ref : undefined,
      public_contact: typeof body.public_contact === 'string' ? body.public_contact : undefined,
      operating_hours: typeof body.operating_hours === 'string' ? body.operating_hours : undefined,
      source_url: typeof body.source_url === 'string' ? body.source_url : undefined,
      source_label: typeof body.source_label === 'string' ? body.source_label : undefined,
      target_code: typeof body.target_code === 'string' ? body.target_code : undefined,
      note: typeof body.note === 'string' ? body.note : undefined,
      ...(coords.provided ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
    });

    if (outcome.error !== undefined) {
      res.status(outcome.requires_double_confirm ? 409 : 422).json({
        error: outcome.error,
        requires_double_confirm: Boolean(outcome.requires_double_confirm),
        impact_preview: outcome.impact_preview || null,
      });
      return;
    }

    appendAuditLog({
      actor_role: actorRole,
      actor_label: actorLabel(actor),
      ip: req.ip,
      user_agent: req.get('user-agent'),
      action: `intake.${action}`,
      target_type: 'intake',
      target_id: outcome.item.code,
      note: `Reporte: ${outcome.item.curation_state}, ${outcome.item.operational_status}.`,
    });
    res.json(outcome);
  });
}
