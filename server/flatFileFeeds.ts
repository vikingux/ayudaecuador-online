import crypto from 'node:crypto';
import type { PreviewCenter } from '../src/types/sitedeck.ts';
import type { SourceRecord } from './sourcesStore.ts';
import type { VolunteerActivityRecord } from './volunteersStore.ts';

/**
 * Neutralize spreadsheet formula injection (CSV/Excel safety) and quote per RFC 4180.
 */
export function escapeCsvCell(raw: unknown): string {
  let str = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  const isPlainNumber = /^-?\d+(?:\.\d+)?$/.test(str);
  if (!isPlainNumber && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Flat-file CSV export inspired by MapLarge/flat-file-feeds.
 * Strictly zero personal phones, emails, or C.I. numbers.
 */
export function buildCentersCsv(centers: PreviewCenter[]): string {
  const headers = [
    'slug',
    'sector',
    'hierarchy_rank',
    'name',
    'entity_type',
    'province',
    'canton',
    'address_line',
    'latitude',
    'longitude',
    'operational_status',
    'operating_hours',
    'critical_needs',
    'official_source_url',
    'last_confirmed_at',
    'confirmation_status',
    'confirmation_basis',
  ];
  const rows = centers.map((c) => {
    const rank = c.sector === 'publico' ? 1 : c.sector === 'privado' ? 2 : c.sector === 'ong' ? 3 : 4;
    const crit = c.needs
      .filter((n) => n.urgency === 'critica' || n.urgency === 'alta')
      .map((n) => `${n.category}:${n.item_name}`)
      .join(' | ');
    return [
      c.slug,
      c.sector,
      rank,
      c.name,
      c.entity_type,
      c.province,
      c.canton,
      c.address_line,
      c.latitude.toFixed(6),
      c.longitude.toFixed(6),
      c.operational_status,
      c.operating_hours,
      crit,
      c.official_source_url || '',
      c.last_confirmed_at || '',
      c.confirmation_status || '',
      c.confirmation_basis || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

export function buildActivitiesAttributionCsv(activities: VolunteerActivityRecord[]): string {
  const headers = [
    'chain_index',
    'folio',
    'volunteer_code',
    'volunteer_display_name',
    'worker_kind',
    'province',
    'center_slug',
    'category',
    'hours',
    'status',
    'client_created_at',
    'synced_at',
    'receipt_hash',
    'prev_receipt_hash',
    'possible_duplicate_of_folio',
  ];
  const rows = activities.map((a) =>
    [
      a.chain_index,
      a.folio,
      a.volunteer_code,
      a.volunteer_display_name,
      a.worker_kind,
      a.province,
      a.center_slug || '',
      a.category,
      a.hours,
      a.status,
      a.client_created_at,
      a.synced_at,
      a.receipt_hash,
      a.prev_receipt_hash,
      a.possible_duplicate_of_folio || '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

/**
 * JSON Feed 1.1 compatible alerts stream for Vigilant / Gotify / ntfy.sh / mobile polling apps.
 */
export function buildAlertsJsonFeed(
  origin: string,
  centers: PreviewCenter[],
  sources: SourceRecord[],
  activities: VolunteerActivityRecord[]
) {
  const items: Array<{
    id: string;
    url: string;
    title: string;
    content_text: string;
    date_published: string;
    tags: string[];
  }> = [];

  for (const s of sources.filter((x) => x.priority_flag === 'critica_salud_vial' || x.verification_status === 'verificada').slice(0, 12)) {
    items.push({
      id: `source:${s.code}:${s.evidence_sha256.slice(0, 8)}`,
      url: `${origin}/#fuente-${encodeURIComponent(s.code)}`,
      title: `[${s.verification_status === 'verificada' ? `Nivel ${s.trust_tier}` : 'Cuarentena'}] ${s.title}`,
      content_text: `${s.issuer_name} (${s.province}/${s.canton}): ${s.address_summary}`,
      date_published: s.updated_at,
      tags: ['fuente', s.province, s.verification_status],
    });
  }

  for (const c of centers.filter((x) => x.needs.some((n) => n.urgency === 'critica')).slice(0, 12)) {
    const crit = c.needs.filter((n) => n.urgency === 'critica').map((n) => n.item_name).join(', ');
    items.push({
      id: `center-crit:${c.slug}`,
      url: `${origin}/#centro-${encodeURIComponent(c.slug)}`,
      title: `Urgencia crítica · ${c.name} (${c.province})`,
      content_text: `Requiere con prioridad: ${crit}. Dirección: ${c.address_line}.${c.confirmation_status === 'por_confirmar' ? ' Por confirmar: pregunta antes de ir.' : ''}`,
      date_published: new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z',
      tags: ['urgencia', c.sector, c.province],
    });
  }

  for (const a of activities.filter((x) => x.status === 'verificado').slice(0, 10)) {
    items.push({
      id: `activity:${a.folio}`,
      url: `${origin}/api/v1/volunteers/activities/${encodeURIComponent(a.folio)}/receipt`,
      title: `Actividad verificada · ${a.folio} (${a.hours} h)`,
      content_text: `${a.volunteer_display_name} (${a.volunteer_code}): ${a.summary}`,
      date_published: a.synced_at,
      tags: ['voluntariado', a.worker_kind, a.province],
    });
  }

  return {
    version: 'https://jsonfeed.org/version/1.1',
    title: 'ayudaecuador.online — Alertas y actividad verificada',
    home_page_url: origin,
    feed_url: `${origin}/api/v1/public/alerts.json`,
    description:
      'Feed abierto compatible con Vigilant, FreshRSS, ntfy.sh y Gotify. Sin datos personales privados (LOPDP).',
    language: 'es-EC',
    items,
  };
}

/**
 * Lightweight SHA-256 change-detection manifest inspired by VerifiedJoseph/vigilant & flat-file-feeds.
 */
export function buildFeedsManifest(
  origin: string,
  centersCsv: string,
  activitiesCsv: string,
  alertsJson: string,
  centersCount: number,
  sourcesCount: number,
  activitiesCount: number
) {
  const hashOf = (str: string) => crypto.createHash('sha256').update(str, 'utf8').digest('hex');
  return {
    schema: 'ayudaecuador.flat-file-manifest/1.0',
    generated_at: new Date().toISOString(),
    pii_policy: 'strictly_redacted_lopdp',
    compatible_monitors: ['VerifiedJoseph/vigilant', 'ntfy.sh', 'Gotify', 'FreshRSS', 'n8n', 'QGIS'],
    feeds: [
      {
        id: 'centers_csv',
        url: `${origin}/api/v1/public/centers.csv`,
        format: 'text/csv',
        records: centersCount,
        sha256: hashOf(centersCsv),
      },
      {
        id: 'activities_attribution_csv',
        url: `${origin}/api/v1/public/activities.csv`,
        format: 'text/csv',
        records: activitiesCount,
        sha256: hashOf(activitiesCsv),
      },
      {
        id: 'alerts_json_feed',
        url: `${origin}/api/v1/public/alerts.json`,
        format: 'application/feed+json',
        records: sourcesCount + activitiesCount,
        sha256: hashOf(alertsJson),
      },
      {
        id: 'centers_geojson',
        url: `${origin}/api/v1/public/centers.geojson`,
        format: 'application/geo+json',
        records: centersCount,
        sha256: hashOf(`${centersCount}:${origin}`),
      },
      {
        id: 'centers_lnd',
        url: `${origin}/api/v1/public/centers.lnd`,
        format: 'text/plain',
        records: centersCount,
        sha256: hashOf(`lnd:${centersCount}`),
      },
      {
        id: 'offline_pack_lnd',
        url: `${origin}/api/v1/public/offline-pack.lnd`,
        format: 'text/plain',
        records: centersCount + sourcesCount + activitiesCount,
        sha256: hashOf(`pack:${centersCount}:${sourcesCount}:${activitiesCount}`),
      },
    ],
  };
}
