export type NeedCategory =
  | 'agua'
  | 'alimentos'
  | 'medicina'
  | 'ropa'
  | 'voluntarios'
  | 'logistica'
  | 'rescate'
  | 'energia'
  | 'albergue'
  | 'saneamiento'
  | 'salud_mental'
  | 'conectividad'
  | 'veterinaria';

export type EmergencyTypeId =
  | 'inundaciones'
  | 'deslizamientos'
  | 'actividad_volcanica'
  | 'sismo'
  | 'incendios_forestales'
  | 'energia_contingencia'
  | 'sanitaria'
  | 'otra';

export type EmergencyStatus =
  | 'pendiente_validacion'
  | 'activa_verificada'
  | 'en_monitoreo'
  | 'cerrada'
  | 'rechazada';

export type EmergencyAlertLevel = 'roja' | 'naranja' | 'amarilla' | 'blanca' | 'informativa';

export interface EmergencySourceRef {
  label: string;
  url: string;
  added_at: string;
}

export interface FederatedMediaRef {
  url: string;
  thumb_url?: string;
  caption?: string;
  source?: string;
  relevance?: number;
}

export interface RegisteredEmergency {
  id: string;
  code: string;
  title: string;
  category: EmergencyTypeId;
  alert_level: EmergencyAlertLevel;
  status: EmergencyStatus;
  provinces: string[];
  cantons: string;
  issuing_org: string;
  summary: string;
  event_date: string;
  sources: EmergencySourceRef[];
  recommended_categories: NeedCategory[];
  submitted_by_role: string;
  validated_by_role: string | null;
  validation_note: string | null;
  created_at: string;
  updated_at: string;
  media?: FederatedMediaRef[];
  photos?: FederatedMediaRef[];
}

export type FactCheckMediaKind = 'url' | 'imagen' | 'documento' | 'texto';

export type FactCheckVerdict =
  | 'en_revision'
  | 'verificado_real'
  | 'parcialmente_cierto'
  | 'fuera_de_contexto'
  | 'falso_manipulado';

export interface FactCheckAiAnalysis {
  risk_signal: 'bajo' | 'medio' | 'alto';
  observed_cues: string[];
  recommended_verdict: FactCheckVerdict;
  verification_questions: string[];
  summary: string;
  latency_ms: number;
}

export interface FactCheckItem {
  id: string;
  folio: string;
  headline: string;
  claim_summary: string;
  media_kind: FactCheckMediaKind;
  platform: string;
  source_url: string;
  file_name: string | null;
  file_mime: string | null;
  file_size_bytes: number | null;
  content_sha256: string;
  image_preview_data_url: string | null;
  province: string;
  emergency_id: string | null;
  verdict: FactCheckVerdict;
  explanation: string;
  reference_sources: EmergencySourceRef[];
  duplicate_of_folio: string | null;
  ai_analysis: FactCheckAiAnalysis | null;
  submitted_by_name: string;
  reviewed_by_role: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export type EntitySector = 'publico' | 'privado' | 'ciudadano' | 'ong';

export type DonorActorType = 'persona' | 'empresa' | 'organizacion';

export type DonorIntentType =
  | 'donar_bienes'
  | 'ofrecer_transporte'
  | 'equipo_rescate'
  | 'energia_conectividad'
  | 'voluntariado'
  | 'cuidado_animal';

export type DonationTrackingStatus =
  | 'comprometido'
  | 'almacenado'
  | 'en_transito'
  | 'recibido_en_destino'
  | 'entregado'
  | 'verificado';

export interface PreviewNeed {
  category: NeedCategory;
  item_name: string;
  urgency: 'critica' | 'alta' | 'media' | 'cubierta';
  quantity_needed: string;
}

export type CenterOperationalStatus =
  | 'activo'
  | 'casi_lleno'
  | 'saturado'
  | 'cerrado_temporal'
  | 'reubicado'
  /** Estaba activo y su confirmación venció. Lo calcula publishCenter: nadie lo pone a mano. */
  | 'por_confirmar';

/** De dónde sale la última confirmación de un centro. */
export type CenterConfirmationBasis = 'lista_institucional' | 'anuncio_institucional' | 'centro_o_equipo';

export type VerificationTier =
  | 'oficial'
  | 'centro'
  | 'medio'
  | 'ciudadano'
  | 'por_confirmar';

export interface RelocationRecord {
  from_address: string;
  to_address: string;
  changed_at: string;
  note?: string;
}

export interface PreviewCenter {
  slug: string;
  name: string;
  entity_type: string;
  sector: EntitySector;
  province: string;
  canton: string;
  address_line: string;
  operating_hours: string;
  operational_status: CenterOperationalStatus;
  capacity_level: 'alta' | 'media' | 'limitada';
  latitude: number;
  longitude: number;
  /** 'verificada': enlace oficial del Ministerio, código de ubicación, cruce de calles en OpenStreetMap o revisión del equipo al aprobar el centro. */
  location_precision?: 'verificada' | 'aproximada';
  public_phone?: string;
  official_source_url?: string;
  source_label?: string;
  verification_tier?: VerificationTier;
  last_confirmed_at?: string;
  ttl_hours?: number;
  confirmation_basis?: CenterConfirmationBasis;
  /** Los tres siguientes los calcula publishCenter al publicar (src/lib/centerConfirmation.ts). */
  confirmation_status?: 'vigente' | 'por_confirmar';
  confirmation_expires_at?: string;
  confirmation_note?: string;
  relocation_history?: RelocationRecord[];
  emergency_types: EmergencyTypeId[];
  accepted_types: NeedCategory[];
  /** Lo que recibe lo eligió quien gestiona el centro; ya no es la lista general de su institución. */
  accepts_confirmed?: true;
  /** Ejemplos del catálogo de recepción. Por sí solos no acreditan un pedido. */
  accepted_items?: string[];
  needs: PreviewNeed[];
  updates: { type: string; time: string; message: string }[];
  media?: FederatedMediaRef[];
  photos?: FederatedMediaRef[];
}

export function matchesCenterNeeds(center: PreviewCenter, category: string, urgency: string): boolean {
  if (!category && !urgency) return true;
  if (!urgency && center.accepted_types.some(type => type === category)) return true;
  return center.needs.some(n =>
    (!category || n.category === category) && (urgency ? n.urgency === urgency : n.urgency !== 'cubierta')
  );
}

export const SECTOR_PRIORITY_ORDER: Record<EntitySector, number> = {
  publico: 0,
  privado: 1,
  ong: 2,
  ciudadano: 3,
};

export function sortCentersByHierarchy(centers: PreviewCenter[]): PreviewCenter[] {
  const statusScore = (s: CenterOperationalStatus) => {
    if (s === 'activo') return 0;
    if (s === 'casi_lleno') return 1;
    if (s === 'reubicado') return 2;
    if (s === 'por_confirmar') return 3;
    if (s === 'saturado') return 4;
    return 5;
  };
  return [...centers].sort((a, b) => {
    const rankDiff = (SECTOR_PRIORITY_ORDER[a.sector] ?? 9) - (SECTOR_PRIORITY_ORDER[b.sector] ?? 9);
    if (rankDiff !== 0) return rankDiff;
    const officialDiff = (a.official_source_url ? 0 : 1) - (b.official_source_url ? 0 : 1);
    if (officialDiff !== 0) return officialDiff;
    const stDiff = statusScore(a.operational_status) - statusScore(b.operational_status);
    if (stDiff !== 0) return stDiff;
    return a.province.localeCompare(b.province, 'es');
  });
}

export interface NeedCategorySpec {
  id: NeedCategory;
  label: string;
  examples: string;
}

export const NEED_CATEGORIES: NeedCategorySpec[] = [
  { id: 'agua', label: 'Agua segura', examples: 'Botellones, pastillas potabilizadoras, filtros' },
  { id: 'alimentos', label: 'Alimentos', examples: 'No perecibles, fórmula infantil, kits familiares' },
  { id: 'medicina', label: 'Medicina e insumos', examples: 'Primeros auxilios, sales, insulina, repelente' },
  { id: 'albergue', label: 'Albergue y descanso', examples: 'Carpas, colchonetas, cobijas térmicas, lonas' },
  { id: 'saneamiento', label: 'Higiene y saneamiento', examples: 'Pañales, cloro, kits de aseo, baños portátiles' },
  { id: 'ropa', label: 'Ropa y calzado', examples: 'Botas de caucho, ponchos impermeables, abrigo' },
  { id: 'rescate', label: 'Equipos de rescate', examples: 'Chalecos, cuerdas, botes inflables, cascos, camillas' },
  { id: 'energia', label: 'Energía y combustible', examples: 'Generadores, baterías solares, linternas, diésel' },
  { id: 'conectividad', label: 'Conectividad y radios', examples: 'Radios VHF/UHF, Starlink, power banks, megáfonos' },
  { id: 'logistica', label: 'Transporte y logística', examples: 'Camionetas 4x4, camiones, estibas, cajas reforzadas' },
  { id: 'voluntarios', label: 'Voluntariado', examples: 'Paramédicos, brigadistas, clasificación, cocina' },
  { id: 'salud_mental', label: 'Salud mental', examples: 'Apoyo psicosocial, recreación infantil, contención' },
  { id: 'veterinaria', label: 'Cuidado animal', examples: 'Balanceado, agua para mascotas, transportadoras, curaciones' },
];

/** Lo que se puede llevar a un centro. */
export const DONATION_GOODS: NeedCategory[] = ['agua', 'alimentos', 'saneamiento', 'ropa', 'albergue', 'medicina', 'energia', 'veterinaria'];

export const NEED_CATEGORY_LABEL: Record<NeedCategory, string> = NEED_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<NeedCategory, string>
);

export const ENTITY_SECTOR_LABELS: Record<EntitySector, string> = {
  publico: 'Público / GAD',
  privado: 'Privado / Empresa',
  ciudadano: 'Ciudadano / Parroquia',
  ong: 'ONG / Humanitaria',
};

export interface EmergencyCategorySpec {
  id: EmergencyTypeId;
  label: string;
  shortLabel: string;
}

// Neutral taxonomy ONLY — never hardcode guessed or stale crisis resolutions.
export const EMERGENCY_CATEGORIES: EmergencyCategorySpec[] = [
  { id: 'inundaciones', label: 'Lluvias e inundaciones', shortLabel: 'Inundaciones' },
  { id: 'deslizamientos', label: 'Deslizamientos y movimientos en masa', shortLabel: 'Deslizamientos' },
  { id: 'actividad_volcanica', label: 'Actividad volcánica', shortLabel: 'Volcánica' },
  { id: 'sismo', label: 'Evento sísmico', shortLabel: 'Sismo' },
  { id: 'incendios_forestales', label: 'Incendios forestales', shortLabel: 'Incendios' },
  { id: 'energia_contingencia', label: 'Contingencia energética / servicios', shortLabel: 'Energía / servicios' },
  { id: 'sanitaria', label: 'Emergencia sanitaria', shortLabel: 'Sanitaria' },
  { id: 'otra', label: 'Otra emergencia validada', shortLabel: 'Otra' },
];

export const EMERGENCY_CATEGORY_LABELS: Record<EmergencyTypeId, string> = EMERGENCY_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<EmergencyTypeId, string>
);

export const EMERGENCY_STATUS_LABELS: Record<EmergencyStatus, string> = {
  pendiente_validacion: 'Pendiente de validación',
  activa_verificada: 'Activa y verificada',
  en_monitoreo: 'En monitoreo',
  cerrada: 'Cerrada',
  rechazada: 'Rechazada',
};

export const EMERGENCY_ALERT_LABELS: Record<EmergencyAlertLevel, string> = {
  roja: 'Alerta Roja',
  naranja: 'Alerta Naranja',
  amarilla: 'Alerta Amarilla',
  blanca: 'Alerta Blanca',
  informativa: 'Informativa',
};

export const FACT_CHECK_VERDICT_LABELS: Record<FactCheckVerdict, string> = {
  en_revision: 'En revisión',
  verificado_real: 'Verificado real',
  parcialmente_cierto: 'Parcialmente cierto',
  fuera_de_contexto: 'Fuera de contexto',
  falso_manipulado: 'Falso o manipulado',
};

export const ECUADOR_PROVINCES = [
  'Azuay',
  'Bolívar',
  'Cañar',
  'Carchi',
  'Chimborazo',
  'Cotopaxi',
  'El Oro',
  'Esmeraldas',
  'Galápagos',
  'Guayas',
  'Imbabura',
  'Loja',
  'Los Ríos',
  'Manabí',
  'Morona Santiago',
  'Napo',
  'Orellana',
  'Pastaza',
  'Pichincha',
  'Santa Elena',
  'Santo Domingo de los Tsáchilas',
  'Sucumbíos',
  'Tungurahua',
  'Zamora Chinchipe',
];

export const DONOR_INTENTS: { id: DonorIntentType; label: string; description: string; defaultCategories: NeedCategory[] }[] = [
  {
    id: 'donar_bienes',
    label: 'Donar insumos o bienes',
    description: 'Agua, alimentos, medicinas, ropa, kits de higiene o albergue.',
    defaultCategories: ['agua', 'alimentos', 'medicina', 'saneamiento', 'albergue', 'ropa'],
  },
  {
    id: 'ofrecer_transporte',
    label: 'Transporte y flota',
    description: 'Camionetas 4x4, camiones, bodegas temporales o logística de envío.',
    defaultCategories: ['logistica'],
  },
  {
    id: 'equipo_rescate',
    label: 'Equipos y soporte de rescate',
    description: 'Botas, cuerdas, botes, iluminación, cascos o brigadas técnicas.',
    defaultCategories: ['rescate', 'voluntarios'],
  },
  {
    id: 'energia_conectividad',
    label: 'Energía y comunicaciones',
    description: 'Generadores, paneles solares, radios VHF, baterías o internet móvil.',
    defaultCategories: ['energia', 'conectividad'],
  },
  {
    id: 'voluntariado',
    label: 'Voluntariado o salud',
    description: 'Paramédicos, psicólogos, clasificación de cajas o apoyo operativo.',
    defaultCategories: ['voluntarios', 'salud_mental'],
  },
  {
    id: 'cuidado_animal',
    label: 'Ayuda veterinaria / mascotas',
    description: 'Balanceado, atención veterinaria, jaulas o refugio temporal.',
    defaultCategories: ['veterinaria'],
  },
];

export const DONATION_STATUS_LABELS: Record<DonationTrackingStatus, string> = {
  comprometido: 'Comprometido',
  almacenado: 'Almacenado',
  en_transito: 'En tránsito',
  recibido_en_destino: 'Recibido en destino',
  entregado: 'Entregado',
  verificado: 'Verificado',
};

export const BALANCE_UNITS = {
  cajas: 'caja', kits: 'kit', paquetes: 'paquete', unidades: 'unidad', kg: 'kg', litros: 'litro',
} as const;

export function balanceQuantity(count: number, unit: keyof typeof BALANCE_UNITS): string {
  return `${count} ${count === 1 ? BALANCE_UNITS[unit] : unit}`;
}

/** Corte de bodega para un producto y una unidad. Los compromisos excluyen lo recibido. */
export interface DonationBalance {
  unit: keyof typeof BALANCE_UNITS;
  requested: number;
  committed: number;
  received: number;
  to_receive: number;
  unassigned: number;
  reported_by: 'bodega' | 'coordinacion';
  confirmed_at: string;
  expires_at: string;
  urgency: Exclude<PreviewNeed['urgency'], 'cubierta'>;
}

export interface PriorityMatchItem {
  center_slug: string;
  center_name: string;
  sector: EntitySector;
  entity_type: string;
  province: string;
  canton: string;
  address_line: string;
  operating_hours: string;
  operational_status: PreviewCenter['operational_status'];
  capacity_level: PreviewCenter['capacity_level'];
  public_phone?: string;
  emergency_types: EmergencyTypeId[];
  matched_need?: PreviewNeed | null;
  balance?: DonationBalance;
  priority_score: number;
  priority_band: 'critica' | 'alta' | 'media';
  reasons: string[];
}

export interface DonationLot {
  folio: string;
  actor_type: DonorActorType;
  donor_name: string;
  /** La persona pidió que se vea su nombre. Sin esto, el público lee "Anónimo". */
  donor_public?: boolean;
  intent: DonorIntentType;
  category: NeedCategory;
  item_description: string;
  quantity: string;
  origin_province: string;
  target_center_slug: string;
  target_center_name: string;
  target_province: string;
  priority_score: number;
  priority_reason: string;
  status: DonationTrackingStatus;
  short_url: string;
  created_at: string;
  updated_at: string;
  history: { status: DonationTrackingStatus; timestamp: string; note: string }[];
  qr_confirmation?: {
    confirmed_at: string;
    /** Solo para el equipo: la respuesta pública no los trae. */
    receiver_name?: string;
    receiver_note?: string | null;
    has_signature: boolean;
    source_mode: 'online' | 'offline_sync';
  };
}

export interface IntelligenceFeedEntry {
  id: string;
  source_name: string;
  source_kind: 'rss_oficial' | 'emergencia_validada' | 'verificacion_periodistica' | 'lnd_verificado';
  source_group?: 'publico' | 'privado' | 'verificacion';
  source_status: 'live_rss' | 'validated_registry';
  emergency_type: EmergencyTypeId;
  alert_level: EmergencyAlertLevel | 'monitoreo';
  province: string;
  title: string;
  summary: string;
  url: string;
  published_at: string;
  verdict?: FactCheckVerdict;
}

// Sample centers intentionally removed for clean production.
// Only verified official sources (MTDH, Asamblea Nacional) and curated submissions enter the app.
export const VERIFIED_SAMPLE_CENTERS: PreviewCenter[] = [];

export interface OfficialBulletinItem {
  id: string;
  media_tier: 'nacional' | 'provincial' | 'cantonal';
  scope_label: string;
  organization: string;
  severity: 'informativo' | 'alerta' | 'urgente';
  title: string;
  body: string;
  published_at: string;
}
