import crypto from 'node:crypto';
import { setAsideDiscarded } from './discardedRecords.ts';
import { loadPersisted, savePersisted } from './persistence.ts';
import { redactSensitiveData } from './sourcesStore.ts';

export interface A2AResearchSubmission {
  id: string;
  folio: string;
  agent_id: string;
  app_name: string;
  category: 'acopio' | 'albergue' | 'necesidad' | 'organizacion' | 'alerta' | 'via';
  title: string;
  summary: string;
  province: string;
  city: string;
  address_or_ref: string | null;
  public_contact: string | null;
  source_uri: string;
  published_at_utc5: string;
  confidence: 'alta' | 'media' | 'baja';
  needs_verification: boolean;
  verification_note: string | null;
  content_sha256: string;
  redacted_flags: string[];
  status: 'cuarentena_a2a' | 'verificado_humano' | 'rechazado';
  authenticated_by_token: boolean;
  received_at: string;
}

const a2aReportsStore: A2AResearchSubmission[] = [];

const SNAPSHOT = 'a2a_reports';
const CATEGORIES = new Set(['acopio', 'albergue', 'necesidad', 'organizacion', 'alerta', 'via']);
const discardedReports: unknown[] = [];
const isText = (value: unknown) => typeof value === 'string';
const isTextOrNull = (value: unknown) => value === null || typeof value === 'string';

/** Un reporte que no se reconoce por completo se aparta: corregirlo a ciegas podría publicar algo sin revisar. */
function isValidReport(raw: unknown): raw is A2AResearchSubmission {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    [r.id, r.folio, r.agent_id, r.app_name, r.title, r.summary, r.province, r.city, r.source_uri, r.published_at_utc5].every(isText) &&
    r.id !== '' &&
    [r.address_or_ref, r.public_contact, r.verification_note].every(isTextOrNull) &&
    CATEGORIES.has(r.category as string) &&
    ['alta', 'media', 'baja'].includes(r.confidence as string) &&
    ['cuarentena_a2a', 'verificado_humano', 'rechazado'].includes(r.status as string) &&
    typeof r.needs_verification === 'boolean' &&
    typeof r.authenticated_by_token === 'boolean' &&
    typeof r.content_sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(r.content_sha256) &&
    Array.isArray(r.redacted_flags) &&
    r.redacted_flags.every(isText) &&
    isText(r.received_at) &&
    !Number.isNaN(Date.parse(r.received_at as string))
  );
}

function hydrateReports(): void {
  const saved = loadPersisted<unknown>(SNAPSHOT);
  if (saved === null) return;
  for (const row of Array.isArray(saved) ? saved : [saved]) {
    if (isValidReport(row) && !a2aReportsStore.some((r) => r.id === row.id)) a2aReportsStore.push({ ...row, redacted_flags: [...row.redacted_flags] });
    else discardedReports.push(row);
  }
  if (discardedReports.length > 0) {
    console.error(`[persistencia] Reportes A2A: ${discardedReports.length} registro(s) no válidos se ignoraron.`);
  }
}

hydrateReports();

function saveReports(): boolean {
  if (!setAsideDiscarded(SNAPSHOT, discardedReports)) return false;
  discardedReports.length = 0;
  return savePersisted<A2AResearchSubmission[]>(SNAPSHOT, a2aReportsStore);
}

export function buildA2ARules() {
  return {
    version: '2026.1',
    protocol: 'A2A / JSON-LD / LANDDY .lnd 1.1',
    mandatory_invariants: [
      'Nunca inventar coordenadas, horarios, teléfonos ni cantidades: si un dato falta en la fuente, enviarlo como null y marcar needs_verification: true.',
      'Conservar contactos operativos públicos publicados intencionalmente por entidades o centros de acopio (no son PII privada).',
      'JAMÁS transcribir cuentas bancarias personales ni cédulas en payloads públicos ni feeds .lnd.',
      'JAMÁS incluir nombres, fotografías o teléfonos de personas desaparecidas o menores (Fase 2 aislada).',
      'Toda entrega A2A entra como status: cuarentena_a2a y exige revisión humana antes de cambiar un estado oficial.',
      'Adjuntar source_uri (HTTPS), published_at_utc5 (ISO-8601 -05:00) y hash SHA-256 verificable.',
      'Para archivos .lnd usar hashes SHA-256 completos (64 hex chars) e IDs sin barra diagonal (ej. centro-quito-cumanda).',
    ],
    accepted_categories: ['acopio', 'albergue', 'necesidad', 'organizacion', 'alerta', 'via'],
    blocked_categories: ['desaparecido_protegido', 'cuenta_bancaria_personal', 'opiniones_politicas'],
    authentication: {
      header: 'Authorization: Bearer pq_aec_live_...',
      required_scope: 'a2a:research',
      manage_tokens_ui: 'Paquidermus y A2A → Gestor de Apps y Tokens',
    },
  };
}

export function buildA2AAgentCard(origin: string) {
  return {
    name: 'ayudaecuador.online — Hub de Verificación y Datos Abiertos',
    description:
      'Backend de gestión humanitaria verificada para Ecuador. Acepta reportes estructurados de agentes de investigación en tiempo real con reglas antifraude y compuerta humana obligatoria.',
    url: origin,
    version: '2.0.0',
    timezone: 'America/Guayaquil (UTC-5)',
    authentication: {
      schemes: ['bearer'],
      registration_ui: `${origin}/#paquidermus`,
    },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      stateTransitionHistory: true,
    },
    endpoints: {
      rules: `${origin}/api/v1/a2a/rules.json`,
      submit_report: `${origin}/api/v1/a2a/reports`,
      list_reports: `${origin}/api/v1/a2a/reports`,
      timeline: `${origin}/api/v1/timeline`,
      centers_lnd: `${origin}/api/v1/public/centers.lnd`,
      offline_pack_lnd: `${origin}/api/v1/public/offline-pack.lnd`,
      centers_csv: `${origin}/api/v1/public/centers.csv`,
      alerts_json_feed: `${origin}/api/v1/public/alerts.json`,
    },
    skills: [
      {
        id: 'submit_verified_field_report',
        name: 'Enviar reporte estructurado de investigación',
        description: 'Registra acopios, vías cerradas, alertas o necesidades verificables en cuarentena con SHA-256.',
      },
      {
        id: 'query_ecuador_timeline',
        name: 'Consultar línea de tiempo unificada',
        description: 'Lee eventos recientes ordenados por hora UTC-5 filtrables por provincia y categoría.',
      },
    ],
  };
}

export function listA2AReports(): A2AResearchSubmission[] {
  return [...a2aReportsStore];
}

export function submitA2AReport(input: {
  agent_id: string;
  app_name: string;
  category: A2AResearchSubmission['category'];
  title: string;
  summary: string;
  province: string;
  city: string;
  address_or_ref?: string | null;
  public_contact?: string | null;
  source_uri: string;
  published_at_utc5: string;
  confidence: 'alta' | 'media' | 'baja';
  needs_verification?: boolean;
  verification_note?: string | null;
  authenticated_by_token: boolean;
}): A2AResearchSubmission | 'not_saved' {
  const redSummary = redactSensitiveData(input.summary);
  // Keep public operational contact untouched if flagged as bank/CI; redact bank/CI patterns
  const cleanContact = input.public_contact
    ? input.public_contact
        .replace(/(cuenta\s*(?:de\s*)?(?:ahorros?|corriente)?\s*[:#-]?\s*)(\d[\d\s-]{6,18}\d)/gi, '[CUENTA OMITIDA]')
        .replace(/(c\.?\s?i\.?\s*[:#-]?\s*)(\d{10})/gi, '[C.I. OMITIDA]')
        .trim()
        .slice(0, 120)
    : null;

  const missingKeyFields = !input.city.trim() || !input.address_or_ref?.trim();
  const sha = crypto
    .createHash('sha256')
    .update(`${input.source_uri}|${input.title}|${redSummary.sanitized}|${input.published_at_utc5}`, 'utf8')
    .digest('hex');

  const record: A2AResearchSubmission = {
    id: `a2a_${crypto.randomBytes(5).toString('hex')}`,
    folio: `A2A-EC-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    agent_id: input.agent_id.trim().slice(0, 64),
    app_name: input.app_name.trim().slice(0, 80),
    category: input.category,
    title: input.title.trim().slice(0, 140),
    summary: redSummary.sanitized.slice(0, 600),
    province: input.province.trim().slice(0, 60),
    city: input.city.trim().slice(0, 60) || 'Por precisar',
    address_or_ref: input.address_or_ref?.trim().slice(0, 220) || null,
    public_contact: cleanContact,
    source_uri: input.source_uri.trim(),
    published_at_utc5: input.published_at_utc5.trim(),
    confidence: input.confidence,
    needs_verification: Boolean(input.needs_verification) || missingKeyFields,
    verification_note:
      input.verification_note?.trim().slice(0, 220) ||
      (missingKeyFields ? 'Falta ciudad o referencia exacta; revisar antes de publicar.' : null),
    content_sha256: sha,
    redacted_flags: redSummary.flags.filter((f) => f !== 'telefono_oculto'),
    status: 'cuarentena_a2a',
    authenticated_by_token: input.authenticated_by_token,
    received_at: new Date().toISOString(),
  };

  a2aReportsStore.unshift(record);
  if (!saveReports()) {
    a2aReportsStore.shift();
    return 'not_saved';
  }
  return record;
}
