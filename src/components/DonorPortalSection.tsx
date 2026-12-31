import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import QrDeliveryScanner from './QrDeliveryScanner';
import { useRegisterDonation } from '../public/useRegisterDonation';
import {
  balanceQuantity,
  DONATION_STATUS_LABELS,
  DONOR_INTENTS,
  EMERGENCY_CATEGORIES,
  ECUADOR_PROVINCES,
  ENTITY_SECTOR_LABELS,
  NEED_CATEGORIES,
  NEED_CATEGORY_LABEL,
  type DonationLot,
  type DonationTrackingStatus,
  type DonorActorType,
  type DonorIntentType,
  type EmergencyTypeId,
  type NeedCategory,
  type PreviewCenter,
  type PriorityMatchItem,
} from '../types/sitedeck';
import {
  Actions, Button, Choices, CopyButton, Dialog, Empty, Facts, Fields, List, LoadError, More, Notice, Page, Row, Section, SelectField, Skeleton,
  Status, Tabs, TextField, Toolbar, type Tone,
} from './ui/admin';
import ConsentCheck from './ui/ConsentCheck';
import { DonationStatus } from '../public/DonationStatus';
import { svgToDataUrl } from '../lib/svgToDataUrl';

interface DonorPortalSectionProps {
  centers: PreviewCenter[];
  initialProvince?: string;
  initialEmergencyType?: EmergencyTypeId | '';
  onFocusCenter?: (centerSlug: string) => void;
  /** Folio de un enlace o QR (#lote-…). Vacío abre el seguimiento. */
  lot?: { folio: string; nonce: number } | null;
  /** Solo el equipo cambia el estado de una donación. */
  canUpdate?: boolean;
}

interface QrLabelPayload {
  folio: string;
  target_url: string;
  short_url: string;
  external_redir_url?: string | null;
  source: 'internal_plus_redir' | 'internal_engine';
  donation: DonationLot;
  qr_svg: string;
  barcode_svg?: string;
}

const NEXT_STATUS_MAP: Record<DonationTrackingStatus, { next: DonationTrackingStatus; label: string } | null> = {
  comprometido: { next: 'almacenado', label: 'Marcar almacenado' },
  almacenado: { next: 'en_transito', label: 'Marcar en tránsito' },
  en_transito: { next: 'recibido_en_destino', label: 'Confirmar recepción' },
  recibido_en_destino: { next: 'entregado', label: 'Marcar entregado' },
  entregado: { next: 'verificado', label: 'Verificar entrega' },
  verificado: null,
};

const LOT_TONE: Record<DonationTrackingStatus, Tone> = {
  comprometido: 'neutral', almacenado: 'neutral', en_transito: 'warn', recibido_en_destino: 'info', entregado: 'info', verificado: 'success',
};
const BAND: Record<PriorityMatchItem['priority_band'], [string, Tone]> = {
  critica: ['Urgencia crítica', 'danger'], alta: ['Urgencia alta', 'warn'], media: ['Urgencia media', 'neutral'],
};
const when = (iso: string) => new Date(iso).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' });

export default function DonorPortalSection({
  centers,
  initialProvince = '',
  initialEmergencyType = '',
  onFocusCenter,
  lot: linkedLot = null,
  canUpdate = false,
}: DonorPortalSectionProps) {
  const [subTab, setSubTab] = useState<'donate' | 'track' | 'confirm'>(linkedLot ? (linkedLot.folio ? 'confirm' : 'track') : 'donate');

  // Donor intent & prioritizer state
  const [actorType, setActorType] = useState<DonorActorType>('empresa');
  const [intent, setIntent] = useState<DonorIntentType>('donar_bienes');
  const [category, setCategory] = useState<NeedCategory>('agua');
  const [emergencyType, setEmergencyType] = useState<EmergencyTypeId | ''>(initialEmergencyType);
  const [province, setProvince] = useState<string>(initialProvince);
  const [originProvince, setOriginProvince] = useState('');

  // Commitment registration form
  const [donorName, setDonorName] = useState('');
  const [donorPublic, setDonorPublic] = useState(false);
  const [donorContact, setDonorContact] = useState('');
  const [consent, setConsent] = useState(false);
  const [itemDescription, setItemDescription] = useState('');
  const [quantity, setQuantity] = useState('');
  const [selectedMatchSlug, setSelectedMatchSlug] = useState<string>('');

  // Server responses
  const [matches, setMatches] = useState<PriorityMatchItem[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState(false);
  const matchRequest = useRef<AbortController | null>(null);
  const register = useRegisterDonation();
  const [submitLoading, setSubmitLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdLot, setCreatedLot] = useState<DonationLot | null>(null);

  // Tracking lots state
  const [lots, setLots] = useState<DonationLot[]>([]);
  const [lotsLoading, setLotsLoading] = useState(false);
  const [trackSearch, setTrackSearch] = useState('');
  const [trackStatusFilter, setTrackStatusFilter] = useState('');
  const [updatingFolio, setUpdatingFolio] = useState<string | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);

  useEffect(() => {
    setSubTab(linkedLot ? (linkedLot.folio ? 'confirm' : 'track') : 'donate');
    setTrackSearch(linkedLot?.folio ?? '');
  }, [linkedLot]);

  // Printable QR modal state
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrData, setQrData] = useState<QrLabelPayload | null>(null);

  const provinces = useMemo(
    () => Array.from(new Set(centers.map((c) => c.province))).sort(),
    [centers]
  );

  // Sync incoming quick-jump filters from News panel
  useEffect(() => {
    if (initialProvince) setProvince(initialProvince);
  }, [initialProvince]);

  useEffect(() => {
    if (initialEmergencyType) setEmergencyType(initialEmergencyType);
  }, [initialEmergencyType]);

  // Adjust suggested category when intent changes
  const handleSelectIntent = (nextIntent: DonorIntentType) => {
    setIntent(nextIntent);
    const spec = DONOR_INTENTS.find((i) => i.id === nextIntent);
    if (spec && !spec.defaultCategories.includes(category)) {
      setCategory(spec.defaultCategories[0]);
    }
  };

  const loadMatches = useCallback(async () => {
    // Una respuesta tardía de la búsqueda anterior no debe cambiar el destino elegido.
    matchRequest.current?.abort();
    const controller = new AbortController();
    matchRequest.current = controller;
    setMatches([]);
    setMatchesLoading(true);
    setMatchesError(false);
    try {
      const res = await fetch('/api/v1/donations/match', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          province,
          emergency_type: emergencyType,
          limit: 6,
        }),
      });
      const json = await res.json();
      if (controller.signal.aborted) return;
      if (res.ok && Array.isArray(json.matches)) {
        setMatches(json.matches);
        setSelectedMatchSlug((prev) =>
          json.matches.some((m: PriorityMatchItem) => m.center_slug === prev)
            ? prev
            : json.matches[0]?.center_slug || ''
        );
      } else setMatchesError(true);
    } catch {
      if (!controller.signal.aborted) setMatchesError(true);
    } finally {
      if (!controller.signal.aborted) setMatchesLoading(false);
    }
  }, [category, province, emergencyType]);

  const loadLots = useCallback(async () => {
    setLotsLoading(true);
    setTrackError(null);
    try {
      const params = new URLSearchParams();
      if (trackStatusFilter) params.set('status', trackStatusFilter);
      if (trackSearch.trim()) params.set('q', trackSearch.trim());
      const res = await fetch(`/api/v1/donations?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !Array.isArray(json.donations)) throw new Error('Respuesta de seguimiento no válida');
      // La búsqueda general también admite coincidencias en el nombre o la descripción.
      const folio = linkedLot?.folio;
      setLots(folio && trackSearch === folio ? json.donations.filter((lot: DonationLot) => lot.folio === folio) : json.donations);
    } catch {
      setTrackError('No se pudo cargar el listado de lotes en este momento.');
    } finally {
      setLotsLoading(false);
    }
  }, [linkedLot?.folio, trackStatusFilter, trackSearch]);

  useEffect(() => {
    if (subTab === 'donate') void loadMatches();
  }, [loadMatches, subTab]);

  useEffect(() => {
    loadLots();
  }, [loadLots]);

  // Una pestaña abierta no debe seguir ofreciendo un saldo vencido.
  useEffect(() => {
    const expires = Math.min(...matches.map((m) => (m.balance ? Date.parse(m.balance.expires_at) : Infinity)));
    if (!Number.isFinite(expires)) return;
    const wait = expires - Date.now();
    const timer = window.setTimeout(() => {
      if (wait > 0) void loadMatches();
      else {
        setMatches([]);
        setMatchesError(true);
      }
    }, Math.max(0, wait));
    return () => window.clearTimeout(timer);
  }, [matches, loadMatches]);

  const selectedMatch = matches.find((m) => m.center_slug === selectedMatchSlug) || matches[0] || null;

  const openQrLabel = async (folio: string) => {
    setQrModalOpen(true);
    setQrLoading(true);
    setQrData(null);
    try {
      const res = await fetch(`/api/v1/donations/${encodeURIComponent(folio)}/qr`);
      const json = await res.json();
      if (res.ok && json.qr_svg) {
        setQrData(json as QrLabelPayload);
      }
    } finally {
      setQrLoading(false);
    }
  };

  const handleRegisterDonation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreatedLot(null);
    if (!selectedMatch) {
      setFormError('Elige el centro que recibe la donación.');
      return;
    }

    setSubmitLoading(true);
    try {
      const { donation, status, error } = await register({
        actor_type: actorType,
        donor_name: donorPublic ? donorName : '',
        donor_public: donorPublic,
        donor_contact: donorContact,
        intent,
        category,
        item_description: itemDescription,
        quantity,
        origin_province: originProvince,
        target_center_slug: selectedMatch.center_slug,
        balance_confirmed_at: selectedMatch.balance?.confirmed_at,
        lopdp_consent_accepted: consent,
      });
      if (!donation) {
        setFormError(error || 'No se pudo registrar la donación.');
        if (status === 409 || status === 503) void loadMatches();
        return;
      }
      setCreatedLot(donation);
      setItemDescription('');
      setQuantity('');
      setConsent(false);
      await loadLots();
    } catch {
      setFormError('Error de conexión al registrar la donación.');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleAdvanceStatus = async (folio: string, nextStatus: DonationTrackingStatus) => {
    setUpdatingFolio(folio);
    setTrackError(null);
    try {
      const res = await fetch(`/api/v1/donations/${encodeURIComponent(folio)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTrackError(json.error || 'No se pudo actualizar el estado del lote.');
        return;
      }
      await loadLots();
    } catch {
      setTrackError('Error de red al actualizar el estado.');
    } finally {
      setUpdatingFolio(null);
    }
  };

  const handleDownloadQrSvg = () => {
    if (!qrData) return;
    const blob = new Blob([qrData.qr_svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `etiqueta-qr-${qrData.folio}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const donorLabel = actorType === 'empresa' ? 'Nombre de la empresa' : actorType === 'organizacion' ? 'Nombre de la organización' : 'Nombre de la persona';

  return (
    <Page>
      <Tabs
        label="Donaciones"
        value={subTab}
        onChange={setSubTab}
        tabs={[{ id: 'donate', label: 'Registrar' }, { id: 'track', label: 'Seguimiento', count: lots.length }, { id: 'confirm', label: 'Confirmar recepción' }]}
      />

      {subTab === 'donate' && createdLot && (
        <Section>
          <Notice tone="success" title={`Donación registrada: ${createdLot.folio}`} live="status">
            <p>Va a {createdLot.target_center_name}, {createdLot.target_province}. No hace falta imprimir nada: basta con llevarla.</p>
            <Actions>
              <a className="pub-btn pub-btn--primary" href="#ya-ayude">Subir foto de la entrega</a>
              <Button variant="quiet" onClick={() => setCreatedLot(null)}>Registrar otra</Button>
            </Actions>
          </Notice>
        </Section>
      )}

      {subTab === 'donate' && !createdLot && (
        <form onSubmit={handleRegisterDonation} className="adm-page">
          <Section title="1. Qué se dona">
            <Fields two>
              <SelectField label="Tipo de ayuda" hint={DONOR_INTENTS.find((i) => i.id === intent)?.description} value={intent} onChange={(e) => handleSelectIntent(e.target.value as DonorIntentType)}>
                {DONOR_INTENTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </SelectField>
              <SelectField label="Categoría" hint={NEED_CATEGORIES.find((c) => c.id === category)?.examples} value={category} onChange={(e) => setCategory(e.target.value as NeedCategory)}>
                {NEED_CATEGORIES.map((cat) => <option key={cat.id} value={cat.id}>{cat.label}</option>)}
              </SelectField>
              <TextField label="Detalle" required value={itemDescription} onChange={(e) => setItemDescription(e.target.value)} placeholder="Bidones de agua de 20 litros, sellados" />
              <TextField label="Cantidad" required value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="30 bidones" />
            </Fields>
          </Section>

          <Section title="2. A qué centro va" hint="Primero salen los que tienen un pedido vigente. Un centro puede recibir sin haber pedido: confirma cantidades antes de salir.">
            <Toolbar>
              <SelectField label="Provincia de destino" value={province} onChange={(e) => setProvince(e.target.value)}>
                <option value="">Todo el país</option>
                {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
              </SelectField>
              <SelectField label="Emergencia" value={emergencyType} onChange={(e) => setEmergencyType(e.target.value as EmergencyTypeId | '')}>
                <option value="">Todas</option>
                {EMERGENCY_CATEGORIES.map((em) => <option key={em.id} value={em.id}>{em.shortLabel}</option>)}
              </SelectField>
            </Toolbar>
            {matchesLoading && matches.length === 0 && <Skeleton rows={3} />}
            {matchesError && <LoadError what="los centros" onRetry={() => void loadMatches()} />}
            {!matchesLoading && !matchesError && matches.length === 0 && (
              <Empty title="Ningún centro recibe esto en esa provincia" action={province && <div><Button variant="quiet" onClick={() => setProvince('')}>Buscar en todo el país</Button></div>} />
            )}
            {matches.length > 0 && (
              <ul className="adm-list" role="radiogroup" aria-label="Centro que recibe la donación">
                {matches.map((item) => (
                  <li key={item.center_slug} className="adm-row">
                    <label className="adm-pick">
                      <input type="radio" name="destino" checked={selectedMatch?.center_slug === item.center_slug} onChange={() => setSelectedMatchSlug(item.center_slug)} />
                      <span className="adm-row__text">
                        <span className="adm-row__title">{item.center_name}</span>
                        <span className="adm-row__meta">{item.address_line}. {item.canton}, {item.province}</span>
                        {item.balance ? (
                          <>
                            <span>Faltan {balanceQuantity(item.balance.unassigned, item.balance.unit)} que nadie ha ofrecido</span>
                            <span className="adm-row__meta">
                              Recibió {item.balance.received} de {balanceQuantity(item.balance.requested, item.balance.unit)}; {item.balance.committed} vienen en camino o están ofrecidas.
                              {' '}Dato de {item.balance.reported_by === 'bodega' ? 'la bodega' : 'coordinación'}, {when(item.balance.confirmed_at)}
                            </span>
                          </>
                        ) : item.matched_need && <span>Necesita {item.matched_need.item_name} ({item.matched_need.quantity_needed})</span>}
                      </span>
                      <Status tone={BAND[item.priority_band][1]}>{BAND[item.priority_band][0]}</Status>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {selectedMatch && (
              <More summary="Por qué se sugiere el centro elegido">
                <p>{selectedMatch.reasons.join('. ')}.</p>
                <Facts items={[['Tipo de entidad', ENTITY_SECTOR_LABELS[selectedMatch.sector]], ['Puntaje', `${selectedMatch.priority_score} de 100`]]} />
                {onFocusCenter && <div><Button variant="quiet" compact onClick={() => onFocusCenter(selectedMatch.center_slug)}>Ver la ficha del centro</Button></div>}
              </More>
            )}
          </Section>

          <Section title="3. Quién dona">
            <Choices label="Quién dona" value={actorType} onChange={setActorType} options={[{ id: 'empresa', label: 'Empresa' }, { id: 'persona', label: 'Persona' }, { id: 'organizacion', label: 'Organización' }]} />
            <Choices label="Cómo aparece" value={donorPublic ? 'nombre' : 'anonimo'} onChange={(v) => setDonorPublic(v === 'nombre')} options={[{ id: 'anonimo', label: 'Anónimo' }, { id: 'nombre', label: 'Con nombre' }]} />
            <Fields two>
              {donorPublic && <TextField label={donorLabel} hint="Se verá en público cuando el centro la reciba." required value={donorName} onChange={(e) => setDonorName(e.target.value)} />}
              <TextField label="Correo o teléfono" hint="Privado: se guarda cifrado y no se publica." required value={donorContact} onChange={(e) => setDonorContact(e.target.value)} />
              <SelectField label="Provincia de donde sale" required value={originProvince} onChange={(e) => setOriginProvince(e.target.value)}>
                <option value="">Elige una</option>
                {ECUADOR_PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
              </SelectField>
            </Fields>
            {formError && <Notice tone="danger" title={formError} live="alert" />}
            <ConsentCheck use="coordinar y seguir esta donación" checked={consent} onChange={setConsent} />
            <Actions><Button type="submit" busy={submitLoading}>{submitLoading ? 'Registrando…' : 'Registrar donación'}</Button></Actions>
          </Section>
        </form>
      )}

      {subTab === 'track' && (
        <Section>
          <Toolbar>
            <TextField label="Buscar" type="search" value={trackSearch} onChange={(e) => setTrackSearch(e.target.value)} placeholder="Folio, donante, centro o provincia" />
            <SelectField label="Estado" value={trackStatusFilter} onChange={(e) => setTrackStatusFilter(e.target.value)}>
              <option value="">Todos</option>
              {(Object.keys(DONATION_STATUS_LABELS) as DonationTrackingStatus[]).map((k) => <option key={k} value={k}>{DONATION_STATUS_LABELS[k]}</option>)}
            </SelectField>
          </Toolbar>
          {trackError && <Notice tone="danger" title={trackError} live="alert" />}
          {lotsLoading && lots.length === 0 && <Skeleton rows={4} />}
          {!lotsLoading && !trackError && lots.length === 0 && (
            <Empty title={trackSearch || trackStatusFilter ? 'Ninguna donación coincide' : 'Todavía no hay donaciones'} action={<div><Button variant="quiet" onClick={() => setSubTab('donate')}>Registrar una donación</Button></div>} />
          )}
          {lots.length > 0 && (
            <List label="Donaciones">
              {lots.map((lot) => {
                const next = canUpdate ? NEXT_STATUS_MAP[lot.status] : null;
                return (
                  <Row
                    key={lot.folio}
                    title={`${lot.quantity}, ${lot.item_description}`}
                    meta={`De ${lot.donor_name} para ${lot.target_center_name}, ${lot.target_province}`}
                    aside={<Status tone={LOT_TONE[lot.status]}>{DONATION_STATUS_LABELS[lot.status]}</Status>}
                    actions={(
                      <>
                        {next && <Button variant="quiet" compact busy={updatingFolio === lot.folio} onClick={() => void handleAdvanceStatus(lot.folio, next.next)}>{updatingFolio === lot.folio ? 'Guardando…' : next.label}</Button>}
                        <button type="button" className="pub-link" onClick={() => void openQrLabel(lot.folio)}>Etiqueta QR</button>
                      </>
                    )}
                  >
                    <Facts items={[
                      ['Folio', lot.folio],
                      ['Categoría', NEED_CATEGORY_LABEL[lot.category] || lot.category],
                      ['Sale de', lot.origin_province],
                      ['Prioridad', `${lot.priority_score} de 100. ${lot.priority_reason}`],
                      ['Recibió', lot.qr_confirmation && [lot.qr_confirmation.receiver_name, when(lot.qr_confirmation.confirmed_at)].filter(Boolean).join(', ')],
                      ['Nota de recepción', lot.qr_confirmation?.receiver_note],
                    ]} />
                    {lot.history?.length > 0 && <ol className="grid gap-1">{lot.history.map((h) => <li key={h.timestamp + h.status}>{DONATION_STATUS_LABELS[h.status]}: {when(h.timestamp)}</li>)}</ol>}
                  </Row>
                );
              })}
            </List>
          )}
        </Section>
      )}

      {/* Quien escanea la caja sin ser del equipo quiere saber a dónde va, no llenar la recepción. */}
      {subTab === 'confirm' && linkedLot?.folio && !canUpdate && (
        <Section>
          <DonationStatus folio={linkedLot.folio} />
          <p>¿Trabajas en el centro que la recibe? Entra con tu cuenta y registra la recepción aquí abajo.</p>
        </Section>
      )}
      {subTab === 'confirm' && <QrDeliveryScanner key={linkedLot?.folio} defaultFolio={linkedLot?.folio ?? ''} onConfirmed={() => void loadLots()} />}

      <Dialog
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        title="Etiqueta de la donación"
        width="32rem"
        footer={qrData && <Button icon={Printer} onClick={() => window.print()}>Imprimir</Button>}
      >
        {qrLoading && <p role="status">Preparando la etiqueta…</p>}
        {!qrLoading && !qrData && <Notice tone="danger" title="No se pudo crear la etiqueta" live="alert"><p>Cierra e inténtalo otra vez.</p></Notice>}
        {qrData && (
          <>
            <div data-print className="grid justify-items-center gap-2 rounded-lg border border-[#5f6b7d] p-5 text-center" style={{ background: '#fff', color: '#0e1726' }}>
              <img src={svgToDataUrl(qrData.qr_svg)} alt={`Código QR de ${qrData.folio}`} className="w-52 h-52" />
              <p className="text-xl font-bold">{qrData.folio}</p>
              <p className="font-bold">{qrData.donation.target_center_name}, {qrData.donation.target_province}</p>
              <p>{NEED_CATEGORY_LABEL[qrData.donation.category]}. {qrData.donation.quantity}</p>
              {qrData.barcode_svg && <img src={svgToDataUrl(qrData.barcode_svg)} alt="" className="h-11 w-auto max-w-full object-contain" />}
              <p className="break-all">{qrData.short_url}</p>
              {qrData.external_redir_url && <p className="break-all">{qrData.external_redir_url}</p>}
            </div>
            <Actions>
              <CopyButton value={qrData.short_url}>Copiar enlace</CopyButton>
              <button type="button" className="pub-link" onClick={handleDownloadQrSvg}>Descargar QR</button>
            </Actions>
          </>
        )}
      </Dialog>
    </Page>
  );
}
