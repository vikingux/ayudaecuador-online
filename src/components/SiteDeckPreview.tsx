import FederatedPhoto from './FederatedPhoto';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown } from 'lucide-react';
import IntelligenceReportsSection from './IntelligenceReportsSection';
import { acceptedText, CENTER_STATUS, openNeeds, URGENCY_WORDS } from './centerWords';
import MapDetailModal, { type MapModalSubject } from './MapDetailModal';
import OperationalWorkflowsDeck from './OperationalWorkflowsDeck';
import QrPosterModal from './QrPosterModal';
import RoadNotice from './RoadNotice';
import {
  Actions, Button, ButtonLink, Check, Choices, Empty, Facts, List, More, Notice, OutLink, Page, Row, Section, SelectField, Status, Tabs,
  TextField, Toolbar, type Tone,
} from './ui/admin';
import type { InfrastructureReport } from './InfrastructureReportsPanel';
import type { TacticalRoleId } from '../data/tacticalCatalog';
import { publishCenters } from '../lib/centerConfirmation';
import { OFFICIAL_ASAMBLEA_CENTERS } from '../data/officialAsambleaCenters';
import { MTDH_2026_PDF_URL, OFFICIAL_MTDH_CENTERS } from '../data/officialMtdhCenters';
import {
  ENTITY_SECTOR_LABELS,
  SECTOR_PRIORITY_ORDER,
  matchesCenterNeeds,
  sortCentersByHierarchy,
  type PreviewCenter,
  type PreviewNeed,
} from '../types/sitedeck';
import { curatorAuthHeaders } from '../lib/curatorSession';
import { directionsUrl } from '../lib/situation';

const OsmFallbackMap = lazy(() => import('./OsmFallbackMap'));

interface SiteDeckPreviewProps {
  selectedProvince: string;
  onSelectProvince: (province: string) => void;
  activeRole: TacticalRoleId;
  helpCenter?: string;
  infrastructureReports?: InfrastructureReport[];
  externalFocusRequest?: { slug: string; openDrawer: boolean; nonce: number } | null;
  onCentersChange?: (centers: PreviewCenter[]) => void;
}

const CATEGORIES: { id: string; label: string }[] = [
  { id: '', label: 'Todo' },
  { id: 'agua', label: 'Agua' },
  { id: 'alimentos', label: 'Alimentos' },
  { id: 'medicina', label: 'Medicina' },
  { id: 'albergue', label: 'Albergue' },
  { id: 'saneamiento', label: 'Saneamiento' },
  { id: 'ropa', label: 'Ropa' },
  { id: 'rescate', label: 'Rescate' },
  { id: 'energia', label: 'Energía' },
  { id: 'conectividad', label: 'Conectividad' },
  { id: 'logistica', label: 'Logística' },
  { id: 'voluntarios', label: 'Voluntarios' },
  { id: 'salud_mental', label: 'Salud mental' },
  { id: 'veterinaria', label: 'Mascotas' },
];

export default function SiteDeckPreview({
  selectedProvince,
  onSelectProvince,
  activeRole,
  helpCenter,
  infrastructureReports = [],
  externalFocusRequest,
  onCentersChange,
}: SiteDeckPreviewProps) {
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSector, setSelectedSector] = useState('');
  const [selectedUrgency, setSelectedUrgency] = useState('');
  const [onlyActive, setOnlyActive] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [viewMode, setViewMode] = useState<'spatial' | 'list' | 'table'>(() => (window.matchMedia('(min-width: 1024px)').matches ? 'spatial' : 'list'));
  const [tableSort, setTableSort] = useState<{
    key: 'hierarchy' | 'name' | 'location' | 'status' | 'urgency' | 'hours';
    dir: 'asc' | 'desc';
  }>({ key: 'hierarchy', dir: 'asc' });
  const [tab, setTab] = useState<'centros' | 'solicitudes' | 'ciudadania'>(() => (window.location.hash === '#solicitudes' ? 'solicitudes' : 'centros'));
  const [limit, setLimit] = useState(20);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const focused = useRef(0);
  const [wide] = useState(() => window.matchMedia('(min-width: 1024px)').matches);

  // Live Spatial Catalog & Operational Workflows State (public-first hierarchy)
  const [centers, setCenters] = useState<PreviewCenter[]>(() =>
    sortCentersByHierarchy(publishCenters([...OFFICIAL_MTDH_CENTERS, ...OFFICIAL_ASAMBLEA_CENTERS]))
  );
  const [localInfra, setLocalInfra] = useState<InfrastructureReport[]>(infrastructureReports);

  // Map State
  const [selectedCenter, setSelectedCenter] = useState<PreviewCenter | null>(null);
  const [modalSubject, setModalSubject] = useState<MapModalSubject | null>(null);
  const [qrPosterCenter, setQrPosterCenter] = useState<PreviewCenter | null>(null);

  // Live Gemini Citizen Matcher
  const [donorQuery, setDonorQuery] = useState(
    ''
  );
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<{
    model: string;
    latency_ms: number;
    result: { answer: string; recommended_slugs: string[]; practical_tip: string };
  } | null>(null);

  useEffect(() => onCentersChange?.(centers), [centers, onCentersChange]);

  useEffect(() => {
    setLocalInfra(infrastructureReports);
  }, [infrastructureReports]);

  /** Trae los datos del servidor. Si no responde, se queda la última copia. */
  const refresh = useCallback(async () => {
    setRefreshing(true);
    const [c, i] = await Promise.allSettled([
      fetch('/api/public/centers').then((r) => (r.ok ? r.json() : Promise.reject(new Error()))),
      fetch('/api/v1/infrastructure').then((r) => (r.ok ? r.json() : Promise.reject(new Error()))),
    ]);
    if (c.status === 'fulfilled' && c.value.centers?.length) {
      const fresh = (c.value.centers as PreviewCenter[]).map((x) => ({ ...x, public_phone: undefined }));
      setCenters(sortCentersByHierarchy(fresh));
      const current = (slug: string) => fresh.find((x) => x.slug === slug);
      setSelectedCenter((prev) => (prev && (current(prev.slug) ?? null)));
      setModalSubject((prev) => {
        if (prev?.kind !== 'center') return prev;
        const center = current(prev.center.slug);
        return center ? { kind: 'center', center } : null;
      });
    }
    if (i.status === 'fulfilled' && i.value.reports) setLocalInfra(i.value.reports);
    setRefreshNote(
      c.status === 'fulfilled'
        ? `Actualizado a las ${new Date().toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}`
        : 'Sin conexión: ves la última copia guardada'
    );
    setRefreshing(false);
  }, []);
  useEffect(() => void refresh(), [refresh]);

  useEffect(() => {
    // Una sola vez por enlace: los centros se vuelven a pedir con cada cambio
    if (!externalFocusRequest || focused.current === externalFocusRequest.nonce) return;
    const found = centers.find((c) => c.slug === externalFocusRequest.slug);
    if (found) {
      focused.current = externalFocusRequest.nonce;
      setSelectedCenter(found);
      setTab('centros');
      if (externalFocusRequest.openDrawer) {
        setModalSubject({ kind: 'center', center: found });
      }
    }
  }, [externalFocusRequest, centers]);

  const provinces = useMemo(
    () => Array.from(new Set(centers.map((c) => c.province))).sort(),
    [centers]
  );

  const filteredCenters = useMemo(() => {
    const filtered = centers.filter((c) => {
      if (selectedProvince && c.province !== selectedProvince) return false;
      if (selectedSector && c.sector !== selectedSector) return false;
      if (onlyActive && c.operational_status !== 'activo') return false;
      if (!matchesCenterNeeds(c, selectedCategory, selectedUrgency)) return false;
      if (searchText.trim()) {
        const q = searchText.toLowerCase();
        const blob = `${c.name} ${c.province} ${c.canton} ${c.address_line} ${c.needs
          .map((n) => n.item_name)
          .join(' ')} ${c.accepted_items?.join(' ') ?? ''}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
    return sortCentersByHierarchy(filtered);
  }, [centers, selectedProvince, selectedSector, selectedUrgency, onlyActive, selectedCategory, searchText]);

  const sortedTableCenters = useMemo(() => {
    const urgencyRank = (u?: PreviewNeed['urgency']) =>
      u === 'critica' ? 0 : u === 'alta' ? 1 : u === 'media' ? 2 : 3;
    const statusRank = (s: PreviewCenter['operational_status']) =>
      s === 'activo' ? 0 : s === 'por_confirmar' ? 1 : s === 'saturado' ? 2 : 3;
    const copy = [...filteredCenters];
    copy.sort((a, b) => {
      let cmp = 0;
      if (tableSort.key === 'hierarchy') {
        cmp = (SECTOR_PRIORITY_ORDER[a.sector] ?? 9) - (SECTOR_PRIORITY_ORDER[b.sector] ?? 9);
        if (cmp === 0) cmp = (a.official_source_url ? 0 : 1) - (b.official_source_url ? 0 : 1);
        if (cmp === 0) cmp = a.province.localeCompare(b.province, 'es');
      } else if (tableSort.key === 'name') {
        cmp = a.name.localeCompare(b.name, 'es');
      } else if (tableSort.key === 'location') {
        cmp = `${a.province} ${a.canton}`.localeCompare(`${b.province} ${b.canton}`, 'es');
      } else if (tableSort.key === 'status') {
        cmp = statusRank(a.operational_status) - statusRank(b.operational_status);
      } else if (tableSort.key === 'urgency') {
        cmp = urgencyRank(openNeeds(a)[0]?.urgency) - urgencyRank(openNeeds(b)[0]?.urgency);
      } else if (tableSort.key === 'hours') {
        cmp = a.operating_hours.localeCompare(b.operating_hours, 'es');
      }
      return tableSort.dir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [filteredCenters, tableSort]);

  const toggleTableSort = (key: typeof tableSort.key) => {
    setTableSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'asc' }
    );
  };

  const filteredInfra = useMemo(() => {
    return localInfra.filter((r) => {
      if (selectedProvince && r.province !== selectedProvince) return false;
      if (selectedUrgency && r.urgency !== selectedUrgency) return false;
      return true;
    });
  }, [localInfra, selectedProvince, selectedUrgency]);

  const handleCitizenMatch = async () => {
    setMatchLoading(true);
    setMatchError(null);
    try {
      const res = await fetch('/api/ai/citizen-match', {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ query: donorQuery, centers }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMatchError(data.error || 'No se pudo consultar el asistente ciudadano.');
        return;
      }
      setMatchResult(data);
    } catch {
      setMatchError('Error de conexión con el servidor.');
    } finally {
      setMatchLoading(false);
    }
  };

  const status = (c: PreviewCenter) => {
    const [label, tone] = CENTER_STATUS[c.operational_status] ?? [c.operational_status, 'neutral' as Tone];
    return <Status tone={tone}>{label}</Status>;
  };
  const openCard = (c: PreviewCenter) => {
    setSelectedCenter(c);
    setModalSubject({ kind: 'center', center: c });
  };

  const map = (
    <Suspense fallback={<p role="status">Cargando el mapa…</p>}>
      <OsmFallbackMap
        centers={filteredCenters}
        infrastructureReports={filteredInfra}
        selectedCenter={selectedCenter}
        onSelectCenter={setSelectedCenter}
        onOpenDrawer={openCard}
        onOpenInfraReport={(r) => setModalSubject({ kind: 'infra', report: r })}
      />
    </Suspense>
  );

  const list = (
    <div className="grid gap-4 min-w-0">
      <List label="Centros verificados">
        {filteredCenters.slice(0, limit).map((c) => (
          <Row
            key={c.slug}
            title={c.name}
            meta={`${c.canton}, ${c.province}`}
            aside={status(c)}
            open={selectedCenter?.slug === c.slug}
            onToggle={() => setSelectedCenter(selectedCenter?.slug === c.slug ? null : c)}
          >
            <Facts
              items={[
                ['Dirección', c.address_line],
                c.location_precision !== 'verificada' && ['En el mapa', 'El punto es aproximado. Guíate por la dirección.'],
                ['Horario', c.operating_hours],
                ['Necesita', openNeeds(c).slice(0, 3).map((n) => `${n.item_name} (${URGENCY_WORDS[n.urgency] ?? n.urgency})`).join(', ')],
                ['Recibe', acceptedText(c)],
                ['Administra', ENTITY_SECTOR_LABELS[c.sector]],
              ]}
            />
            <RoadNotice province={c.province} reports={localInfra} />
            <div className="max-w-sm"><FederatedPhoto media={c.media} photos={c.photos} alt={c.name} /></div>
            <Actions>
              {viewMode === 'list' && <Button variant="quiet" compact onClick={() => setViewMode('spatial')}>Ver en el mapa</Button>}
              <Button variant="quiet" compact onClick={() => openCard(c)}>Abrir ficha</Button>
              <ButtonLink variant="quiet" compact href={directionsUrl(c.latitude, c.longitude)} target="_blank" rel="noreferrer">Cómo llegar</ButtonLink>
              {c.official_source_url && <OutLink href={c.official_source_url} about={c.name}>Fuente oficial</OutLink>}
            </Actions>
          </Row>
        ))}
      </List>
      {filteredCenters.length > limit && (
        <div><Button variant="quiet" onClick={() => setLimit(limit + 20)}>Ver más ({filteredCenters.length - limit})</Button></div>
      )}
    </div>
  );

  return (
    <Page>
      <Tabs
        label="Centros y mapa"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'centros', label: 'Centros', count: centers.length },
          { id: 'solicitudes', label: 'Solicitudes y avisos' },
          { id: 'ciudadania', label: 'Lo que dice la gente' },
        ]}
      />

      {tab === 'centros' && (
        <Section>
          <Toolbar>
            <TextField type="search" label="Buscar" placeholder="Nombre, cantón o insumo" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            <SelectField label="Provincia" value={selectedProvince} onChange={(e) => onSelectProvince(e.target.value)}>
              <option value="">Todas</option>
              {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
            </SelectField>
            <SelectField label="Qué recibe" value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </SelectField>
          </Toolbar>
          <div>
            <More summary="Más filtros">
              <Toolbar>
                <SelectField label="Quién lo administra" value={selectedSector} onChange={(e) => setSelectedSector(e.target.value)}>
                  <option value="">Todos</option>
                  {(Object.keys(ENTITY_SECTOR_LABELS) as PreviewCenter['sector'][]).map((k) => <option key={k} value={k}>{ENTITY_SECTOR_LABELS[k]}</option>)}
                </SelectField>
                <SelectField label="Urgencia" value={selectedUrgency} onChange={(e) => setSelectedUrgency(e.target.value)}>
                  <option value="">Todas</option>
                  <option value="critica">Muy urgente</option>
                  <option value="alta">Urgente</option>
                  <option value="media">Hace falta</option>
                </SelectField>
                <Check label="Solo los abiertos" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />
              </Toolbar>
            </More>
          </div>

          <div className="adm-section__head">
            <Choices
              label="Forma de ver los centros"
              options={[{ id: 'spatial', label: wide ? 'Lista y mapa' : 'Mapa' }, { id: 'list', label: 'Lista' }, { id: 'table', label: 'Tabla' }]}
              value={viewMode}
              onChange={setViewMode}
            />
            <Actions>
              {refreshNote && <span role="status" className="pub-hint">{refreshNote}</span>}
              <Button variant="quiet" compact busy={refreshing} onClick={() => !refreshing && void refresh()}>{refreshing ? 'Actualizando…' : 'Actualizar'}</Button>
            </Actions>
          </div>

          {filteredCenters.length === 0 ? (
            <Empty title="Ningún centro coincide con estos filtros">Quita un filtro o busca otra palabra.</Empty>
          ) : viewMode === 'table' ? (
            <table className="adm-table" aria-label="Centros verificados">
              <thead>
                <tr>
                  {([['name', 'Centro'], ['location', 'Lugar'], ['status', 'Estado'], ['urgency', 'Lo que más falta'], ['hours', 'Horario'], ['hierarchy', 'Administra']] as const).map(([key, label]) => (
                    <th key={key} scope="col" aria-sort={tableSort.key === key ? (tableSort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      <button type="button" className="inline-flex items-center gap-1 text-left" onClick={() => toggleTableSort(key)}>
                        {label} <ArrowUpDown size={16} className={tableSort.key === key ? '' : 'opacity-40'} aria-hidden="true" />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedTableCenters.map((c) => (
                  <tr key={c.slug}>
                    <td><button type="button" className="pub-link text-left" onClick={() => openCard(c)}>{c.name}</button></td>
                    <td data-label="Lugar">{c.canton}, {c.province}</td>
                    <td data-label="Estado">{status(c)}</td>
                    <td data-label="Lo que más falta">{openNeeds(c).slice(0, 1).map((n) => `${n.item_name} (${URGENCY_WORDS[n.urgency]})`)[0] ?? 'Por confirmar'}</td>
                    <td data-label="Horario">{c.operating_hours}</td>
                    <td data-label="Administra">{ENTITY_SECTOR_LABELS[c.sector]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : viewMode === 'list' ? list : wide ? (
            <div className="grid grid-cols-[minmax(0,25rem)_minmax(0,1fr)] gap-8 items-start">
              {list}
              <div className="sticky top-20">{map}</div>
            </div>
          ) : map}

          {activeRole !== 'public' && <More summary="Preguntar a la IA dónde llevar algo">
              <form onSubmit={(e) => { e.preventDefault(); if (!matchLoading && donorQuery.trim()) void handleCitizenMatch(); }}>
                <Toolbar>
                  <TextField label="Qué tienes y dónde estás" hint="Ejemplo: agua embotellada y pañales, en Manta" value={donorQuery} onChange={(e) => setDonorQuery(e.target.value)} error={matchError ?? undefined} />
                  <Button type="submit" busy={matchLoading}>{matchLoading ? 'Buscando…' : 'Preguntar'}</Button>
                </Toolbar>
              </form>
              {matchResult && (
                <Notice tone="info" title="Respuesta de la IA" live="status">
                  <p>{matchResult.result.answer}</p>
                  <p>{matchResult.result.practical_tip}</p>
                  <p className="pub-hint">Confírmala con el centro antes de salir. Modelo: {matchResult.model}.</p>
                  <Actions>
                    {matchResult.result.recommended_slugs?.map((slug) => {
                      const found = centers.find((c) => c.slug === slug);
                      return found && <Button key={slug} variant="quiet" compact onClick={() => openCard(found)}>{found.name}</Button>;
                    })}
                  </Actions>
                </Notice>
              )}
            </More>}
          <p className="pub-hint">
            Primero aparecen los centros del Estado, luego empresas y organizaciones.{' '}
            <OutLink href={MTDH_2026_PDF_URL}>Lista oficial del MTDH 2026 (PDF)</OutLink>
          </p>
        </Section>
      )}

      {tab === 'ciudadania' && (
        <IntelligenceReportsSection
          selectedCategory={selectedCategory}
          selectedProvince={selectedProvince}
          onToggleCategory={setSelectedCategory}
          onToggleProvince={onSelectProvince}
          canUseAi={activeRole !== 'public'}
        />
      )}

      {tab === 'solicitudes' && (
        <OperationalWorkflowsDeck key={activeRole} activeRole={activeRole} helpCenter={helpCenter} centers={centers} onChanged={() => void refresh()} />
      )}

      <MapDetailModal
        subject={modalSubject}
        activeRole={activeRole}
        infrastructureReports={localInfra}
        onClose={() => setModalSubject(null)}
        onOpenQrPoster={(c) => setQrPosterCenter(c)}
      />

      <QrPosterModal center={qrPosterCenter} onClose={() => setQrPosterCenter(null)} />
    </Page>
  );
}
