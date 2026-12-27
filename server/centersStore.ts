import { randomUUID } from 'node:crypto';
import { OFFICIAL_ASAMBLEA_CENTERS } from '../src/data/officialAsambleaCenters.ts';
import { MTDH_LIST_CHECKED_AT, OFFICIAL_MTDH_CENTERS } from '../src/data/officialMtdhCenters.ts';
import {
  NEED_CATEGORY_LABEL, sortCentersByHierarchy, type CenterOperationalStatus, type EntitySector, type NeedCategory, type OfficialBulletinItem, type PreviewCenter, type PreviewNeed,
} from '../src/types/sitedeck.ts';
import { helpExpiresAt, helpWords, isHelpCurrent, type CenterHelp, type HelpPlace } from '../src/types/centerHelp.ts';
import { parseCuratorTokenBindings, sharedAccount, type ResolvedActor } from './auth/actor.ts';
import { listPublicEntityApplications, type PublicEntityApplication } from './governanceStore.ts';
import { savedListCheck, saveListCheck } from './officialListCheck.ts';
import { loadPersisted, savePersisted } from './persistence.ts';
import { isCenterConfirmed } from '../src/lib/centerConfirmation.ts';

/**
 * Lo que el equipo cambia en los centros: estado, qué reciben, necesidades, quién los gestiona y avisos.
 * Nada se borra: cada cambio queda en `history` con el valor anterior.
 */
interface CenterChange {
  at: string;
  slug: string;
  kind: 'estado' | 'necesidad' | 'cubierta' | 'recibe' | 'entrega' | 'gestor';
  /** Lo que puede leer cualquiera. Nunca lleva el nombre de quien hizo el cambio. */
  message: string;
  from?: string;
  by: string;
}

interface CentersState {
  status: Record<string, CenterOperationalStatus>;
  needs: Record<string, PreviewNeed[]>;
  accepts: Record<string, NeedCategory[]>;
  gives: Record<string, CenterHelp>;
  managers: Record<string, { name: string; centers: string[] }>;
  bulletins: (OfficialBulletinItem & { by: string; withdrawn_at?: string; withdrawn_by?: string })[];
  history: CenterChange[];
}

export class NotSavedError extends Error {}

const MAX_NEEDS = 60;
const PUBLIC_UPDATES = 10;

let state: CentersState = {
  status: {}, needs: {}, accepts: {}, gives: {}, managers: {}, bulletins: [], history: [],
  ...loadPersisted<Partial<CentersState>>('centers'),
};

/** Todos los centros que ve el público. Es siempre la misma lista: se actualiza por dentro. */
export const publicCenters: PreviewCenter[] = [];

const SECTORS: Record<string, EntitySector> = {
  municipio: 'publico', universidad: 'publico', empresa_privada: 'privado', ong: 'ong', iglesia: 'ciudadano', colectivo_ciudadano: 'ciudadano',
};
export const CENTER_ENTITY_TYPES = Object.keys(SECTORS);
export const sectorOf = (entityType: string): EntitySector => SECTORS[entityType] ?? 'ciudadano';

function approvedCenter(app: PublicEntityApplication): PreviewCenter | null {
  const { center, latitude, longitude } = app;
  if (!center || app.status !== 'verificado' || latitude === null || longitude === null) return null;
  const words = app.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '');
  return {
    slug: `${words || 'centro'}-${app.code.split('-').slice(-2).join('').toLowerCase()}`,
    name: app.name,
    entity_type: center.entity_type,
    sector: app.sector,
    province: app.province,
    canton: app.canton,
    address_line: app.address_line,
    operating_hours: center.operating_hours,
    operational_status: 'activo',
    capacity_level: 'media',
    latitude,
    longitude,
    location_precision: 'verificada',
    source_label: 'Aprobado por el equipo de Ayuda Ecuador',
    verification_tier: 'centro',
    confirmation_basis: 'centro_o_equipo',
    emergency_types: ['inundaciones'],
    accepted_types: center.accepted_types,
    needs: [],
    updates: [{ type: 'Verificación', time: app.updated_at, message: 'Centro revisado y aprobado' }],
  };
}

/** Lo que sale en la ficha de donaciones. Quién gestiona es privado y lo que se entrega va por su lado. */
const isDonationChange = (h: CenterChange) => h.kind !== 'gestor' && h.kind !== 'entrega';

/** La revisión diaria renueva la fecha del grupo del Ministerio, nunca la atrasa. */
let ministryCheckedAt = savedListCheck();
export function renewMinistryList(checkedAt: string): void {
  ministryCheckedAt = checkedAt;
  saveListCheck(checkedAt);
  rebuildCenters();
}

export function rebuildCenters(): void {
  const listDate = ministryCheckedAt && Date.parse(ministryCheckedAt) > Date.parse(MTDH_LIST_CHECKED_AT) ? ministryCheckedAt : MTDH_LIST_CHECKED_AT;
  const base = [
    ...OFFICIAL_MTDH_CENTERS.map((c) => ({ ...c, last_confirmed_at: listDate })),
    ...OFFICIAL_ASAMBLEA_CENTERS,
    ...listPublicEntityApplications('verificado').map(approvedCenter).filter((c) => c !== null),
  ];
  const centers = base.map((c) => {
    const changes = state.history.filter((h) => h.slug === c.slug && isDonationChange(h)).slice(-PUBLIC_UPDATES).reverse();
    if (!changes.length) return c;
    return {
      ...c,
      operational_status: state.status[c.slug] ?? c.operational_status,
      needs: state.needs[c.slug] ?? c.needs,
      // La lista general de su institución ya no describe a este centro
      ...(state.accepts[c.slug] && { accepted_types: state.accepts[c.slug], accepted_items: undefined, accepts_confirmed: true as const }),
      // Desde que el centro o el equipo lo toca, cuenta su palabra y no la lista de la institución
      last_confirmed_at: changes[0].at,
      confirmation_basis: 'centro_o_equipo' as const,
      updates: [...changes.map((h) => ({ type: 'Cambio', time: h.at, message: h.message })), ...c.updates],
    };
  });
  publicCenters.splice(0, publicCenters.length, ...sortCentersByHierarchy(centers));
}
rebuildCenters();

export const findCenter = (slug: string) => publicCenters.find((c) => c.slug === slug);

/** Si no se pudo escribir en disco, nada cambia y quien lo pidió se entera. */
function commit(next: CentersState): void {
  if (!savePersisted('centers', next)) throw new NotSavedError();
  state = next;
  rebuildCenters();
}

const change = (slug: string, by: string, rest: Pick<CenterChange, 'kind' | 'message' | 'from'>): CenterChange =>
  ({ at: new Date().toISOString(), slug, by, ...rest });

const STATUS_MESSAGE: Partial<Record<CenterOperationalStatus, string>> = {
  activo: 'El centro está activo', saturado: 'El centro está lleno por ahora', cerrado_temporal: 'El centro está cerrado por ahora',
};
export const isSettableStatus = (value: unknown): value is CenterOperationalStatus => typeof value === 'string' && Object.hasOwn(STATUS_MESSAGE, value);

/** Decir «sigue activo» también cuenta: renueva la fecha si venció o si solo lo respaldaba la lista de su institución. */
export const needsStatusChange = (center: PreviewCenter, next: CenterOperationalStatus): boolean =>
  next !== center.operational_status || center.confirmation_basis !== 'centro_o_equipo' || !isCenterConfirmed(center);

export function setCenterStatus(center: PreviewCenter, next: CenterOperationalStatus, by: string): void {
  commit({
    ...state,
    status: { ...state.status, [center.slug]: next },
    history: [...state.history, change(center.slug, by, { kind: 'estado', message: STATUS_MESSAGE[next]!, from: center.operational_status })],
  });
}

const goods = (types: NeedCategory[]) => types.map((t) => NEED_CATEGORY_LABEL[t]).join(', ');

export function setCenterAccepts(center: PreviewCenter, types: NeedCategory[], by: string): void {
  commit({
    ...state,
    accepts: { ...state.accepts, [center.slug]: types },
    history: [...state.history, change(center.slug, by, { kind: 'recibe', message: `Ahora recibe: ${goods(types)}`, from: goods(center.accepted_types) })],
  });
}

const sameNeed = (a: Pick<PreviewNeed, 'category' | 'item_name'>, b: Pick<PreviewNeed, 'category' | 'item_name'>) =>
  a.category === b.category && a.item_name.toLowerCase() === b.item_name.toLowerCase();

/** Pedir lo mismo otra vez actualiza el pedido, no lo repite. Devuelve false si ya no caben más. */
export function addCenterNeeds(center: PreviewCenter, needs: PreviewNeed[], by: string): boolean {
  const unique = needs.filter((n, i) => needs.findIndex((m) => sameNeed(m, n)) === i);
  const open = center.needs.filter((n) => !unique.some((m) => sameNeed(m, n)));
  // Lo cubierto deja sitio a lo nuevo: sigue escrito en el historial
  const kept = open.filter((n) => n.urgency !== 'cubierta');
  if (unique.length + kept.length > MAX_NEEDS) return false;
  const covered = open.filter((n) => n.urgency === 'cubierta').slice(0, MAX_NEEDS - unique.length - kept.length);
  commit({
    ...state,
    needs: { ...state.needs, [center.slug]: [...unique, ...kept, ...covered] },
    history: [...state.history, ...unique.map((n) => change(center.slug, by, {
      kind: 'necesidad', message: `Necesita ${n.item_name} (${n.quantity_needed})`, from: center.needs.find((m) => sameNeed(m, n))?.quantity_needed,
    }))],
  });
  return true;
}

export function coverCenterNeed(center: PreviewCenter, need: Pick<PreviewNeed, 'category' | 'item_name'>, by: string): boolean {
  const found = center.needs.find((n) => sameNeed(n, need) && n.urgency !== 'cubierta');
  if (!found) return false;
  commit({
    ...state,
    needs: { ...state.needs, [center.slug]: center.needs.map((n) => (n === found ? { ...n, urgency: 'cubierta' as const } : n)) },
    history: [...state.history, change(center.slug, by, { kind: 'cubierta', message: `Ya no necesita ${found.item_name}`, from: found.urgency })],
  });
  return true;
}

/* ---------- Dónde hay ayuda: lo que el centro entrega a la gente ---------- */

/** Para quien gestiona: también lo vencido, así lo confirma sin escribirlo de nuevo. */
export function centerHelp(slug: string): (CenterHelp & { expires_at: string; current: boolean }) | null {
  const help = Object.hasOwn(state.gives, slug) ? state.gives[slug] : null;
  return help && { ...help, expires_at: helpExpiresAt(help.confirmed_at), current: isHelpCurrent(help.confirmed_at) };
}

/** Publicar lo mismo otra vez es confirmarlo: empieza de nuevo el plazo. */
export function setCenterHelp(center: PreviewCenter, help: Omit<CenterHelp, 'confirmed_at'>, by: string): void {
  const before = centerHelp(center.slug);
  commit({
    ...state,
    gives: { ...state.gives, [center.slug]: { ...help, confirmed_at: new Date().toISOString() } },
    history: [...state.history, change(center.slug, by, { kind: 'entrega', message: `Aquí se entrega: ${helpWords(help.types)}`, from: before ? helpWords(before.types) : undefined })],
  });
}

export function withdrawCenterHelp(center: PreviewCenter, by: string): boolean {
  const before = centerHelp(center.slug);
  if (!before) return false;
  const { [center.slug]: _gone, ...gives } = state.gives;
  commit({
    ...state,
    gives,
    history: [...state.history, change(center.slug, by, { kind: 'entrega', message: 'Ya no se entrega ayuda aquí', from: helpWords(before.types) })],
  });
  return true;
}

/**
 * Solo lo vigente de centros publicados y abiertos. Un centro «lleno» sí sale: eso dice que ya no le caben
 * donaciones, no que dejó de entregar.
 */
export function listHelpPlaces(): HelpPlace[] {
  return publicCenters.flatMap((c) => {
    const help = centerHelp(c.slug);
    if (!help?.current || c.operational_status === 'cerrado_temporal') return [];
    const { current: _current, ...rest } = help;
    return [{
      slug: c.slug, name: c.name, province: c.province, canton: c.canton, address_line: c.address_line,
      latitude: c.latitude, longitude: c.longitude, location_precision: c.location_precision, ...rest,
    }];
  });
}

/* ---------- Gestores: cada cuenta, solo sus centros ---------- */

const TEAM_WIDE = new Set(['super_admin', 'coordinator', 'official_media', 'field_reporter']);

export const centersOf = (actor: ResolvedActor): string[] => (actor.account && state.managers[actor.account]?.centers) || [];

/** El equipo puede con todos los centros; un gestor, solo con los que le asignaron y siguen publicados. */
export const worksAtCenter = (actor: ResolvedActor, slug: string): boolean =>
  TEAM_WIDE.has(actor.role) || (actor.role === 'center_admin' && centersOf(actor).includes(slug) && findCenter(slug) !== undefined);

/** Al entrar por primera vez, la cuenta queda a la vista para que coordinación le asigne su centro. */
export function rememberManager(account: string, name: string): void {
  const known = state.managers[account];
  if (known?.name === name) return;
  commit({ ...state, managers: { ...state.managers, [account]: { name, centers: known?.centers ?? [] } } });
}

export interface CenterManager { account: string; name: string; centers: string[] }

export function listManagers(): CenterManager[] {
  const shared = parseCuratorTokenBindings().filter((b) => b.role === 'center_admin').map((b) => sharedAccount(b.hash));
  return [
    ...Object.entries(state.managers).filter(([account]) => account.startsWith('sso:')).map(([account, m]) => ({ account, ...m })),
    ...shared.map((account, i) => ({ account, name: `Credencial compartida ${i + 1}`, centers: state.managers[account]?.centers ?? [] })),
  ];
}

export function assignManager(slug: string, account: string, assigned: boolean, by: string): CenterManager | null {
  const manager = listManagers().find((m) => m.account === account);
  if (!manager) return null;
  if (manager.centers.includes(slug) === assigned) return manager;
  const centers = assigned ? [...manager.centers, slug] : manager.centers.filter((s) => s !== slug);
  commit({
    ...state,
    managers: { ...state.managers, [account]: { name: manager.name, centers } },
    history: [...state.history, change(slug, by, { kind: 'gestor', message: `${assigned ? 'Asignado' : 'Retirado'}: ${manager.name}` })],
  });
  return { ...manager, centers };
}

/* ---------- Avisos ---------- */

export const listBulletins = (): OfficialBulletinItem[] =>
  state.bulletins.filter((b) => !b.withdrawn_at).map(({ by: _by, withdrawn_at: _at, withdrawn_by: _who, ...open }) => open);

export function publishBulletin(input: Omit<OfficialBulletinItem, 'id' | 'published_at'>, by: string): OfficialBulletinItem {
  const bulletin = { ...input, id: `bul_${randomUUID()}`, published_at: new Date().toISOString() };
  commit({ ...state, bulletins: [{ ...bulletin, by }, ...state.bulletins] });
  return bulletin;
}

export function withdrawBulletin(id: string, by: string): boolean {
  const found = state.bulletins.find((b) => b.id === id && !b.withdrawn_at);
  if (!found) return false;
  commit({
    ...state,
    bulletins: state.bulletins.map((b) => (b === found ? { ...b, withdrawn_at: new Date().toISOString(), withdrawn_by: by } : b)),
  });
  return true;
}
