import type { HelpType } from '../src/types/centerHelp.ts';
import crypto from 'node:crypto';
import { EL_NINO_2026_RECORDS, type CuratedTimelineRecord } from './elNino2026Seed.ts';
import {
  bootstrapAutoEdges,
  computeImpactPreview,
  getDefaultTtl,
  getFlowForCategory,
  getInitialStateForCategory,
  isKnownCategory,
  validateActionForItem,
  type ImpactPreviewResult,
} from './ontologyRegistry.ts';
import { verifyOntologyEdgesAgainstData } from './graphVerify.ts';
import { redactSensitiveData } from './sourcesStore.ts';
import { loadPersisted, mergeSavedWithSeeds, refreshUntouched, savePersisted } from './persistence.ts';
import { relabelSources } from './sourceLabels.ts';
import { BANK_ACCOUNT, ID_CARD } from './plainText.ts';
import { isAllClear, severityOf, type LiveReport } from './liveReports.ts';

export type IntakeFlow = 'centros' | 'necesidades' | 'vias_alertas';

export type IntakeCategory = string;

export type IntakeOperationalStatus = string;

export type IntakeCurationState =
  | 'en_cola'
  | 'aprobado'
  | 'por_confirmar'
  | 'descartado';

export type IntakeVerificationTier =
  | 'oficial'
  | 'centro'
  | 'medio'
  | 'ciudadano'
  | 'por_confirmar';

export interface IntakeSourceRef {
  url: string;
  label: string;
  added_at: string;
}

export interface IntakeRelocationEvent {
  from_address: string;
  to_address: string;
  changed_at: string;
  note?: string;
}

export interface IntakeItem {
  id: string;
  code: string;
  idempotency_key: string | null;
  flow: IntakeFlow;
  category: IntakeCategory;
  title: string;
  raw_text: string;
  summary: string;
  province: string;
  city: string;
  address_or_ref: string | null;
  latitude: number | null;
  longitude: number | null;
  public_contact: string | null;
  operating_hours: string | null;
  items_or_capacity: string | null;
  /** Lo que el lugar entrega a la gente («Dónde hay ayuda»). */
  help_types?: HelpType[];
  alternate_route: string | null;
  /** Número de la troncal que nombra la fuente (E20): el mapa público dibuja su trazado. */
  route_ref?: string;
  flyer_image_data_url: string | null;
  ocr_text: string | null;
  text_incomplete: boolean;
  noise_flag: string | null;
  redacted_flags: string[];
  sources: IntakeSourceRef[];
  source_published_at: string;
  last_confirmed_at: string;
  ttl_hours: number;
  operational_status: IntakeOperationalStatus;
  curation_state: IntakeCurationState;
  verification_tier: IntakeVerificationTier;
  relocation_history: IntakeRelocationEvent[];
  possible_duplicate_of: string | null;
  merged_from_ids: string[];
  curator_note: string | null;
  /** Entró solo, desde los reportes en vivo. Mientras `updated_at` sea igual a `created_at`, nadie del equipo lo revisó. */
  live_report?: boolean;
  created_at: string;
  updated_at: string;
}

export interface EnrichedIntakeItem extends IntakeItem {
  hours_since_confirmed: number;
  is_stale: boolean;
  freshness_label: string;
}

const TTL_BY_CATEGORY: Record<IntakeCategory, number> = {
  via: 6,
  alerta: 6,
  necesidad: 12,
  acopio: 48,
  albergue: 48,
  organizacion: 48,
};

function flowForCategory(cat: IntakeCategory): IntakeFlow {
  return getFlowForCategory(cat);
}

function mapSeedTier(rec: CuratedTimelineRecord): IntakeVerificationTier {
  if (rec.verification_status === 'verificado_oficial') return 'oficial';
  if (rec.verification_status === 'reportado_medio') return 'medio';
  if (rec.confidence === 'baja') return 'por_confirmar';
  return 'ciudadano';
}

function mapSeedOperationalStatus(rec: CuratedTimelineRecord): IntakeOperationalStatus {
  if (rec.operational_status) return rec.operational_status;
  const txt = `${rec.title} ${rec.items_or_capacity || ''} ${rec.summary}`.toLowerCase();
  if (rec.category === 'via') {
    if (txt.includes('cerrada') || txt.includes('cerrado') || txt.includes('bloquead') || txt.includes('colaps')) {
      return 'cerrada_total';
    }
    if (txt.includes('parcial') || txt.includes('un carril') || txt.includes('restringid')) {
      return 'paso_parcial';
    }
    if (txt.includes('habilitad') || txt.includes('abierta')) return 'habilitada';
    return 'en_evaluacion';
  }
  if (rec.category === 'alerta') {
    if (txt.includes('levantada') || txt.includes('finaliz')) return 'levantada';
    if (txt.includes('roja') || txt.includes('crític') || txt.includes('critic') || txt.includes('evacua')) {
      return 'escalada';
    }
    return 'vigente';
  }
  if (rec.category === 'necesidad') {
    if (txt.includes('cubierta') || txt.includes('entregad')) return 'cubierta';
    if (txt.includes('en atención') || txt.includes('en camino')) return 'en_atencion';
    return 'abierta';
  }
  if (rec.category === 'organizacion') {
    if (txt.includes('pausa')) return 'en_pausa';
    if (txt.includes('reubicad')) return 'reubicado';
    return 'activo';
  }
  if (txt.includes('cerrada') || txt.includes('cerrado')) return 'cerrado_temporal';
  if (txt.includes('al límite') || txt.includes('saturad') || txt.includes('sin cupo')) return 'saturado';
  if (txt.includes('casi lleno')) return 'casi_lleno';
  if (txt.includes('reubicad')) return 'reubicado';
  return 'activo';
}

function normalizeTextForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractPhoneDigits(raw: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/(?:\+?593|0)9?\d{8}/);
  return match ? match[0].replace(/\D/g, '').slice(-9) : null;
}

function extractFirstUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>'"]+/i);
  return m ? m[0].replace(/[),.;]+$/, '') : null;
}

function detectNoiseFlag(text: string): string | null {
  const lower = text.toLowerCase();
  const hasOperationalKeyword =
    /(acopio|albergue|donaci|agua|alimento|medicina|botas|vía|via |puente|cerrad|inundaci|deslizamiento|evacua|ayuda|necesit|voluntari|rescate|inamhi|coe|ecu 911|sngr)/.test(
      lower
    );
  const looksLikePolitics =
    /(culpa del gobierno|voten|elecciones|campaña electoral|corruptos|partido político|oposición)/.test(lower);
  if (looksLikePolitics && !hasOperationalKeyword) {
    return 'posible_opinion_politica';
  }
  const looksLikePureRepost = /^(rt\s+@\w+:)/i.test(text.trim()) && !hasOperationalKeyword;
  if (looksLikePureRepost) {
    return 'solo_repost';
  }
  return null;
}

function detectCategoryFromText(text: string): IntakeCategory {
  const lower = text.toLowerCase();
  if (/(vía |via |puente|carretera|cerrad|paso habilitado|deslizamiento.*km|tramo)/.test(lower)) return 'via';
  if (/(inamhi|alerta|pleamar|desbordamiento|sirena|umbral)/.test(lower)) return 'alerta';
  if (/(albergue|refugio|familias alojadas)/.test(lower)) return 'albergue';
  if (/(acopio|reciben|recepción|recepcion|donaciones en|punto solidario)/.test(lower)) return 'acopio';
  if (/(necesit|urge|faltan|auxilio|sos |maquinaria|botas|repelente)/.test(lower)) return 'necesidad';
  return 'acopio';
}

function detectProvinceFromText(text: string): { province: string; city: string } {
  const lower = text.toLowerCase();
  const pairs: Array<[string, string, string]> = [
    ['san vicente', 'Manabí', 'San Vicente'],
    ['manta', 'Manabí', 'Manta'],
    ['portoviejo', 'Manabí', 'Portoviejo'],
    ['canoa', 'Manabí', 'Canoa'],
    ['chone', 'Manabí', 'Chone'],
    ['bahía', 'Manabí', 'Bahía de Caráquez'],
    ['bahia', 'Manabí', 'Bahía de Caráquez'],
    ['guayaquil', 'Guayas', 'Guayaquil'],
    ['durán', 'Guayas', 'Durán'],
    ['duran', 'Guayas', 'Durán'],
    ['nobol', 'Guayas', 'Nobol'],
    ['milagro', 'Guayas', 'Milagro'],
    ['el empalme', 'Guayas', 'El Empalme'],
    ['quito', 'Pichincha', 'Quito'],
    ['cuenca', 'Azuay', 'Cuenca'],
    ['ambato', 'Tungurahua', 'Ambato'],
    ['machala', 'El Oro', 'Machala'],
    ['babahoyo', 'Los Ríos', 'Babahoyo'],
    ['quevedo', 'Los Ríos', 'Quevedo'],
    ['esmeraldas', 'Esmeraldas', 'Esmeraldas'],
    ['colonche', 'Santa Elena', 'Colonche'],
    ['salinas', 'Santa Elena', 'Salinas'],
    ['guaranda', 'Bolívar', 'Guaranda'],
    ['santo domingo', 'Santo Domingo de los Tsáchilas', 'Santo Domingo'],
  ];
  for (const [needle, prov, city] of pairs) {
    if (lower.includes(needle)) return { province: prov, city };
  }
  return { province: 'Por confirmar', city: 'Por confirmar' };
}

function sanitizeOperationalContact(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(BANK_ACCOUNT, '[CUENTA OMITIDA]')
    .replace(ID_CARD, '[C.I. OMITIDA]')
    .trim();
  return cleaned ? cleaned.slice(0, 120) : null;
}

const EXACT_POINTS = new Map(EL_NINO_2026_RECORDS.filter((r) => r.location_precision === 'lugar').map((r) => [`in_seed_${r.id}`, r]));

/** ¿El punto marca el edificio mismo? Si el equipo movió el punto en el panel, ya no es el que se comprobó. */
export function hasExactPoint(item: Pick<IntakeItem, 'id' | 'latitude' | 'longitude'>): boolean {
  const seed = EXACT_POINTS.get(item.id);
  return !!seed && seed.latitude === item.latitude && seed.longitude === item.longitude;
}

function seedFromPublicElNino(): IntakeItem[] {
  const out: IntakeItem[] = [];
  for (const rec of EL_NINO_2026_RECORDS) {
    // STRICTLY exclude Phase 2 protected records
    if (!rec.is_public || rec.category === 'protegido_fase_2') continue;
    const cat = rec.category as IntakeCategory;
    // El centro de la ciudad no es el lugar: sin punto propio, sale solo en la lista.
    const exact = rec.location_precision !== 'ciudad';
    out.push({
      id: `in_seed_${rec.id}`,
      code: `REC-${rec.id.toUpperCase()}`,
      idempotency_key: `seed_${rec.id}`,
      flow: flowForCategory(cat),
      category: cat,
      title: rec.title,
      raw_text: rec.summary,
      summary: rec.summary,
      province: rec.province || 'Por confirmar',
      city: rec.city && rec.city !== 'No indicada' ? rec.city : 'Por confirmar',
      address_or_ref: rec.address_or_ref,
      latitude: exact ? rec.latitude ?? null : null,
      longitude: exact ? rec.longitude ?? null : null,
      public_contact: rec.public_contact,
      operating_hours: rec.operating_hours,
      items_or_capacity: rec.items_or_capacity,
      ...(rec.help_types ? { help_types: rec.help_types } : {}),
      alternate_route: rec.alternate_route,
      ...(rec.route_ref ? { route_ref: rec.route_ref } : {}),
      flyer_image_data_url: null,
      ocr_text: null,
      text_incomplete: false,
      noise_flag: null,
      redacted_flags: [],
      sources: [
        {
          url: rec.source_uri,
          label: rec.source_name,
          added_at: rec.published_at,
        },
        ...(rec.earlier ?? []).map((e) => ({ url: e.source_uri, label: e.source_name, added_at: e.published_at })),
      ],
      source_published_at: rec.published_at,
      last_confirmed_at: rec.published_at,
      ttl_hours: TTL_BY_CATEGORY[cat] || getDefaultTtl(cat),
      operational_status: mapSeedOperationalStatus(rec),
      curation_state: rec.merged_into ? 'descartado' : rec.needs_verification ? 'por_confirmar' : 'aprobado',
      verification_tier: mapSeedTier(rec),
      relocation_history: [],
      possible_duplicate_of: null,
      merged_from_ids: [],
      curator_note: rec.verification_note,
      created_at: rec.reviewed_at ?? rec.published_at,
      updated_at: rec.reviewed_at ?? rec.published_at,
    });
  }
  return out;
}

const intakeStore: IntakeItem[] = seedFromPublicElNino();

function persistIntakeState(): void {
  savePersisted<IntakeItem[]>('intake', intakeStore);
}

const savedIntake = loadPersisted<IntakeItem[]>('intake');
if (Array.isArray(savedIntake) && savedIntake.length > 0) {
  const validSaved = savedIntake.filter((item) => item && typeof item.id === 'string');
  // El número de la troncal sale del código, como la ubicación de las vías: llega aunque el registro ya esté guardado.
  const routes = new Map(intakeStore.flatMap((i) => (i.route_ref ? [[i.id, i.route_ref] as const] : [])));
  const withRoutes = refreshUntouched(intakeStore, validSaved).map(relabelSources).map((item) => (routes.has(item.id) ? { ...item, route_ref: routes.get(item.id) } : item));
  const merged = mergeSavedWithSeeds(intakeStore, withRoutes);
  intakeStore.splice(0, intakeStore.length, ...merged);
}

bootstrapAutoEdges(intakeStore);
verifyOntologyEdgesAgainstData(intakeStore);

function findPossibleDuplicate(candidate: {
  url?: string | null;
  public_contact?: string | null;
  address_or_ref?: string | null;
  title?: string;
  excludeId?: string;
}): string | null {
  const normUrl = candidate.url ? candidate.url.trim().toLowerCase().replace(/\/+$/, '') : '';
  const phone = extractPhoneDigits(candidate.public_contact || null);
  const normAddr = normalizeTextForMatch(candidate.address_or_ref || '');
  const normTitle = normalizeTextForMatch(candidate.title || '');

  for (const item of intakeStore) {
    if (item.curation_state === 'descartado') continue;
    if (candidate.excludeId && item.id === candidate.excludeId) continue;

    if (normUrl && item.sources.some((s) => s.url.trim().toLowerCase().replace(/\/+$/, '') === normUrl)) {
      return item.code;
    }
    if (phone) {
      const existingPhone = extractPhoneDigits(item.public_contact);
      if (existingPhone && existingPhone === phone) {
        return item.code;
      }
    }
    if (normAddr.length >= 12) {
      const existingAddr = normalizeTextForMatch(item.address_or_ref || '');
      if (existingAddr && (existingAddr === normAddr || existingAddr.includes(normAddr) || normAddr.includes(existingAddr))) {
        return item.code;
      }
    }
    if (normTitle.length >= 14) {
      const existingTitle = normalizeTextForMatch(item.title);
      if (existingTitle === normTitle) {
        return item.code;
      }
    }
  }
  return null;
}

function enrichItem(item: IntakeItem, nowMs: number): EnrichedIntakeItem {
  const confirmedMs = new Date(item.last_confirmed_at).getTime();
  const hours = Number.isNaN(confirmedMs) ? 999 : Math.max(0, (nowMs - confirmedMs) / 3_600_000);
  const rounded = Math.round(hours * 10) / 10;
  const isStale = hours > item.ttl_hours;
  const freshnessLabel = isStale
    ? `Sin confirmar desde hace ${Math.floor(hours)} h (TTL ${item.ttl_hours} h)`
    : `Confirmado hace ${hours < 1 ? 'menos de 1 h' : `${Math.floor(hours)} h`} (vigente)`;
  return {
    ...item,
    hours_since_confirmed: rounded,
    is_stale: isStale,
    freshness_label: freshnessLabel,
  };
}

export function listIntakeItems(filters?: {
  flow?: string;
  curation_state?: string;
  province?: string;
  include_discarded?: boolean;
}): {
  items: EnrichedIntakeItem[];
  counts: {
    en_cola: number;
    aprobado: number;
    por_confirmar: number;
    descartado: number;
    stale: number;
    centros: number;
    necesidades: number;
    vias_alertas: number;
  };
} {
  const nowMs = Date.now();
  const allEnriched = intakeStore.map((i) => enrichItem(i, nowMs));

  const counts = {
    en_cola: 0,
    aprobado: 0,
    por_confirmar: 0,
    descartado: 0,
    stale: 0,
    centros: 0,
    necesidades: 0,
    vias_alertas: 0,
  };
  for (const item of allEnriched) {
    counts[item.curation_state] += 1;
    if (item.curation_state !== 'descartado') {
      counts[item.flow] += 1;
      if (item.is_stale) counts.stale += 1;
    }
  }

  const flow = (filters?.flow || '').trim();
  const state = (filters?.curation_state || '').trim();
  const prov = (filters?.province || '').trim().toLowerCase();
  const includeDiscarded = filters?.include_discarded === true;

  const filtered = allEnriched
    .filter((i) => {
      if (!includeDiscarded && state !== 'descartado' && i.curation_state === 'descartado') return false;
      if (flow && i.flow !== flow) return false;
      if (state && i.curation_state !== state) return false;
      if (prov && i.province.toLowerCase() !== prov) return false;
      return true;
    })
    // Fresh items first, stale items pushed lower (never deleted!)
    .sort((a, b) => {
      if (a.is_stale !== b.is_stale) return a.is_stale ? 1 : -1;
      const stateRank = (s: IntakeCurationState) =>
        s === 'en_cola' ? 0 : s === 'aprobado' ? 1 : s === 'por_confirmar' ? 2 : 3;
      const sDiff = stateRank(a.curation_state) - stateRank(b.curation_state);
      if (sDiff !== 0) return sDiff;
      return new Date(b.last_confirmed_at).getTime() - new Date(a.last_confirmed_at).getTime();
    });

  return { items: filtered, counts };
}

export function createIntakeReport(input: {
  raw_input: string;
  source_url?: string | null;
  category?: IntakeCategory;
  address_or_ref?: string | null;
  public_contact?: string | null;
  province?: string | null;
  city?: string | null;
  flyer_image_data_url?: string | null;
  ocr_text?: string | null;
  idempotency_key?: string | null;
  source_published_at?: string | null;
  note_tweet?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}): { item: EnrichedIntakeItem; deduplicated: boolean } {
  const key = input.idempotency_key?.trim() || null;
  if (key) {
    const existing = intakeStore.find((i) => i.idempotency_key === key);
    if (existing) {
      return { item: enrichItem(existing, Date.now()), deduplicated: true };
    }
  }

  const combinedText = [input.note_tweet, input.raw_input, input.ocr_text].filter(Boolean).join('\n').trim();
  const detectedUrl = input.source_url?.trim() || extractFirstUrl(combinedText) || '';
  const red = redactSensitiveData(combinedText);
  const safeText = red.sanitized;

  const isXPost = /https?:\/\/(?:x|twitter)\.com\//i.test(detectedUrl);
  const looksTruncated = /(?:\.\.\.|…)\s*$/.test(safeText.trim()) || (isXPost && !input.note_tweet && safeText.length >= 260 && safeText.length <= 290);

  const detectedLoc = detectProvinceFromText(`${safeText} ${input.address_or_ref || ''}`);
  const province = input.province?.trim() || detectedLoc.province;
  const city = input.city?.trim() || detectedLoc.city;

  if (input.category && !isKnownCategory(input.category)) {
    throw new Error(`Categoría desconocida «${input.category}». No se trata como centro de acopio.`);
  }
  const category = input.category || detectCategoryFromText(safeText);
  if (!isKnownCategory(category)) {
    throw new Error(`Categoría desconocida «${category}». No se trata como centro de acopio.`);
  }
  const cleanContact = sanitizeOperationalContact(input.public_contact || null);
  const noiseFlag = detectNoiseFlag(safeText);

  const firstLine = safeText.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() || '';
  const title = firstLine
    ? firstLine.replace(/https?:\/\/\S+/g, '').trim().slice(0, 96) || 'Reporte ciudadano en revisión'
    : input.flyer_image_data_url
      ? 'Flyer enviado para revisión humana'
      : 'Reporte ciudadano en revisión';

  const nowIso = new Date().toISOString();
  const dupOf = findPossibleDuplicate({
    url: detectedUrl || null,
    public_contact: cleanContact,
    address_or_ref: input.address_or_ref || null,
    title,
  });

  const record: IntakeItem = {
    id: `in_${crypto.randomBytes(5).toString('hex')}`,
    code: `REP-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    idempotency_key: key,
    flow: flowForCategory(category),
    category,
    title,
    raw_text: safeText.slice(0, 2000),
    summary: safeText.slice(0, 500) || 'Imagen de flyer pendiente de lectura humana.',
    province,
    city,
    address_or_ref: input.address_or_ref?.trim().slice(0, 220) || null,
    latitude: typeof input.latitude === 'number' && Number.isFinite(input.latitude) ? input.latitude : null,
    longitude: typeof input.longitude === 'number' && Number.isFinite(input.longitude) ? input.longitude : null,
    public_contact: cleanContact,
    operating_hours: null,
    items_or_capacity: null,
    alternate_route: null,
    flyer_image_data_url: input.flyer_image_data_url || null,
    ocr_text: redactSensitiveData(input.ocr_text?.trim() ?? '').sanitized.slice(0, 2000) || null,
    text_incomplete: looksTruncated,
    noise_flag: noiseFlag,
    redacted_flags: red.flags.filter((f) => f !== 'telefono_oculto'),
    sources: detectedUrl
      ? [{ url: detectedUrl, label: isXPost ? 'Publicación X' : 'Enlace reportado', added_at: nowIso }]
      : [],
    source_published_at: input.source_published_at?.trim() || nowIso,
    last_confirmed_at: nowIso,
    ttl_hours: getDefaultTtl(category),
    operational_status: getInitialStateForCategory(category),
    curation_state: noiseFlag ? 'descartado' : 'en_cola',
    verification_tier: 'por_confirmar',
    relocation_history: [],
    possible_duplicate_of: dupOf,
    merged_from_ids: [],
    curator_note: noiseFlag
      ? `Filtrado automático por ruido (${noiseFlag}). Un curador puede reabrirlo si aporta datos operativos.`
      : looksTruncated
        ? 'Texto posiblemente truncado (límite de post); abrir enlace original o completar texto completo antes de publicar.'
        : null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  intakeStore.unshift(record);
  persistIntakeState();
  return { item: enrichItem(record, Date.now()), deduplicated: false };
}

function performIntakeActionInternal(
  id: string,
  input: {
    action:
      | 'confirm_active'
      | 'approve'
      | 'mark_needs_verification'
      | 'update_status'
      | 'transition_state'
      | 'merge_into'
      | 'discard'
      | 'edit_fields';
    actor_role: string;
    operational_status?: IntakeOperationalStatus;
    target_state?: string;
    verification_tier?: IntakeVerificationTier;
    new_address?: string;
    alternate_route?: string;
    double_confirmed?: boolean;
    province?: string;
    city?: string;
    address_or_ref?: string;
    public_contact?: string;
    operating_hours?: string;
    source_url?: string;
    source_label?: string;
    target_code?: string;
    note?: string;
    latitude?: number | null;
    longitude?: number | null;
  }
):
  | { item: EnrichedIntakeItem; impact_preview?: ImpactPreviewResult; error?: undefined; requires_double_confirm?: undefined }
  | { error: string; item?: undefined; requires_double_confirm?: boolean; impact_preview?: ImpactPreviewResult } {
  const item = intakeStore.find((i) => i.id === id || i.code === id);
  if (!item) return { error: 'Reporte no encontrado.' };
  if (!isKnownCategory(item.category)) {
    return { error: `Categoría desconocida «${item.category}». No se trata como centro de acopio.` };
  }

  const nowIso = new Date().toISOString();

  if (input.action === 'confirm_active') {
    item.last_confirmed_at = nowIso;
    item.operational_status = getInitialStateForCategory(item.category);
    item.updated_at = nowIso;
    item.curator_note = input.note?.trim().slice(0, 240) || `Confirmado vigente por ${input.actor_role}.`;
    return { item: enrichItem(item, Date.now()) };
  }

  if (input.action === 'approve') {
    const candidateSource = input.source_url?.trim();
    if (candidateSource) {
      if (!item.sources.some((s) => s.url === candidateSource)) {
        item.sources.push({
          url: candidateSource,
          label: input.source_label?.trim() || 'Fuente añadida en curación',
          added_at: nowIso,
        });
      }
    }
    if (item.sources.length === 0) {
      return { error: 'Se requiere un enlace a la fuente para publicar un registro.' };
    }
    item.curation_state = 'aprobado';
    item.verification_tier = input.verification_tier || (item.verification_tier === 'por_confirmar' ? 'ciudadano' : item.verification_tier);
    item.last_confirmed_at = nowIso;
    item.updated_at = nowIso;
    if (input.province?.trim()) item.province = input.province.trim().slice(0, 60);
    if (input.city?.trim()) item.city = input.city.trim().slice(0, 60);
    if (input.address_or_ref?.trim()) item.address_or_ref = input.address_or_ref.trim().slice(0, 220);
    if (input.public_contact !== undefined) item.public_contact = sanitizeOperationalContact(input.public_contact);
    if (input.operating_hours?.trim()) item.operating_hours = input.operating_hours.trim().slice(0, 120);
    if (typeof input.latitude === 'number' && Number.isFinite(input.latitude) && typeof input.longitude === 'number' && Number.isFinite(input.longitude)) {
      item.latitude = input.latitude;
      item.longitude = input.longitude;
    }
    item.curator_note = input.note?.trim().slice(0, 240) || `Aprobado por ${input.actor_role}.`;
    return { item: enrichItem(item, Date.now()) };
  }

  if (input.action === 'mark_needs_verification') {
    item.curation_state = 'por_confirmar';
    item.verification_tier = 'por_confirmar';
    item.updated_at = nowIso;
    item.curator_note = input.note?.trim().slice(0, 240) || 'Marcado como por confirmar.';
    return { item: enrichItem(item, Date.now()) };
  }

  if (input.action === 'update_status' || input.action === 'transition_state') {
    const nextState = (input.target_state || input.operational_status || '').trim();
    if (!nextState) return { error: 'Falta el estado destino.' };

    const validation = validateActionForItem(item.category, item.operational_status, nextState);
    if (!validation.valid) {
      return { error: validation.error || 'Transición inválida para este tipo operativo.' };
    }

    const impact = computeImpactPreview(item, nextState, intakeStore);
    if (impact.requires_double_confirm && !input.double_confirmed) {
      return {
        error:
          impact.confirm_reason ||
          'Esta acción requiere doble confirmación humana antes de ejecutarse.',
        requires_double_confirm: true,
        impact_preview: impact,
      };
    }

    const reqField = validation.action?.required_field || 'none';
    if (reqField === 'new_address' && !input.new_address?.trim()) {
      return { error: 'Indica la nueva dirección o referencia antes de confirmar la reubicación.' };
    }
    if (reqField === 'alternate_route' && nextState === 'cerrada_total' && !input.alternate_route?.trim() && !input.note?.trim()) {
      return { error: 'Para cerrar una vía totalmente indica causa o ruta alterna.' };
    }

    if (nextState === 'reubicado' && input.new_address?.trim()) {
      item.relocation_history.unshift({
        from_address: item.address_or_ref || item.city || 'Dirección anterior no precisada',
        to_address: input.new_address.trim().slice(0, 220),
        changed_at: nowIso,
        note: input.note?.trim().slice(0, 200),
      });
      item.address_or_ref = input.new_address.trim().slice(0, 220);
    }
    if (input.alternate_route?.trim()) {
      item.alternate_route = input.alternate_route.trim().slice(0, 220);
    }
    item.operational_status = nextState;
    item.last_confirmed_at = nowIso;
    item.updated_at = nowIso;
    const baseNote = input.note?.trim() || input.alternate_route?.trim() || '';
    if (baseNote) {
      item.curator_note = `[${input.actor_role}${input.double_confirmed ? ' · 2x conf.' : ''}] ${baseNote.slice(0, 210)}`;
    }
    return { item: enrichItem(item, Date.now()), impact_preview: impact };
  }

  if (input.action === 'merge_into') {
    const targetCode = input.target_code?.trim() || item.possible_duplicate_of || '';
    const target = intakeStore.find((i) => i.code === targetCode || i.id === targetCode);
    if (!target) return { error: 'Registro destino no encontrado para fusionar.' };
    if (target.id === item.id) return { error: 'No se puede fusionar un registro consigo mismo.' };
    for (const s of item.sources) {
      if (!target.sources.some((ts) => ts.url === s.url)) {
        target.sources.push(s);
      }
    }
    target.merged_from_ids.push(item.code);
    target.last_confirmed_at = nowIso;
    target.updated_at = nowIso;
    item.curation_state = 'descartado';
    item.curator_note = `Fusionado en ${target.code} conservando todas sus fuentes.`;
    item.updated_at = nowIso;
    return { item: enrichItem(target, Date.now()) };
  }

  if (input.action === 'edit_fields') {
    if (input.province?.trim()) item.province = input.province.trim().slice(0, 60);
    if (input.city?.trim()) item.city = input.city.trim().slice(0, 60);
    if (input.address_or_ref !== undefined) item.address_or_ref = input.address_or_ref.trim().slice(0, 220) || null;
    if (input.public_contact !== undefined) item.public_contact = sanitizeOperationalContact(input.public_contact);
    if (input.operating_hours !== undefined) item.operating_hours = input.operating_hours.trim().slice(0, 120) || null;
    if (input.latitude === null && input.longitude === null) {
      item.latitude = null;
      item.longitude = null;
    } else if (typeof input.latitude === 'number' && Number.isFinite(input.latitude) && typeof input.longitude === 'number' && Number.isFinite(input.longitude)) {
      item.latitude = input.latitude;
      item.longitude = input.longitude;
    }
    if (input.source_url?.trim() && !item.sources.some((s) => s.url === input.source_url!.trim())) {
      item.sources.push({
        url: input.source_url.trim(),
        label: input.source_label?.trim() || 'Fuente agregada',
        added_at: nowIso,
      });
    }
    item.updated_at = nowIso;
    return { item: enrichItem(item, Date.now()) };
  }

  // discard
  item.curation_state = 'descartado';
  item.updated_at = nowIso;
  item.curator_note = input.note?.trim().slice(0, 240) || `Descartado por ${input.actor_role}.`;
  return { item: enrichItem(item, Date.now()) };
}

export function performIntakeAction(
  ...args: Parameters<typeof performIntakeActionInternal>
): ReturnType<typeof performIntakeActionInternal> {
  const result = performIntakeActionInternal(...args);
  if (!result.error) persistIntakeState();
  return result;
}

/** El medio que lo publicó, si entró solo y nadie del equipo lo revisó todavía. */
export const unreviewedSource = (i: IntakeItem): string | null =>
  i.live_report && i.updated_at === i.created_at ? i.sources[0]?.label ?? null : null;

const PAUSED = 'Los reportes en vivo están en pausa: apruébalo para que salga en público.';

function liveItem(r: LiveReport, id: string, review: string | null): IntakeItem {
  return {
    id,
    code: `VIVO-${id.slice('in_live_'.length).toUpperCase()}`,
    idempotency_key: id,
    flow: flowForCategory(r.category),
    category: r.category,
    title: r.title,
    raw_text: r.summary,
    summary: r.summary,
    province: r.province,
    city: r.city,
    address_or_ref: r.address_or_ref,
    latitude: null,
    longitude: null,
    public_contact: null,
    operating_hours: null,
    items_or_capacity: null,
    alternate_route: null,
    flyer_image_data_url: null,
    ocr_text: null,
    text_incomplete: false,
    noise_flag: null,
    redacted_flags: [],
    sources: [{ url: r.source_uri, label: r.source_name, added_at: r.published_at }],
    source_published_at: r.published_at,
    last_confirmed_at: r.published_at,
    ttl_hours: TTL_BY_CATEGORY[r.category],
    operational_status: r.operational_status,
    curation_state: review ? 'por_confirmar' : 'aprobado',
    verification_tier: 'medio',
    relocation_history: [],
    possible_duplicate_of: null,
    merged_from_ids: [],
    curator_note: review,
    live_report: true,
    created_at: r.published_at,
    updated_at: r.published_at,
  };
}

const noteKey = (url: string, title: string) => `${url} ${normalizeTextForMatch(title)}`;
/** Lo que los registros del código decían antes de actualizarse. */
const SUPERSEDED = new Set(EL_NINO_2026_RECORDS.flatMap((r) => (r.earlier ?? []).map((e) => noteKey(e.source_uri, e.title))));

/**
 * Guarda los reportes en vivo. Un peligro sale en público enseguida; una buena noticia (la vía se abrió, la alerta
 * bajó) espera a una persona en la cola del equipo. Lo que el equipo ya tocó o descartó no se cambia: si empeora,
 * el reporte nuevo también espera en la cola. En pausa, nada sale en público sin que alguien lo apruebe.
 */
export function importLiveReports(reports: LiveReport[], paused = false): number {
  let changed = 0;
  for (const i of intakeStore) {
    const waiting = i.curation_state === 'por_confirmar' && i.curator_note === PAUSED;
    if (!i.live_report || i.updated_at !== i.created_at || (paused ? i.curation_state !== 'aprobado' : !waiting)) continue;
    i.curation_state = paused ? 'por_confirmar' : 'aprobado';
    i.curator_note = paused ? PAUSED : null;
    changed++;
  }
  const direct = paused ? PAUSED : null;
  const add = (item: IntakeItem) => {
    if (intakeStore.some((i) => i.id === item.id)) return;
    intakeStore.push(item);
    changed++;
  };
  for (const r of reports) {
    const id = `in_live_${r.id}`;
    const n = intakeStore.findIndex((i) => i.id === id);
    const known = intakeStore[n];
    if (known && Date.parse(r.published_at) <= Date.parse(known.source_published_at)) continue;
    // Un PR ya trajo algo más nuevo sobre esto: el aviso viejo no vuelve a salir junto al corregido
    if (!known && SUPERSEDED.has(noteKey(r.source_uri, r.title))) continue;
    // Ya llegó por un PR con la misma nota
    if (!known && intakeStore.some((i) => i.category === r.category && normalizeTextForMatch(i.title) === normalizeTextForMatch(r.title)
      && i.sources.some((s) => s.url === r.source_uri))) continue;

    const change = known ? severityOf(r.category, r.operational_status) - severityOf(r.category, known.operational_status) : 0;
    const touched = known && known.updated_at !== known.created_at;
    const wait = (what: string) => add(liveItem(r, `${id}-cambio-${Date.parse(r.published_at)}`,
      `Dice que ${what}: confírmalo antes de publicarlo.${known ? ` Es sobre ${known.code}.` : ''}`));
    if (isAllClear(r) || change < 0) {
      wait('mejoró');
    } else if (!known) {
      add(liveItem(r, id, direct));
    } else if (touched) {
      if (change > 0) wait('empeoró');
    } else {
      const next = liveItem(r, id, direct);
      next.sources.push(...known.sources.filter((s) => s.url !== r.source_uri));
      intakeStore[n] = next;
      changed++;
    }
  }
  if (changed) persistIntakeState();
  return changed;
}

export function getPublicIntakeForFeeds(): EnrichedIntakeItem[] {
  const nowMs = Date.now();
  return intakeStore
    .filter((i) => i.curation_state === 'aprobado' && i.sources.length > 0)
    .map((i) => enrichItem(i, nowMs));
}

export function listAllIntakeItemsRaw(): IntakeItem[] {
  return [...intakeStore];
}

export function findIntakeItemByIdOrCode(idOrCode: string): IntakeItem | null {
  return intakeStore.find((i) => i.id === idOrCode || i.code === idOrCode) || null;
}

export function previewIntakeTransitionImpact(idOrCode: string, targetState: string): ImpactPreviewResult | null {
  const item = findIntakeItemByIdOrCode(idOrCode);
  if (!item) return null;
  return computeImpactPreview(item, targetState, intakeStore);
}
