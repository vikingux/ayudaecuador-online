import crypto from 'node:crypto';
import { EL_NINO_2026_RECORDS } from './elNino2026Seed.ts';
import { loadPersisted, mergeSavedWithSeeds, refreshUntouched, savePersisted } from './persistence.ts';
import { relabelHistory } from './sourceLabels.ts';

export type InfraCategory =
  | 'dano_estructural'
  | 'via_colapsada'
  | 'puente_afectado'
  | 'maquinaria_pesada'
  | 'socorro_rescate'
  | 'apoyo_aereo';

export type InfraUrgency = 'critica' | 'alta' | 'media' | 'baja';

export type InfraStatus = 'reportado' | 'en_evaluacion' | 'atendido' | 'cerrado';

export interface InfraHistoryEvent {
  status: InfraStatus;
  timestamp: string;
  actor_role: string;
  note: string;
}

export interface InfrastructureReport {
  id: string;
  folio: string;
  idempotency_key: string | null;
  category: InfraCategory;
  title: string;
  description: string;
  urgency: InfraUrgency;
  province: string;
  canton: string;
  latitude: number;
  longitude: number;
  /** Qué tan exacta es la ubicación, en palabras de quien lee. */
  location_note?: string;
  /** Número de la troncal que nombra la fuente (E20): el mapa público dibuja su trazado. */
  route_ref?: string;
  address_reference?: string | null;
  source_uri?: string | null;
  evidence_url: string | null;
  evidence_sha256: string | null;
  status: InfraStatus;
  assigned_entity: string | null;
  source_mode: 'online' | 'offline_sync';
  created_at: string;
  updated_at: string;
  history: InfraHistoryEvent[];
}

export const INFRA_CATEGORIES: Array<{ id: InfraCategory; label: string }> = [
  { id: 'dano_estructural', label: 'Daños estructurales' },
  { id: 'via_colapsada', label: 'Vías colapsadas' },
  { id: 'puente_afectado', label: 'Puentes afectados' },
  { id: 'maquinaria_pesada', label: 'Maquinaria pesada' },
  { id: 'socorro_rescate', label: 'Socorro y rescate' },
  { id: 'apoyo_aereo', label: 'Apoyo aéreo (helicóptero)' },
];

const VALID_CATS = new Set<InfraCategory>(INFRA_CATEGORIES.map((c) => c.id));
const VALID_URG = new Set<InfraUrgency>(['critica', 'alta', 'media', 'baja']);
const VALID_STATUS = new Set<InfraStatus>(['reportado', 'en_evaluacion', 'atendido', 'cerrado']);

export function isValidInfraCategory(raw: unknown): raw is InfraCategory {
  return VALID_CATS.has(String(raw || '') as InfraCategory);
}

export function isValidInfraUrgency(raw: unknown): raw is InfraUrgency {
  return VALID_URG.has(String(raw || '') as InfraUrgency);
}

export function isValidInfraStatus(raw: unknown): raw is InfraStatus {
  return VALID_STATUS.has(String(raw || '') as InfraStatus);
}

function seedElNinoRoads(): InfrastructureReport[] {
  const byId = new Map(EL_NINO_2026_RECORDS.map((r) => [r.id, r]));
  const defs: Array<{
    seedId: string;
    folio: string;
    category: InfraCategory;
    urgency: InfraUrgency;
    status: InfraStatus;
    lat: number;
    lng: number;
    where: string;
    assigned: string | null;
  }> = [
    { seedId: 'v-03', folio: 'INF-EC-2026-V03', category: 'via_colapsada', urgency: 'critica', status: 'en_evaluacion', lat: -0.29397, lng: -79.06069, where: 'La fuente dice km 82 y 83. Marcamos esa zona contando desde Alóag.', assigned: 'ECU 911 Portoviejo / MIT' },
    { seedId: 'v-05', folio: 'INF-EC-2026-V05', category: 'via_colapsada', urgency: 'alta', status: 'en_evaluacion', lat: -0.52299, lng: -80.43987, where: 'La fuente nombra el tramo San Vicente – Canoa. Marcamos la zona de Briceño.', assigned: 'Ministerio de Infraestructura y Transporte' },
    { seedId: 'v-06', folio: 'INF-EC-2026-V06', category: 'via_colapsada', urgency: 'alta', status: 'en_evaluacion', lat: -2.02458, lng: -80.72030, where: 'La fuente dice «a la altura de Colonche», sin punto exacto.', assigned: 'ECU 911 Zonal 5-8' },
    { seedId: 'v-07', folio: 'INF-EC-2026-V07', category: 'via_colapsada', urgency: 'media', status: 'en_evaluacion', lat: -1.81866, lng: -79.12828, where: 'La fuente nombra Huilluloma, entre San Miguel y Balsapamba, sin punto exacto.', assigned: 'Ministerio de Infraestructura y Transporte' },
    { seedId: 'v-10', folio: 'INF-EC-2026-V10', category: 'puente_afectado', urgency: 'alta', status: 'reportado', lat: -1.84484, lng: -79.54795, where: 'La fuente nombra la vía Babahoyo – Jujan, sin punto exacto.', assigned: 'ECU 911 / SNGR Los Ríos' },
    { seedId: 'v-11', folio: 'INF-EC-2026-V11', category: 'via_colapsada', urgency: 'media', status: 'reportado', lat: -1.07084, lng: -80.55263, where: 'La fuente nombra la vía Montecristi – Portoviejo, sin punto exacto.', assigned: 'Oromar TV (reporte medio)' },
    { seedId: 'v-12', folio: 'INF-EC-2026-V12', category: 'via_colapsada', urgency: 'alta', status: 'reportado', lat: -1.60995, lng: -80.83247, where: 'La fuente nombra la vía Ayampe – Puerto López, sin punto exacto.', assigned: 'ECU 911 Portoviejo' },
    { seedId: 'v-16', folio: 'INF-EC-2026-V16', category: 'via_colapsada', urgency: 'critica', status: 'en_evaluacion', lat: -0.85412, lng: -80.46919, where: 'La fuente nombra la vía Cañitas – Charapotó. Marcamos el recinto Cañitas.', assigned: 'ECU 911 Portoviejo' },
    { seedId: 'v-17', folio: 'INF-EC-2026-V17', category: 'via_colapsada', urgency: 'critica', status: 'en_evaluacion', lat: -1.67175, lng: -79.46260, where: 'La fuente nombra el ingreso a Caracol. Marcamos el centro de la parroquia.', assigned: 'ECU 911 / Prefectura de Los Ríos' },
  ];

  const out: InfrastructureReport[] = [];
  for (const def of defs) {
    const rec = byId.get(def.seedId);
    if (!rec) continue;
    const altNote = rec.alternate_route ? ` Ruta alterna: ${rec.alternate_route}.` : '';
    const refNote = ' Coordenadas referenciales del sector; confirmar punto exacto en sitio.';
    out.push({
      id: `inf_seed_${def.seedId}`,
      folio: def.folio,
      idempotency_key: `seed_${def.seedId}`,
      category: def.category,
      title: rec.title,
      description: `${rec.summary}${altNote}${refNote}`,
      urgency: def.urgency,
      province: rec.province,
      canton: rec.city,
      latitude: def.lat,
      longitude: def.lng,
      location_note: def.where,
      ...(rec.route_ref ? { route_ref: rec.route_ref } : {}),
      address_reference: rec.address_or_ref || rec.city,
      source_uri: rec.source_uri,
      evidence_url: rec.source_uri,
      evidence_sha256: null,
      status: def.status,
      assigned_entity: def.assigned,
      source_mode: 'online',
      created_at: rec.published_at,
      updated_at: rec.published_at,
      history: [
        ...(rec.earlier ?? []).map((e) => ({ status: def.status, timestamp: e.published_at, actor_role: 'curated_seed', note: `Antes: ${e.title}. Fuente: ${e.source_name}, ${e.source_uri}` })),
        {
          status: def.status,
          timestamp: rec.published_at,
          actor_role: 'curated_seed',
          note: `Importado desde ${rec.source_name} (${rec.published_at.slice(0, 10)}).${rec.verification_note ? ` ${rec.verification_note}` : ''}`,
        },
      ],
    });
  }
  return out;
}

const infraStore: InfrastructureReport[] = seedElNinoRoads();

function persistInfrastructureState(): void {
  savePersisted<InfrastructureReport[]>('infrastructure', infraStore);
}

const savedInfrastructure = loadPersisted<InfrastructureReport[]>('infrastructure');
if (Array.isArray(savedInfrastructure) && savedInfrastructure.length > 0) {
  const validSaved = savedInfrastructure.filter((item) => item && typeof item.id === 'string');
  // La ubicación de los datos base sale del código: así una corrección llega aunque ya estén guardados.
  const seeds = new Map(infraStore.map((item) => [item.id, item]));
  const located = refreshUntouched(infraStore, validSaved).map(relabelHistory).map((item) => {
    const seed = seeds.get(item.id);
    return seed ? { ...item, latitude: seed.latitude, longitude: seed.longitude, location_note: seed.location_note, route_ref: seed.route_ref } : item;
  });
  const merged = mergeSavedWithSeeds(infraStore, located);
  infraStore.splice(0, infraStore.length, ...merged);
}

export function listInfrastructureReports(filters?: {
  province?: string;
  category?: string;
  urgency?: string;
  status?: string;
}): InfrastructureReport[] {
  const prov = (filters?.province || '').trim().toLowerCase();
  const cat = (filters?.category || '').trim();
  const urg = (filters?.urgency || '').trim();
  const st = (filters?.status || '').trim();

  return infraStore.filter((item) => {
    if (prov && item.province.toLowerCase() !== prov) return false;
    if (cat && item.category !== cat) return false;
    if (urg && item.urgency !== urg) return false;
    if (st && item.status !== st) return false;
    return true;
  });
}

export function createInfrastructureReport(input: {
  category: InfraCategory;
  title: string;
  description: string;
  urgency: InfraUrgency;
  province: string;
  canton: string;
  latitude: number;
  longitude: number;
  evidence_url?: string | null;
  evidence_sha256?: string | null;
  source_mode: 'online' | 'offline_sync';
  idempotency_key?: string | null;
}): { report: InfrastructureReport; deduplicated: boolean } {
  const key = input.idempotency_key?.trim() || null;
  if (key) {
    const existing = infraStore.find((r) => r.idempotency_key === key);
    if (existing) return { report: existing, deduplicated: true };
  }

  const now = new Date().toISOString();
  const folio = `INF-EC-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const cleanHash =
    input.evidence_sha256 && /^[a-f0-9]{16,64}$/i.test(input.evidence_sha256.trim())
      ? input.evidence_sha256.trim().toLowerCase()
      : null;

  const record: InfrastructureReport = {
    id: `inf_${crypto.randomBytes(6).toString('hex')}`,
    folio,
    idempotency_key: key,
    category: input.category,
    title: input.title.trim().slice(0, 140),
    description: input.description.trim().slice(0, 1000),
    urgency: input.urgency,
    province: input.province.trim().slice(0, 80),
    canton: input.canton.trim().slice(0, 80),
    latitude: input.latitude,
    longitude: input.longitude,
    evidence_url: input.evidence_url?.trim().slice(0, 400) || null,
    evidence_sha256: cleanHash,
    status: 'reportado',
    assigned_entity: null,
    source_mode: input.source_mode,
    created_at: now,
    updated_at: now,
    history: [
      {
        status: 'reportado',
        timestamp: now,
        actor_role: input.source_mode === 'offline_sync' ? 'field_offline' : 'reporter',
        note:
          input.source_mode === 'offline_sync'
            ? 'Reporte recibido vía sincronización offline.'
            : 'Reporte registrado en plataforma.',
      },
    ],
  };

  infraStore.unshift(record);
  persistInfrastructureState();
  return { report: record, deduplicated: false };
}

export function updateInfrastructureReport(input: {
  id: string;
  status: InfraStatus;
  assigned_entity?: string | null;
  actor_role: string;
  note?: string;
}): InfrastructureReport | null {
  const item = infraStore.find((r) => r.id === input.id || r.folio === input.id);
  if (!item) return null;

  item.status = input.status;
  if (input.assigned_entity !== undefined) {
    item.assigned_entity = input.assigned_entity ? input.assigned_entity.trim().slice(0, 120) : null;
  }
  item.updated_at = new Date().toISOString();
  item.history.push({
    status: input.status,
    timestamp: item.updated_at,
    actor_role: input.actor_role,
    note:
      input.note?.trim().slice(0, 240) ||
      `Estado actualizado a ${input.status.replace(/_/g, ' ')}${
        item.assigned_entity ? ` (${item.assigned_entity})` : ''
      }.`,
  });
  persistInfrastructureState();
  return item;
}
