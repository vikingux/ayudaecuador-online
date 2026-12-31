import { useEffect, useMemo, useState } from 'react';
import { Check as CheckIcon, Copy, Download } from 'lucide-react';
import {
  Actions, Button, Check, DataTable, Empty, Facts, Fields, List, More, OutLink, Page, Row, Section, SelectField, Status, TextField, Toolbar,
} from './ui/admin';
import {
  matchesCenterNeeds,
  EMERGENCY_ALERT_LABELS,
  EMERGENCY_CATEGORIES,
  EMERGENCY_CATEGORY_LABELS,
  EMERGENCY_STATUS_LABELS,
  ENTITY_SECTOR_LABELS,
  NEED_CATEGORIES,
  NEED_CATEGORY_LABEL,
  type EmergencyTypeId,
  type EntitySector,
  type PreviewCenter,
  type RegisteredEmergency,
} from '../types/sitedeck';
import { copyTextWithToast, pushToast } from '../lib/toastBus';

interface LndReportBuilderProps {
  centers: PreviewCenter[];
  onOpenVerification?: () => void;
}

const PRE = 'bg-[var(--pub-sunken)] p-4 rounded-lg overflow-auto text-sm';

type ReportScope = 'centers' | 'needs' | 'provinces' | 'emergencies';
type OutputFormat = 'readable' | 'lnd' | 'json' | 'geojson' | 'markdown' | 'csv';
type PaquidermusMode = 'search' | 'context' | 'recall';

type SelectableField =
  | 'name'
  | 'slug'
  | 'sector'
  | 'province'
  | 'canton'
  | 'address_line'
  | 'coords'
  | 'entity_type'
  | 'operational_status'
  | 'operating_hours'
  | 'emergency_types'
  | 'accepted_types'
  | 'needs'
  | 'anchor_hash';

const FIELD_OPTIONS: { id: SelectableField; label: string; group: 'identidad' | 'ubicacion' | 'operacion' }[] = [
  { id: 'name', label: 'Nombre', group: 'identidad' },
  { id: 'slug', label: 'Código', group: 'identidad' },
  { id: 'sector', label: 'Quién lo administra', group: 'identidad' },
  { id: 'entity_type', label: 'Tipo de lugar', group: 'identidad' },
  { id: 'province', label: 'Provincia', group: 'ubicacion' },
  { id: 'canton', label: 'Cantón', group: 'ubicacion' },
  { id: 'address_line', label: 'Dirección', group: 'ubicacion' },
  { id: 'coords', label: 'Coordenadas', group: 'ubicacion' },
  { id: 'operational_status', label: 'Estado', group: 'operacion' },
  { id: 'operating_hours', label: 'Horario', group: 'operacion' },
  { id: 'emergency_types', label: 'Emergencias que atiende', group: 'operacion' },
  { id: 'accepted_types', label: 'Qué recibe', group: 'operacion' },
  { id: 'needs', label: 'Qué necesita', group: 'operacion' },
  { id: 'anchor_hash', label: 'Huella verificable', group: 'operacion' },
];

interface ReportPreset {
  id: string;
  label: string;
  description: string;
  scope: ReportScope;
  province: string;
  emergencyType: EmergencyTypeId | '';
  sector: EntitySector | '';
  status: string;
  urgency: string;
  category: string;
  fields: SelectableField[];
  format: OutputFormat;
  mcpQuery?: string;
}

const REPORT_PRESETS: ReportPreset[] = [
  {
    id: 'active-entities',
    label: 'Centros abiertos',
    description: 'Directorio verificado actualmente operativo para recepción',
    scope: 'centers',
    province: '',
    emergencyType: '',
    sector: '',
    status: 'activo',
    urgency: '',
    category: '',
    fields: ['name', 'sector', 'province', 'canton', 'operating_hours', 'accepted_types', 'needs'],
    format: 'readable',
  },
  {
    id: 'priority-needs',
    label: 'Lo más urgente',
    description: 'Solo insumos marcados con urgencia crítica en entidades verificadas',
    scope: 'needs',
    province: '',
    emergencyType: '',
    sector: '',
    status: 'activo',
    urgency: 'critica',
    category: '',
    fields: ['name', 'province', 'canton', 'operating_hours', 'needs', 'anchor_hash'],
    format: 'readable',
  },
  {
    id: 'validated-emergencies',
    label: 'Emergencias',
    description: 'Registro dinámico de eventos confirmados con fuentes oficiales',
    scope: 'emergencies',
    province: '',
    emergencyType: '',
    sector: '',
    status: '',
    urgency: '',
    category: '',
    fields: ['name', 'province', 'operational_status', 'anchor_hash'],
    format: 'readable',
  },
  {
    id: 'lnd-audit',
    label: 'Archivo .lnd',
    description: 'Bloques LANDDY 1.1 listos para Paquidermus MCP y QGIS/GeoJSON',
    scope: 'centers',
    province: '',
    emergencyType: '',
    sector: '',
    status: 'activo',
    urgency: '',
    category: '',
    fields: [
      'name',
      'slug',
      'sector',
      'province',
      'canton',
      'address_line',
      'coords',
      'operational_status',
      'operating_hours',
      'accepted_types',
      'needs',
      'anchor_hash',
    ],
    format: 'lnd',
  },
];

function shortHash(input: string): string {
  // Deterministic lightweight client hash (FNV-1a 64-bit style hex) strictly for local preview anchors
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(4, '0')
  ).slice(0, 12);
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  return `"${s.replaceAll('"', '""')}"`;
}

function urgencyLabel(urgency: string): string {
  if (urgency === 'critica') return 'Crítica';
  if (urgency === 'alta') return 'Alta';
  if (urgency === 'media') return 'Media';
  return 'Cubierta';
}

function statusLabel(status: string): string {
  if (status === 'activo') return 'Activo';
  if (status === 'por_confirmar') return 'Por confirmar';
  if (status === 'saturado') return 'Lleno';
  return 'Cerrado por ahora';
}

interface PaquidermusHit {
  path?: string;
  id?: string;
  ref?: string;
  anchor?: string;
  type?: string;
  title?: string;
  content?: string;
  excerpt?: string;
  score?: number;
}

export default function LndReportBuilder({ centers, onOpenVerification }: LndReportBuilderProps) {
  const [scope, setScope] = useState<ReportScope>('centers');
  const [selectedFields, setSelectedFields] = useState<SelectableField[]>([
    'name',
    'province',
    'canton',
    'operational_status',
    'operating_hours',
    'needs',
    'anchor_hash',
  ]);
  const [provinceFilter, setProvinceFilter] = useState('');
  const [emergencyFilter, setEmergencyFilter] = useState<EmergencyTypeId | ''>('');
  const [sectorFilter, setSectorFilter] = useState<EntitySector | ''>('');
  const [statusFilter, setStatusFilter] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [format, setFormat] = useState<OutputFormat>('readable');
  const [validatedEmergencies, setValidatedEmergencies] = useState<RegisteredEmergency[]>([]);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/emergencies?only_active=true')
      .then((r) => r.json())
      .then((json) => {
        if (active && Array.isArray(json.emergencies)) {
          setValidatedEmergencies(json.emergencies);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Optional live Paquidermus MCP query
  const [mcpQuery, setMcpQuery] = useState('');
  const [mcpMode, setMcpMode] = useState<PaquidermusMode>('search');
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);
  const [mcpHits, setMcpHits] = useState<PaquidermusHit[] | null>(null);
  const [mcpMeta, setMcpMeta] = useState<{ namespace?: string; mode?: string } | null>(null);

  const [syncLoading, setSyncLoading] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const filteredEmergencies = useMemo(() => {
    return validatedEmergencies.filter((em) => {
      if (emergencyFilter && em.category !== emergencyFilter) return false;
      if (provinceFilter && !em.provinces.includes(provinceFilter)) return false;
      return true;
    });
  }, [validatedEmergencies, emergencyFilter, provinceFilter]);

  const provinces = useMemo(
    () => Array.from(new Set(centers.map((c) => c.province))).sort(),
    [centers]
  );

  const toggleField = (field: SelectableField) => {
    setSelectedFields((prev) => {
      if (prev.includes(field)) {
        return prev.length > 1 ? prev.filter((f) => f !== field) : prev;
      }
      return [...prev, field];
    });
  };

  const applyPreset = (preset: ReportPreset) => {
    setScope(preset.scope);
    setProvinceFilter(preset.province);
    setEmergencyFilter(preset.emergencyType);
    setSectorFilter(preset.sector);
    setStatusFilter(preset.status);
    setUrgencyFilter(preset.urgency);
    setCategoryFilter(preset.category);
    setSelectedFields(preset.fields);
    setFormat(preset.format);
    setMcpQuery(preset.mcpQuery || '');
    setMcpHits(null);
    setMcpError(null);
  };

  const filteredCenters = useMemo(() => {
    return centers.filter((c) => {
      if (provinceFilter && c.province !== provinceFilter) return false;
      if (emergencyFilter && !c.emergency_types.includes(emergencyFilter)) return false;
      if (sectorFilter && c.sector !== sectorFilter) return false;
      if (statusFilter && c.operational_status !== statusFilter) return false;
      return matchesCenterNeeds(c, categoryFilter, urgencyFilter);
    });
  }, [centers, provinceFilter, emergencyFilter, sectorFilter, statusFilter, urgencyFilter, categoryFilter]);

  const flatNeeds = useMemo(() => {
    return filteredCenters.flatMap((c) =>
      c.needs
        .filter((n) => {
          if (urgencyFilter && n.urgency !== urgencyFilter) return false;
          if (categoryFilter && n.category !== categoryFilter) return false;
          if (!urgencyFilter && n.urgency === 'cubierta') return false;
          return true;
        })
        .map((n) => ({
          center: c,
          need: n,
          anchor: `${c.slug}#${shortHash(`${c.slug}|${n.item_name}|${n.urgency}`)}`,
        }))
    );
  }, [filteredCenters, urgencyFilter, categoryFilter]);

  const provinceStats = useMemo(() => {
    const map = new Map<
      string,
      {
        province: string;
        centers: number;
        active: number;
        saturated: number;
        criticalNeeds: number;
        highNeeds: number;
        totalActiveNeeds: number;
      }
    >();
    for (const c of filteredCenters) {
      const curr = map.get(c.province) || {
        province: c.province,
        centers: 0,
        active: 0,
        saturated: 0,
        criticalNeeds: 0,
        highNeeds: 0,
        totalActiveNeeds: 0,
      };
      curr.centers += 1;
      if (c.operational_status === 'activo') curr.active += 1;
      if (c.operational_status === 'saturado') curr.saturated += 1;
      for (const n of c.needs) {
        if (n.urgency === 'cubierta') continue;
        curr.totalActiveNeeds += 1;
        if (n.urgency === 'critica') curr.criticalNeeds += 1;
        if (n.urgency === 'alta') curr.highNeeds += 1;
      }
      map.set(c.province, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.criticalNeeds - a.criticalNeeds);
  }, [filteredCenters]);

  const hasField = (f: SelectableField) => selectedFields.includes(f);

  // Declarative GraphQL-style query preview reflecting the user's selections
  const queryPreview = useMemo(() => {
    const args: string[] = [];
    if (provinceFilter) args.push(`province: "${provinceFilter}"`);
    if (emergencyFilter) args.push(`emergencyType: "${emergencyFilter}"`);
    if (sectorFilter) args.push(`sector: "${sectorFilter}"`);
    if (statusFilter) args.push(`status: "${statusFilter}"`);
    if (urgencyFilter) args.push(`urgency: "${urgencyFilter}"`);
    if (categoryFilter) args.push(`category: "${categoryFilter}"`);
    if (mcpQuery.trim()) args.push(`paquidermusQuery: "${mcpQuery.trim()}"`);

    const argStr = args.length ? `(${args.join(', ')})` : '';
    const fieldsBlock =
      scope === 'provinces'
        ? ['province', 'centersCount', 'activeCount', 'saturatedCount', 'criticalNeeds', 'totalActiveNeeds']
        : selectedFields.map((f) => {
            if (f === 'needs') return 'needs { category item_name urgency quantity_needed }';
            if (f === 'coords') return 'coords { latitude longitude }';
            return f;
          });

    return [
      `query InformeAyudaEcuador {`,
      `  ${scope}${argStr} {`,
      ...fieldsBlock.map((line) => `    ${line}`),
      `  }`,
      `}`,
    ].join('\n');
  }, [scope, selectedFields, provinceFilter, emergencyFilter, sectorFilter, statusFilter, urgencyFilter, categoryFilter, mcpQuery]);

  // Structured serialized outputs
  const serializedOutput = useMemo(() => {
    const now = new Date().toISOString();

    if (format === 'lnd') {
      const lines = [
        '# Informe a la medida — ayudaecuador.online',
        '',
        `// profile: lnd-1.1 · scope: ${scope} · generated_at: ${now} · pii_redacted: true`,
        '',
        '---',
        '',
        '@source ayudaecuador-online',
        'title: ayudaecuador.online — Reporte filtrado de centros verificados',
        'type: referencia',
        'url: https://app.ayudaecuador.online/api/v1/public/centers.lnd',
        '@@',
        '',
      ];

      if (scope === 'emergencies') {
        for (const em of filteredEmergencies) {
          lines.push(`@claim ${em.code.toLowerCase()}`);
          lines.push(`text: ${em.title} (${em.provinces.join(', ')}) — ${EMERGENCY_ALERT_LABELS[em.alert_level]}.`);
          lines.push('certainty: Verified');
          lines.push(`source: ${em.sources[0]?.url || em.issuing_org}`);
          lines.push(`category: ${em.category}`);
          lines.push(`status: ${em.status}`);
          lines.push(`event_date: ${em.event_date}`);
          lines.push(`issuing_org: ${em.issuing_org}`);
          lines.push(`summary: ${em.summary}`);
          lines.push('@@');
          lines.push('');
        }
      } else if (scope === 'provinces') {
        for (const row of provinceStats) {
          lines.push(`@stat provincia-${row.province.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
          lines.push(`province: ${row.province}`);
          lines.push(`centers: ${row.centers}`);
          lines.push(`active: ${row.active}`);
          lines.push(`saturated: ${row.saturated}`);
          lines.push(`critical_needs: ${row.criticalNeeds}`);
          lines.push(`total_active_needs: ${row.totalActiveNeeds}`);
          lines.push('source: ayudaecuador-online');
          lines.push('@@');
          lines.push('');
        }
      } else {
        for (const c of filteredCenters) {
          const activeNeeds = c.needs.filter((n) => {
            if (urgencyFilter && n.urgency !== urgencyFilter) return false;
            if (categoryFilter && n.category !== categoryFilter) return false;
            return n.urgency !== 'cubierta';
          });
          const needsStr = activeNeeds
            .map((n) => `[${n.urgency}|${n.category}] ${n.item_name} (${n.quantity_needed})`)
            .join('; ');
          const hash = shortHash(`${c.slug}|${c.operational_status}|${needsStr}`);

          lines.push(`@claim ${c.slug}`);
          lines.push(`text: ${c.name} (${c.province} / ${c.canton}) — ${statusLabel(c.operational_status)}.`);
          lines.push(`certainty: ${c.confirmation_status === 'por_confirmar' ? 'Quarantined' : 'Verified'}`);
          lines.push('source: ayudaecuador-online');
          if (hasField('slug')) lines.push(`slug: ${c.slug}`);
          if (hasField('sector')) lines.push(`sector: ${c.sector}`);
          if (hasField('entity_type')) lines.push(`entity_type: ${c.entity_type}`);
          if (hasField('province')) lines.push(`province: ${c.province}`);
          if (hasField('canton')) lines.push(`canton: ${c.canton}`);
          if (hasField('address_line')) lines.push(`address: ${c.address_line}`);
          if (hasField('coords')) lines.push(`coords: ${c.latitude.toFixed(6)}, ${c.longitude.toFixed(6)}`);
          if (hasField('operational_status')) lines.push(`operational_status: ${c.operational_status}`);
          if (hasField('operating_hours')) lines.push(`hours: ${c.operating_hours}`);
          if (hasField('emergency_types')) lines.push(`emergency_types: ${c.emergency_types.join(', ')}`);
          if (hasField('accepted_types')) lines.push(`accepted_types: ${c.accepted_types.join(', ')}`);
          if (hasField('needs')) lines.push(`needs: ${needsStr || 'Sin pedidos publicados. Confirmar con el centro.'}`);
          if (hasField('anchor_hash')) lines.push(`hash: ${hash}`);
          lines.push('@@');
          lines.push('');
        }
      }
      return lines.join('\n');
    }

    if (scope === 'emergencies') {
      if (format === 'json') return JSON.stringify({ scope, generated_at: now, data: filteredEmergencies }, null, 2);
      if (format === 'csv') {
        return [
          ['codigo', 'titulo', 'tipo', 'alerta', 'estado', 'provincias', 'entidad', 'fecha', 'fuente'].join(','),
          ...filteredEmergencies.map((em) =>
            [em.code, em.title, em.category, em.alert_level, em.status, em.provinces.join('; '), em.issuing_org, em.event_date, em.sources[0]?.url].map(csvCell).join(',')
          ),
        ].join('\n');
      }
      return [
        '# Emergencias activas, ayudaecuador.online',
        ...filteredEmergencies.map((em) =>
          [
            `\n## ${em.title}`,
            `- ${EMERGENCY_ALERT_LABELS[em.alert_level]}. ${em.provinces.join(', ')}. ${em.issuing_org}, ${em.event_date}`,
            `- ${em.summary}`,
            ...em.sources.map((s) => `- Fuente: ${s.label} ${s.url}`),
          ].join('\n')
        ),
      ].join('\n');
    }

    if (format === 'geojson') {
      return JSON.stringify(
        {
          type: 'FeatureCollection',
          name: `ayudaecuador_informe_${scope}`,
          generated_at: now,
          features: filteredCenters.map((c) => ({
            type: 'Feature',
            id: c.slug,
            geometry: { type: 'Point', coordinates: [c.longitude, c.latitude] },
            properties: {
              ...(hasField('name') ? { name: c.name } : {}),
              ...(hasField('slug') ? { slug: c.slug } : {}),
              ...(hasField('sector') ? { sector: c.sector } : {}),
              ...(hasField('province') ? { province: c.province } : {}),
              ...(hasField('canton') ? { canton: c.canton } : {}),
              ...(hasField('address_line') ? { address_line: c.address_line } : {}),
              ...(hasField('entity_type') ? { entity_type: c.entity_type } : {}),
              ...(hasField('operational_status') ? { operational_status: c.operational_status } : {}),
              ...(hasField('operating_hours') ? { operating_hours: c.operating_hours } : {}),
              ...(hasField('emergency_types') ? { emergency_types: c.emergency_types } : {}),
              ...(hasField('accepted_types') ? { accepted_types: c.accepted_types } : {}),
              ...(hasField('needs')
                ? { needs: c.needs.filter((n) => n.urgency !== 'cubierta') }
                : {}),
              ...(hasField('anchor_hash')
                ? { anchor_hash: shortHash(`${c.slug}|${c.operational_status}`) }
                : {}),
            },
          })),
        },
        null,
        2
      );
    }

    if (format === 'json') {
      if (scope === 'provinces') {
        return JSON.stringify({ scope, generated_at: now, data: provinceStats }, null, 2);
      }
      if (scope === 'needs') {
        return JSON.stringify(
          {
            scope,
            generated_at: now,
            data: flatNeeds.map(({ center, need, anchor }) => ({
              ...(hasField('name') ? { center_name: center.name } : {}),
              ...(hasField('slug') ? { center_slug: center.slug } : {}),
              ...(hasField('province') ? { province: center.province } : {}),
              ...(hasField('canton') ? { canton: center.canton } : {}),
              ...(hasField('address_line') ? { address_line: center.address_line } : {}),
              ...(hasField('operating_hours') ? { operating_hours: center.operating_hours } : {}),
              item: need,
              ...(hasField('anchor_hash') ? { anchor } : {}),
            })),
          },
          null,
          2
        );
      }
      return JSON.stringify(
        {
          scope,
          generated_at: now,
          data: filteredCenters.map((c) => {
            const obj: Record<string, unknown> = {};
            if (hasField('name')) obj.name = c.name;
            if (hasField('slug')) obj.slug = c.slug;
            if (hasField('sector')) obj.sector = c.sector;
            if (hasField('entity_type')) obj.entity_type = c.entity_type;
            if (hasField('province')) obj.province = c.province;
            if (hasField('canton')) obj.canton = c.canton;
            if (hasField('address_line')) obj.address_line = c.address_line;
            if (hasField('coords')) obj.coords = { latitude: c.latitude, longitude: c.longitude };
            if (hasField('operational_status')) obj.operational_status = c.operational_status;
            if (hasField('operating_hours')) obj.operating_hours = c.operating_hours;
            if (hasField('emergency_types')) obj.emergency_types = c.emergency_types;
            if (hasField('accepted_types')) obj.accepted_types = c.accepted_types;
            if (hasField('needs')) obj.needs = c.needs.filter((n) => n.urgency !== 'cubierta');
            if (hasField('anchor_hash')) obj.anchor_hash = shortHash(`${c.slug}|${c.operational_status}`);
            return obj;
          }),
        },
        null,
        2
      );
    }

    if (format === 'markdown' || format === 'readable') {
      const header = [
        `# Informe ayudaecuador.online`,
        `Generado: ${new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })} · Solo centros verificados (sin PII)`,
        '',
      ];
      if (scope === 'provinces') {
        header.push('| Provincia | Centros | Activos | Saturados | Urgencia crítica | Total insumos |');
        header.push('| :--- | ---: | ---: | ---: | ---: | ---: |');
        for (const r of provinceStats) {
          header.push(`| ${r.province} | ${r.centers} | ${r.active} | ${r.saturated} | ${r.criticalNeeds} | ${r.totalActiveNeeds} |`);
        }
      } else if (scope === 'needs') {
        header.push('| Insumo | Categoría | Urgencia | Cantidad | Centro | Cantón |');
        header.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
        for (const { center, need } of flatNeeds) {
          header.push(`| ${need.item_name} | ${need.category} | ${urgencyLabel(need.urgency)} | ${need.quantity_needed} | ${center.name} | ${center.canton} |`);
        }
      } else {
        for (const c of filteredCenters) {
          header.push(`## ${c.name}`);
          header.push(`- Ubicación: ${c.province} / ${c.canton} — ${c.address_line}`);
          header.push(`- Estado: ${statusLabel(c.operational_status)} · Horario: ${c.operating_hours}`);
          if (hasField('needs')) {
            const active = c.needs.filter((n) => n.urgency !== 'cubierta');
            if (active.length) {
              header.push(`- Necesidades: ${active.map((n) => `${n.item_name} (${urgencyLabel(n.urgency)}, ${n.quantity_needed})`).join('; ')}`);
            }
          }
          header.push('');
        }
      }
      return header.join('\n');
    }

    if (format === 'csv') {
      if (scope === 'provinces') {
        const rows = [['provincia', 'centros', 'activos', 'saturados', 'necesidades_criticas', 'necesidades_activas'].join(',')];
        for (const r of provinceStats) {
          rows.push([r.province, r.centers, r.active, r.saturated, r.criticalNeeds, r.totalActiveNeeds].map(csvCell).join(','));
        }
        return rows.join('\n');
      }
      if (scope === 'needs') {
        const rows = [['centro', 'provincia', 'canton', 'categoria', 'insumo', 'urgencia', 'cantidad', 'horario'].join(',')];
        for (const { center, need } of flatNeeds) {
          rows.push([center.name, center.province, center.canton, need.category, need.item_name, need.urgency, need.quantity_needed, center.operating_hours].map(csvCell).join(','));
        }
        return rows.join('\n');
      }
      const cols = selectedFields;
      const rows = [cols.join(',')];
      for (const c of filteredCenters) {
        const vals = cols.map((f) => {
          if (f === 'coords') return `${c.latitude.toFixed(6)},${c.longitude.toFixed(6)}`;
          if (f === 'emergency_types') return c.emergency_types.join('; ');
          if (f === 'accepted_types') return c.accepted_types.join('; ');
          if (f === 'needs') return c.needs.filter((n) => n.urgency !== 'cubierta').map((n) => `${n.item_name} (${n.urgency})`).join('; ');
          if (f === 'anchor_hash') return shortHash(`${c.slug}|${c.operational_status}`);
          return c[f as keyof PreviewCenter] ?? '';
        });
        rows.push(vals.map(csvCell).join(','));
      }
      return rows.join('\n');
    }

    return '';
  }, [format, scope, filteredCenters, flatNeeds, provinceStats, selectedFields, urgencyFilter, categoryFilter, filteredEmergencies]);

  const handleRunPaquidermus = async () => {
    const q = mcpQuery.trim();
    if (q.length < 2) {
      setMcpError('Escribe al menos 2 caracteres para consultar en Paquidermus Index.');
      return;
    }
    setMcpLoading(true);
    setMcpError(null);
    setMcpHits(null);
    try {
      const res = await fetch('/api/integrations/paquidermus/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, mode: mcpMode, limit: 8 }),
      });
      const json = await res.json();
      if (!res.ok || !json.connected) {
        throw new Error(json.error || 'No se pudo consultar Paquidermus Index en este momento.');
      }
      const resultObj = json.result as { results?: PaquidermusHit[]; blocks?: PaquidermusHit[] } | PaquidermusHit[] | null;
      const hits: PaquidermusHit[] = Array.isArray(resultObj)
        ? resultObj
        : Array.isArray(resultObj?.results)
          ? resultObj.results
          : Array.isArray(resultObj?.blocks)
            ? resultObj.blocks
            : [];
      setMcpHits(hits);
      setMcpMeta({ namespace: json.namespace, mode: json.mode });
      pushToast({
        title: hits.length > 0 ? 'Respondió Paquidermus' : 'Paquidermus no devolvió bloques',
        detail: `${hits.length} resultado${hits.length === 1 ? '' : 's'} en modo ${json.mode || mcpMode}.`,
        tone: hits.length > 0 ? 'success' : 'warning',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error consultando el índice.';
      setMcpError(message);
      pushToast({ title: 'Error al consultar Paquidermus', detail: message, tone: 'error' });
    } finally {
      setMcpLoading(false);
    }
  };

  const handleSyncIndex = async () => {
    setSyncLoading(true);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/integrations/paquidermus/sync', { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.connected) {
        throw new Error(json.error || 'Paquidermus no respondió al sincronizar.');
      }
      const files = Array.isArray(json.indexed_files) ? json.indexed_files.join(', ') : 'centers.lnd';
      const message = `Índice sincronizado (${json.bytes_sent} bytes, ${files}) en ${json.namespace}.`;
      setSyncMessage(message);
      pushToast({ title: 'Sincronización con Paquidermus lista', detail: message, tone: 'success' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo sincronizar el índice.';
      setSyncMessage(message);
      pushToast({ title: 'No se pudo sincronizar Paquidermus', detail: message, tone: 'error' });
    } finally {
      setSyncLoading(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextWithToast(text, key === 'query' ? 'Consulta copiada' : 'Salida copiada');
    if (!ok) return;
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleDownload = () => {
    const extMap: Record<OutputFormat, { ext: string; mime: string }> = {
      readable: { ext: 'md', mime: 'text/markdown;charset=utf-8' },
      lnd: { ext: 'lnd', mime: 'text/plain;charset=utf-8' },
      json: { ext: 'json', mime: 'application/json;charset=utf-8' },
      geojson: { ext: 'geojson', mime: 'application/geo+json;charset=utf-8' },
      markdown: { ext: 'md', mime: 'text/markdown;charset=utf-8' },
      csv: { ext: 'csv', mime: 'text/csv;charset=utf-8' },
    };
    const meta = extMap[format];
    const content = serializedOutput;
    const blob = new Blob([content], { type: meta.mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `informe-ayudaecuador-${scope}.${meta.ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    pushToast({ title: 'Informe exportado', detail: link.download, tone: 'success' });
  };

  const resetFilters = () => {
    setProvinceFilter('');
    setEmergencyFilter('');
    setSectorFilter('');
    setStatusFilter('');
    setUrgencyFilter('');
    setCategoryFilter('');
    setMcpQuery('');
    setMcpHits(null);
    setMcpError(null);
  };

  const pickScope = (id: ReportScope) => {
    setScope(id);
    if (id !== 'centers' && format === 'geojson') setFormat('readable');
  };
  const count = scope === 'centers' ? filteredCenters.length : scope === 'needs' ? flatNeeds.length : scope === 'provinces' ? provinceStats.length : filteredEmergencies.length;
  const nothing = <Empty title="Nada coincide con esos filtros" action={<Button variant="quiet" onClick={resetFilters}>Quitar filtros</Button>} />;
  const readableField = (f: SelectableField) => scope === 'centers' ? hasField(f) : f === 'name' || f === 'canton' ? hasField(f) : true;

  return (
    <Page>
      <Section title="Elige qué quieres" hint="Solo usa datos públicos ya verificados, sin datos personales.">
        <Actions>
          {REPORT_PRESETS.map((p) => (
            <Button key={p.id} variant="quiet" compact onClick={() => applyPreset(p)}>{p.label}</Button>
          ))}
        </Actions>
        <Fields two>
          <SelectField label="Informe de" value={scope} onChange={(e) => pickScope(e.target.value as ReportScope)}>
            <option value="centers">Centros</option>
            <option value="needs">Lo que se necesita</option>
            <option value="provinces">Resumen por provincia</option>
            <option value="emergencies">Emergencias activas</option>
          </SelectField>
          <SelectField label="Provincia" value={provinceFilter} onChange={(e) => setProvinceFilter(e.target.value)}>
            <option value="">Todas</option>
            {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
          </SelectField>
        </Fields>
        <More summary="Más filtros">
          <Fields two>
            <SelectField label="Tipo de emergencia" value={emergencyFilter} onChange={(e) => setEmergencyFilter(e.target.value as EmergencyTypeId | '')}>
              <option value="">Todos</option>
              {EMERGENCY_CATEGORIES.map((em) => <option key={em.id} value={em.id}>{em.shortLabel}</option>)}
            </SelectField>
            <SelectField label="Quién lo administra" value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value as EntitySector | '')}>
              <option value="">Todos</option>
              {(Object.keys(ENTITY_SECTOR_LABELS) as EntitySector[]).map((s) => <option key={s} value={s}>{ENTITY_SECTOR_LABELS[s]}</option>)}
            </SelectField>
            <SelectField label="Estado del centro" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Todos</option>
              <option value="activo">Activo</option>
              <option value="por_confirmar">Por confirmar</option>
              <option value="saturado">Lleno</option>
              <option value="cerrado_temporal">Cerrado por ahora</option>
            </SelectField>
            <SelectField label="Urgencia" value={urgencyFilter} onChange={(e) => setUrgencyFilter(e.target.value)}>
              <option value="">Todas</option>
              <option value="critica">Crítica</option>
              <option value="alta">Alta</option>
              <option value="media">Media</option>
            </SelectField>
            <SelectField label="Qué se necesita" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">Todo</option>
              {NEED_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </SelectField>
          </Fields>
          <div><Button variant="quiet" onClick={resetFilters}>Quitar filtros</Button></div>
        </More>
        {scope !== 'provinces' && scope !== 'emergencies' && (
          <More summary={`Datos que incluye (${selectedFields.length} de ${FIELD_OPTIONS.length})`}>
            <Fields two>
              {FIELD_OPTIONS.map((o) => <Check key={o.id} label={o.label} checked={selectedFields.includes(o.id)} onChange={() => toggleField(o.id)} />)}
            </Fields>
          </More>
        )}
      </Section>

      <Section title={`Tu informe (${count})`}>
        <Toolbar>
          <SelectField label="Formato" value={format} onChange={(e) => setFormat(e.target.value as OutputFormat)}>
            <option value="readable">Para leer</option>
            <option value="csv">Hoja de cálculo (CSV)</option>
            <option value="markdown">Texto (Markdown)</option>
            <option value="json">Datos (JSON)</option>
            {scope === 'centers' && <option value="geojson">Mapa (GeoJSON)</option>}
            <option value="lnd">Verificable (.lnd)</option>
          </SelectField>
          <Button icon={Download} onClick={handleDownload}>Descargar</Button>
          <Button variant="quiet" icon={copiedKey === 'output' ? CheckIcon : Copy} onClick={() => void handleCopy('output', serializedOutput)}>
            <span aria-live="polite">{copiedKey === 'output' ? 'Copiado' : 'Copiar'}</span>
          </Button>
        </Toolbar>

        {format !== 'readable' ? (
          <pre className={PRE} style={{ maxHeight: '34rem' }}>{serializedOutput}</pre>
        ) : scope === 'emergencies' ? (
          filteredEmergencies.length === 0 ? (
            <Empty
              title="No hay emergencias activas comprobadas"
              action={onOpenVerification && <Button variant="quiet" onClick={onOpenVerification}>Ir a Verificación</Button>}
            >
              Aparecen aquí cuando alguien las registra con su fuente oficial.
            </Empty>
          ) : (
            <List label="Emergencias">
              {filteredEmergencies.map((em) => (
                <Row key={em.id} title={em.title} meta={`${em.provinces.join(', ')}. ${em.issuing_org}, ${em.event_date}`} aside={<Status tone="warn">{EMERGENCY_ALERT_LABELS[em.alert_level]}</Status>}>
                  <p>{em.summary}</p>
                  <Facts items={[['Tipo', EMERGENCY_CATEGORY_LABELS[em.category]], ['Estado', EMERGENCY_STATUS_LABELS[em.status]], ['Código', em.code]]} />
                  <Actions>{em.sources.map((s, i) => <OutLink key={`${em.id}-${i}`} href={s.url}>{s.label}</OutLink>)}</Actions>
                </Row>
              ))}
            </List>
          )
        ) : count === 0 ? nothing : scope === 'provinces' ? (
          <DataTable
            label="Resumen por provincia"
            rows={provinceStats}
            rowKey={(r) => r.province}
            columns={[
              { head: 'Provincia', cell: (r) => <strong>{r.province}</strong> },
              { head: 'Centros', cell: (r) => r.centers },
              { head: 'Activos', cell: (r) => r.active },
              { head: 'Llenos', cell: (r) => r.saturated },
              { head: 'Necesidades críticas', cell: (r) => r.criticalNeeds },
              { head: 'Necesidades en total', cell: (r) => r.totalActiveNeeds },
            ]}
          />
        ) : scope === 'needs' ? (
          <DataTable
            label="Lo que se necesita"
            rows={flatNeeds}
            rowKey={(r, i) => `${r.anchor}-${i}`}
            columns={[
              { head: 'Qué', cell: (r) => <strong>{r.need.item_name}</strong> },
              { head: 'Urgencia', cell: (r) => urgencyLabel(r.need.urgency) },
              { head: 'Cantidad', cell: (r) => r.need.quantity_needed },
              ...(readableField('name') ? [{ head: 'Centro', cell: (r: (typeof flatNeeds)[number]) => r.center.name }] : []),
              ...(readableField('canton') ? [{ head: 'Lugar', cell: (r: (typeof flatNeeds)[number]) => `${r.center.canton}, ${r.center.province}` }] : []),
            ]}
          />
        ) : (
          <List label="Centros">
            {filteredCenters.map((c) => {
              const needs = c.needs.filter((n) => n.urgency !== 'cubierta');
              return (
                <Row
                  key={c.slug}
                  title={hasField('name') ? c.name : c.slug}
                  meta={[hasField('canton') && c.canton, hasField('province') && c.province].filter(Boolean).join(', ')}
                  aside={hasField('operational_status') && (
                    <Status tone={c.operational_status === 'activo' ? 'success' : 'warn'}>{statusLabel(c.operational_status)}</Status>
                  )}
                >
                  <Facts
                    items={[
                      hasField('address_line') && ['Dirección', c.address_line],
                      hasField('operating_hours') && ['Horario', c.operating_hours],
                      hasField('needs') && ['Necesita', needs.map((n) => `${n.item_name} (${urgencyLabel(n.urgency).toLowerCase()}, ${n.quantity_needed})`).join('; ')],
                      hasField('accepted_types') && ['Recibe', c.accepted_types.map((t) => NEED_CATEGORY_LABEL[t] || t).join(', ')],
                      hasField('emergency_types') && ['Emergencias', c.emergency_types.map((t) => EMERGENCY_CATEGORY_LABELS[t] || t).join(', ')],
                      hasField('sector') && ['Lo administra', ENTITY_SECTOR_LABELS[c.sector]],
                      hasField('entity_type') && ['Tipo', c.entity_type],
                      hasField('slug') && ['Código', c.slug],
                      hasField('coords') && ['Coordenadas', `${c.latitude.toFixed(5)}, ${c.longitude.toFixed(5)}`],
                      hasField('anchor_hash') && ['Huella', <code key="h">{shortHash(`${c.slug}|${c.operational_status}`)}</code>],
                    ]}
                  />
                </Row>
              );
            })}
          </List>
        )}
      </Section>

      <Section title="Para programadores">
        <More summary="Ver esta consulta como código">
          <pre className={PRE}>{queryPreview}</pre>
          <div><Button variant="quiet" onClick={() => void handleCopy('query', queryPreview)}>{copiedKey === 'query' ? 'Copiado' : 'Copiar consulta'}</Button></div>
        </More>
        <More summary="Buscar en el índice Paquidermus">
          <form onSubmit={(e) => { e.preventDefault(); if (!mcpLoading) void handleRunPaquidermus(); }}>
            <Toolbar>
              <TextField label="Qué buscas" type="search" error={mcpError ?? undefined} value={mcpQuery} onChange={(e) => setMcpQuery(e.target.value)} />
              <SelectField label="Modo" value={mcpMode} onChange={(e) => setMcpMode(e.target.value as PaquidermusMode)}>
                <option value="search">Búsqueda</option>
                <option value="context">Con contexto</option>
                <option value="recall">Recuperar (recall)</option>
              </SelectField>
              <Button type="submit" variant="quiet" busy={mcpLoading}>{mcpLoading ? 'Buscando' : 'Buscar'}</Button>
            </Toolbar>
          </form>
          {mcpHits !== null && (mcpHits.length === 0 ? (
            <Empty title="Sin resultados">Prueba otra palabra o actualiza el índice.</Empty>
          ) : (
            <>
              <p role="status">{mcpHits.length} resultados en {mcpMeta?.namespace || 'ayudaecuador'}.</p>
              <List label="Resultados del índice">
                {mcpHits.map((h, i) => (
                  <Row key={`${h.anchor || h.id || ''}-${i}`} title={h.title || h.id || h.ref || 'Registro'} meta={h.excerpt || h.content}>
                    <code style={{ overflowWrap: 'anywhere' }}>{h.anchor || h.ref || h.path}</code>
                  </Row>
                ))}
              </List>
            </>
          ))}
          <div>
            <Button variant="quiet" busy={syncLoading} onClick={() => !syncLoading && void handleSyncIndex()}>{syncLoading ? 'Actualizando' : 'Actualizar el índice'}</Button>
          </div>
          {syncMessage && <p role="status">{syncMessage}</p>}
        </More>
      </Section>
    </Page>
  );
}
