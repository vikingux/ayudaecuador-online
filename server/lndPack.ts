import crypto from 'node:crypto';
import type { PreviewCenter, RegisteredEmergency, FactCheckItem } from '../src/types/sitedeck.ts';
import { FACT_CHECK_VERDICT_LABELS } from '../src/types/sitedeck.ts';
import { serializeMediaFields } from '../src/lib/federatedMedia.ts';
import { oneLine } from './plainText.ts';
import type { CuratedTimelineRecord } from './elNino2026Seed.ts';

export interface VolunteerPackStats {
  total_volunteers: number;
  total_activities: number;
  verified_hours: number;
  provinces_covered: number;
}

function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function safeId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function safeBlockId(prefix: string, raw: string): string {
  return `${prefix}-${raw}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function buildLndCentersFeed(centers: PreviewCenter[], cutoff: string): string {
  const now = new Date().toISOString();
  const lines = [
    '# Centros de Acopio Verificados — ayudaecuador.online',
    '',
    'Feed público de centros oficiales verificados en Ecuador (solo Fase 1, sin datos personales PII bajo LOPDP).',
    '',
    `// profile: lnd-1.1 · scope: ayudaecuador · generated_at: ${now} · timezone: America/Guayaquil · pii_redacted: true · only_verified: true`,
    '',
    '---',
    '',
    '@source ayudaecuador-online',
    'title: ayudaecuador.online — Directorio de Centros Oficiales Verificados',
    'type: referencia',
    'url: https://app.ayudaecuador.online/api/v1/public/centers.lnd',
    '@@',
    '',
  ];

  for (const center of centers) {
    const needsStr = center.needs
      .filter((n) => n.urgency !== 'cubierta')
      .map((n) => `[${n.urgency}|${n.category}] ${n.item_name} (${n.quantity_needed})`)
      .join('; ');

    const claimId = safeId(center.slug);
    const confirmedAt = center.last_confirmed_at || center.updates?.[0]?.time || cutoff;
    const summaryText = `${center.name} (${center.province} / ${center.canton}) — ${center.address_line}. Tipo: ${center.entity_type}. Estado: ${center.operational_status}. Horario: ${center.operating_hours}. Confirmado: ${confirmedAt}.`;
    const bodyLines = [
      `name: ${center.name}`,
      `slug: ${claimId}`,
      `sector: ${center.sector}`,
      `entity_type: ${center.entity_type}`,
      `verification_tier: ${center.verification_tier || 'oficial'}`,
      `operational_status: ${center.operational_status}`,
      `capacity_level: ${center.capacity_level}`,
      `province: ${center.province}`,
      `canton: ${center.canton}`,
      `address: ${center.address_line}`,
      `coords: ${center.latitude.toFixed(6)}, ${center.longitude.toFixed(6)}`,
      `hours: ${center.operating_hours}`,
      `public_contact: ${center.public_phone || 'ver canal oficial'}`,
      `source_uri: ${center.official_source_url || 'https://app.ayudaecuador.online/#centro-' + claimId}`,
      `last_confirmed_at: ${confirmedAt}`,
      `ttl_hours: ${center.ttl_hours || 48}`,
      ...(center.confirmation_status ? [`confirmation_status: ${center.confirmation_status}`] : []),
      ...(center.confirmation_basis ? [`confirmation_basis: ${center.confirmation_basis}`] : []),
      `emergency_types: ${center.emergency_types.join(', ')}`,
      `accepted_types: ${center.accepted_types.join(', ')}`,
      ...(center.accepted_items?.length ? [`accepted_items: ${center.accepted_items.join('; ')}`] : []),
      `needs: ${needsStr || 'Sin pedidos publicados. Confirmar con el centro.'}`,
      ...serializeMediaFields(center.media),
    ].map(oneLine);
    const hash = sha256Hex(bodyLines.join('\n'));

    lines.push(`@claim ${claimId}`);
    lines.push(oneLine(`text: ${summaryText}`));
    lines.push(`certainty: ${center.confirmation_status === 'por_confirmar' ? 'Quarantined' : 'Verified'}`);
    lines.push('source: ayudaecuador-online');
    lines.push(`hash: ${hash}`);
    for (const line of bodyLines) lines.push(line);
    lines.push('@@');
    lines.push('');
  }

  return lines.join('\n');
}

export function isRelevantElNinoRecord(record: CuratedTimelineRecord): boolean {
  if (!record.is_public) return false;
  if (record.category === 'protegido_fase_2') return false;
  return record.verification_status === 'verificado_oficial' || record.verification_status === 'reportado_medio';
}

export function buildOfflinePackLnd(input: {
  centers: PreviewCenter[];
  emergencies: RegisteredEmergency[];
  elNinoRecords: CuratedTimelineRecord[];
  factChecks: FactCheckItem[];
  volunteerStats: VolunteerPackStats;
  cutoff: string;
  relevantOnly?: boolean;
}): string {
  const now = new Date().toISOString();
  const blocks: string[] = [
    `# ayudaecuador.online — Paquete verificable LANDDY .lnd 1.1 (Fase 1, sin PII)`,
    `// perfil: lnd-1.1 · generado: ${now} · licencia: MITNC-1.0 · aporte: entusideas.com`,
    '',
  ];

  for (const c of input.centers) {
    const needsSummary = c.needs
      .map((n) => `${n.item_name} [${n.category}/${n.urgency}] (${n.quantity_needed})`)
      .join('; ');
    const blockId = safeBlockId('centro', c.slug);
    const confirmedAt = c.last_confirmed_at || c.updates?.[0]?.time || input.cutoff;
    const body = [
      `id: ${blockId}`,
      `tipo: centro_oficial_verificado`,
      `nombre: ${c.name}`,
      `sector: ${c.sector}`,
      `nivel_verificacion: ${c.verification_tier || 'oficial'}`,
      `provincia: ${c.province}`,
      `canton: ${c.canton}`,
      `direccion: ${c.address_line}`,
      `contacto_publico: ${c.public_phone || 'ver canal oficial'}`,
      `estado: ${c.operational_status}`,
      `horario: ${c.operating_hours}`,
      `last_confirmed_at: ${confirmedAt}`,
      `ttl_horas: ${c.ttl_hours || 48}`,
      ...(c.confirmation_status ? [`confirmacion: ${c.confirmation_status}`] : []),
      ...(c.confirmation_basis ? [`base_confirmacion: ${c.confirmation_basis}`] : []),
      `acepta: ${c.accepted_types.join(', ')}`,
      ...(c.accepted_items?.length ? [`articulos_aceptados: ${c.accepted_items.join('; ')}`] : []),
      `necesidades: ${needsSummary || 'Sin pedidos publicados. Confirmar con el centro.'}`,
      `fuente: ${c.official_source_url || 'https://app.ayudaecuador.online/#centro-' + c.slug}`,
      ...serializeMediaFields(c.media),
    ].map(oneLine).join('\n');
    blocks.push(`@block ${blockId}\n${body}\nhash: ${sha256Hex(body)}\n@@\n`);
  }

  for (const em of input.emergencies) {
    const blockId = safeBlockId('emergencia', em.code);
    const body = [
      `id: ${blockId}`,
      `tipo: emergencia_validada`,
      `titulo: ${em.title}`,
      `alerta: ${em.alert_level}`,
      `categoria: ${em.category}`,
      `provincia: ${em.provinces.join(', ')}`,
      `canton: ${em.cantons}`,
      `entidad: ${em.issuing_org}`,
      `fecha: ${em.event_date}`,
      `estado: ${em.status}`,
      `resumen: ${em.summary}`,
      `fuente: ${em.sources[0]?.url || ''}`,
      ...serializeMediaFields(em.media),
    ].map(oneLine).join('\n');
    blocks.push(`@block ${blockId}\n${body}\nhash: ${sha256Hex(body)}\n@@\n`);
  }

  const elNinoRecords = input.relevantOnly
    ? input.elNinoRecords.filter(isRelevantElNinoRecord)
    : input.elNinoRecords.filter((record) => record.is_public && record.category !== 'protegido_fase_2');

  for (const r of elNinoRecords) {
    const blockId = safeBlockId('elnino', r.id);
    const body = [
      `id: ${blockId}`,
      `tipo: elnino_${r.category}`,
      `titulo: ${r.title}`,
      `provincia: ${r.province}`,
      `ciudad: ${r.city}`,
      `direccion_o_ref: ${r.address_or_ref || 'sin dato'}`,
      `contacto_publico: ${r.public_contact || 'sin dato'}`,
      `horario: ${r.operating_hours || 'sin dato'}`,
      `estado_verificacion: ${r.verification_status}`,
      `verificar: ${r.needs_verification ? 'si' : 'no'}`,
      `publicado_utc5: ${r.published_at}`,
      `resumen: ${r.summary}`,
      `fuente: ${r.source_uri}`,
    ].map(oneLine).join('\n');
    blocks.push(`@block ${blockId}\n${body}\nhash: ${sha256Hex(body)}\n@@\n`);
  }

  for (const fc of input.factChecks.filter((f) => f.verdict !== 'en_revision')) {
    const blockId = safeBlockId('verificacion', fc.folio);
    const body = [
      `id: ${blockId}`,
      `tipo: verificacion_periodistica`,
      `titulo: ${fc.headline}`,
      `veredicto: ${FACT_CHECK_VERDICT_LABELS[fc.verdict]}`,
      `provincia: ${fc.province}`,
      `plataforma: ${fc.platform}`,
      `resumen: ${fc.explanation || fc.claim_summary}`,
      `sha256: ${fc.content_sha256}`,
      `fuente: ${fc.reference_sources[0]?.url || fc.source_url || ''}`,
    ].map(oneLine).join('\n');
    blocks.push(`@block ${blockId}\n${body}\nhash: ${sha256Hex(body)}\n@@\n`);
  }

  if (!input.relevantOnly) {
    const volBody = [
      `id: resumen-voluntariado`,
      `tipo: resumen_voluntarios`,
      `titulo: Capacidad de red de voluntarios (sin PII)`,
      `provincia: Ecuador`,
      `voluntarios_registrados: ${input.volunteerStats.total_volunteers}`,
      `actividades_bitacora: ${input.volunteerStats.total_activities}`,
      `horas_verificadas: ${input.volunteerStats.verified_hours}`,
      `provincias_con_cobertura: ${input.volunteerStats.provinces_covered}`,
    ].map(oneLine).join('\n');
    blocks.push(`@block resumen-voluntariado\n${volBody}\nhash: ${sha256Hex(volBody)}\n@@\n`);
  }

  return blocks.join('\n');
}
