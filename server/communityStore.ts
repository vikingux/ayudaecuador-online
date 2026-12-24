import crypto from 'node:crypto';
import { setAsideDiscarded } from './discardedRecords.ts';
import { loadPersisted, savePersisted } from './persistence.ts';

export type CommunityIdeaStatus =
  | 'idea_propuesta'
  | 'en_evaluacion'
  | 'planificada'
  | 'en_desarrollo'
  | 'completada'
  | 'descartada';

export type CommunityIdeaCategory =
  | 'rss_fuentes'
  | 'mapa_gis'
  | 'offline_pwa'
  | 'donaciones_qr'
  | 'accesibilidad'
  | 'integraciones_api'
  | 'seguridad_lopdp';

export interface CommunityIdea {
  id: string;
  code: string;
  title: string;
  summary: string;
  category: CommunityIdeaCategory;
  status: CommunityIdeaStatus;
  rationale: string;
  author_label: string;
  votes: number;
  created_at: string;
  /** Llegó del público y nadie la ha revisado. */
  unreviewed?: boolean;
}

const VALID_CATEGORIES = new Set<CommunityIdeaCategory>([
  'rss_fuentes',
  'mapa_gis',
  'offline_pwa',
  'donaciones_qr',
  'accesibilidad',
  'integraciones_api',
  'seguridad_lopdp',
]);

const ideasStore: CommunityIdea[] = [
  {
    id: 'road-01',
    code: 'RM-001',
    title: 'Priorizar puntos públicos oficiales (MTDH 2026) antes que privados y manuales',
    summary: 'Garantizar que el Estado mantenga el protagonismo en directorio, mapa y tabla, seguido de empresas verificadas y organizaciones/ciudadanía.',
    category: 'mapa_gis',
    status: 'completada',
    rationale: 'Evita fragmentar donaciones fuera de los 53 puntos oficiales habilitados por el Ministerio de Trabajo y Desarrollo Humano.',
    author_label: 'Núcleo cívico',
    votes: 14,
    created_at: '2026-12-22T09:00:00.000Z',
  },
  {
    id: 'road-02',
    code: 'RM-002',
    title: 'Puente RSS opcional para fuentes sin XML nativo (FreshRSS / RSSHub)',
    summary: 'Conectar plantillas opcionales en Easypanel para instituciones y medios que solo publican en web o redes sociales.',
    category: 'rss_fuentes',
    status: 'planificada',
    rationale: 'Los 13 feeds RSS verificados cubren los canales principales; el puente cubrirá cuentas cantonales y avisos técnicos sin RSS propio.',
    author_label: 'Núcleo cívico',
    votes: 11,
    created_at: '2026-12-22T09:10:00.000Z',
  },
  {
    id: 'road-03',
    code: 'RM-003',
    title: 'Persistencia MariaDB/PostgreSQL manteniendo el mismo contrato API',
    summary: 'Reemplazar almacenes en memoria por MariaDB en Fase 1 y base separada en Fase 2 sin alterar el frontend ni OpenAPI.',
    category: 'integraciones_api',
    status: 'en_desarrollo',
    rationale: 'Las instancias db-phase1 y db-phase2 ya existen aisladas en Easypanel para garantizar durabilidad ante reinicios.',
    author_label: 'Equipo backend',
    votes: 19,
    created_at: '2026-12-22T09:15:00.000Z',
  },
  {
    id: 'road-04',
    code: 'RM-004',
    title: 'Paquetes comunitarios de idioma (Kichwa, Shuar e Inglés)',
    summary: 'Permitir que universidades y colectivos traduzcan los pasos de ayuda, alertas y carteles QR mediante el registro de extensiones.',
    category: 'accesibilidad',
    status: 'idea_propuesta',
    rationale: 'Amplía la cobertura en comunidades rurales y amazónicas con baja escolaridad o lengua materna distinta al español.',
    author_label: 'Comunidad',
    votes: 8,
    created_at: '2026-12-22T09:20:00.000Z',
  },
  {
    id: 'road-05',
    code: 'ADR-NO-01',
    title: 'Publicar números personales de WhatsApp o teléfonos en abierto',
    summary: 'Descartado: exponer teléfonos facilita estafas, suplantaciones y acoso durante emergencias.',
    category: 'seguridad_lopdp',
    status: 'descartada',
    rationale: 'En su lugar se implementó mensajería interna con identificación previa y registro auditable (denunciar/bloquear).',
    author_label: 'Decisión arquitectónica',
    votes: 0,
    created_at: '2026-12-22T08:00:00.000Z',
  },
  {
    id: 'road-06',
    code: 'ADR-NO-02',
    title: 'Aprobar centros, veredictos periodísticos o entregas de personas/mascotas solo con IA',
    summary: 'Descartado: la IA apoya el análisis, pero nunca decide sin confirmación humana responsable.',
    category: 'seguridad_lopdp',
    status: 'descartada',
    rationale: 'Un falso positivo en emergencias o reunificación infantil representa un riesgo grave.',
    author_label: 'Decisión arquitectónica',
    votes: 0,
    created_at: '2026-12-22T08:05:00.000Z',
  },
  {
    id: 'road-07',
    code: 'ADR-NO-03',
    title: 'Compartir tablas entre donaciones (Fase 1) y personas/mascotas (Fase 2)',
    summary: 'Descartado: los casos de personas y mascotas no deben mezclarse con feeds públicos, QR externos ni analíticas.',
    category: 'seguridad_lopdp',
    status: 'descartada',
    rationale: 'Reduce superficie de exposición bajo LOPDP Ecuador y mantiene aislamiento total de datos sensibles.',
    author_label: 'Decisión arquitectónica',
    votes: 0,
    created_at: '2026-12-22T08:10:00.000Z',
  },
];

const SNAPSHOT = 'community_ideas';
const SEED_IDS = new Set(ideasStore.map((i) => i.id));
const VALID_STATUSES = new Set<CommunityIdeaStatus>(['idea_propuesta', 'en_evaluacion', 'planificada', 'en_desarrollo', 'completada', 'descartada']);
/** Las ideas base viven en el código; de ellas solo se guardan los apoyos. */
interface CommunitySnapshot {
  submitted: CommunityIdea[];
  seed_votes: Record<string, number>;
}
const discardedIdeas: unknown[] = [];
const isDate = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const isVotes = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function isValidIdea(raw: unknown): raw is CommunityIdea {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    [r.id, r.code, r.title, r.summary, r.rationale, r.author_label].every((t) => typeof t === 'string' && t !== '') &&
    VALID_CATEGORIES.has(r.category as CommunityIdeaCategory) &&
    VALID_STATUSES.has(r.status as CommunityIdeaStatus) &&
    isVotes(r.votes) &&
    isDate(r.created_at) &&
    (r.unreviewed === undefined || typeof r.unreviewed === 'boolean')
  );
}

/** Solo los campos conocidos: lo que alguien agregue a mano en el archivo no se muestra ni se vuelve a guardar. */
function onlyKnownFields(r: CommunityIdea): CommunityIdea {
  const { id, code, title, summary, category, status, rationale, author_label, votes, created_at, unreviewed } = r;
  return { id, code, title, summary, category, status, rationale, author_label, votes, created_at, ...(unreviewed === undefined ? {} : { unreviewed }) };
}

function hydrateIdeas(): void {
  const saved = loadPersisted<Partial<CommunitySnapshot>>(SNAPSHOT);
  if (!saved || typeof saved !== 'object') return;
  const votes = saved.seed_votes && typeof saved.seed_votes === 'object' ? saved.seed_votes : {};
  for (const idea of ideasStore) {
    const kept = (votes as Record<string, unknown>)[idea.id];
    if (isVotes(kept)) idea.votes = Math.max(idea.votes, kept);
  }
  const loaded: CommunityIdea[] = [];
  for (const row of Array.isArray(saved.submitted) ? saved.submitted : []) {
    if (isValidIdea(row) && !SEED_IDS.has(row.id) && !loaded.some((i) => i.id === row.id)) loaded.push(onlyKnownFields(row));
    else discardedIdeas.push(row);
  }
  ideasStore.unshift(...loaded);
  if (discardedIdeas.length > 0) {
    console.error(`[persistencia] Ideas de la comunidad: ${discardedIdeas.length} registro(s) no válidos se ignoraron.`);
  }
}

hydrateIdeas();

function saveIdeas(): boolean {
  if (!setAsideDiscarded(SNAPSHOT, discardedIdeas)) return false;
  discardedIdeas.length = 0;
  return savePersisted<CommunitySnapshot>(SNAPSHOT, {
    submitted: ideasStore.filter((i) => !SEED_IDS.has(i.id)),
    seed_votes: Object.fromEntries(ideasStore.filter((i) => SEED_IDS.has(i.id)).map((i) => [i.id, i.votes])),
  });
}

export function listCommunityIdeas(statusFilter?: string): CommunityIdea[] {
  const list = statusFilter ? ideasStore.filter((i) => i.status === statusFilter) : [...ideasStore];
  return list.sort((a, b) => b.votes - a.votes);
}

export function createCommunityIdea(input: {
  title: string;
  summary: string;
  category: string;
  author_label?: string;
}): CommunityIdea | { error: string } | 'not_saved' {
  const title = input.title.trim().slice(0, 140);
  const summary = input.summary.trim().slice(0, 600);
  const author = (input.author_label || 'Comunidad').trim().slice(0, 60) || 'Comunidad';
  const category = VALID_CATEGORIES.has(input.category as CommunityIdeaCategory)
    ? (input.category as CommunityIdeaCategory)
    : 'integraciones_api';

  if (title.length < 6 || summary.length < 15) {
    return { error: 'Describe brevemente tu propuesta (título mín. 6 y detalle mín. 15 caracteres).' };
  }

  const created: CommunityIdea = {
    id: `idea_${crypto.randomBytes(4).toString('hex')}`,
    code: `COM-${String(ideasStore.length + 1).padStart(3, '0')}`,
    title,
    summary,
    category,
    status: 'idea_propuesta',
    rationale: 'Pendiente de revisión abierta por la comunidad y coordinadores.',
    author_label: author,
    votes: 1,
    created_at: new Date().toISOString(),
    unreviewed: true,
  };
  ideasStore.unshift(created);
  if (!saveIdeas()) {
    ideasStore.shift();
    return 'not_saved';
  }
  return created;
}

const VOTES_PER_CONNECTION = 5;
const voteSalt = crypto.randomBytes(16);
/**
 * Por idea y conexión, los navegadores que ya votaron. Son solo huellas y quedan en memoria: los apoyos se guardan,
 * pero al reiniciar el servidor un navegador puede volver a apoyar una idea.
 */
const voters = new Map<string, Set<string>>();

/** Un voto por navegador. Varias personas pueden compartir conexión, así que se aceptan unos pocos por cada una. */
export function voteCommunityIdea(id: string, ip: string, browser: string): { idea: CommunityIdea; counted: boolean } | 'not_saved' | null {
  const found = ideasStore.find((i) => i.id === id);
  if (!found || found.status === 'descartada') return null;
  const print = (value: string) => crypto.createHmac('sha256', voteSalt).update(value).digest('base64url').slice(0, 16);
  const key = `${id}:${print(ip)}`;
  const seen = voters.get(key) ?? new Set<string>();
  const who = print(browser);
  if (seen.has(who) || seen.size >= VOTES_PER_CONNECTION) return { idea: found, counted: false };
  found.votes += 1;
  if (!saveIdeas()) {
    found.votes -= 1;
    return 'not_saved';
  }
  voters.set(key, seen.add(who));
  return { idea: found, counted: true };
}
