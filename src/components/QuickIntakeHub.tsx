import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Image as ImageIcon, WifiOff } from 'lucide-react';
import { SignIn } from './SignIn';
import QuickReportsInbox from './QuickReportsInbox';
import RightsInbox from './RightsInbox';
import WallReview from './WallReview';
import { curatorAuthHeaders, readCuratorSession } from '../lib/curatorSession';
import { isInEcuador, readPastedPoint, type PickedPoint } from '../lib/pickPoint';
import {
  Actions, Button, Check, DataTable, Empty, Facts, Fields, List, More, Notice, OutLink, Page, Row, Section, SelectField,
  Skeleton, Status, Tabs, TextAreaField, TextField, Toolbar, type Tone,
} from './ui/admin';
import LegalLine from '../public/LegalLine';

const PointPickerMap = lazy(() => import('./PointPickerMap'));

export type IntakeTab = 'privados' | 'muro' | 'revisar' | 'publicados' | 'nuevo' | 'derechos';
type IntakeFlow = 'centros' | 'necesidades' | 'vias_alertas';
type VerificationTier = 'oficial' | 'centro' | 'medio' | 'ciudadano' | 'por_confirmar';
type OntologyExtraField = 'none' | 'new_address' | 'alternate_route' | 'note';

interface OntologyStateDef {
  id: string;
  label: string;
  tone: 'normal' | 'warning' | 'critical' | 'terminal';
  is_terminal?: boolean;
}

interface OntologyActionDef {
  id: string;
  label: string;
  to_state: string;
  allowed_from?: string[];
  required_field?: OntologyExtraField;
  required_field_placeholder?: string;
  requires_double_confirm?: boolean;
  impact_check?: boolean;
  priority_order?: number;
}

interface OntologyEntityTypeDef {
  id: string;
  label: string;
  flow: IntakeFlow;
  default_ttl_hours: number;
  default_severity: string;
  initial_state: string;
  is_builtin: boolean;
  description: string;
  states: OntologyStateDef[];
  actions: OntologyActionDef[];
}

interface ImpactPreviewItem {
  code: string;
  title: string;
  category: string;
  province: string;
  city: string;
  current_state: string;
  relation: string;
  depth: number;
}

interface ImpactPreviewResult {
  item_code: string;
  target_state: string;
  severity: string;
  requires_double_confirm: boolean;
  confirm_reason: string | null;
  affected_items: ImpactPreviewItem[];
  recommended_field: OntologyExtraField;
  recommended_placeholder: string | null;
}

interface PendingActionModal {
  item: IntakeItem;
  action: OntologyActionDef;
  preview: ImpactPreviewResult | null;
  loadingPreview: boolean;
  fieldValue: string;
  doubleConfirmed: boolean;
  submitting: boolean;
  errorMsg: string | null;
}

interface IntakeItem {
  id: string;
  code: string;
  flow: IntakeFlow;
  category: string;
  title: string;
  summary: string;
  province: string;
  city: string;
  address_or_ref: string | null;
  latitude: number | null;
  longitude: number | null;
  public_contact: string | null;
  operating_hours: string | null;
  alternate_route: string | null;
  flyer_image_data_url: string | null;
  ocr_text: string | null;
  text_incomplete: boolean;
  noise_flag: string | null;
  sources: Array<{ url: string; label: string; added_at: string }>;
  last_confirmed_at: string;
  ttl_hours: number;
  hours_since_confirmed: number;
  is_stale: boolean;
  freshness_label: string;
  operational_status: string;
  curation_state: 'en_cola' | 'aprobado' | 'por_confirmar' | 'descartado';
  verification_tier: VerificationTier;
  relocation_history: Array<{ from_address: string; to_address: string; changed_at: string; note?: string }>;
  possible_duplicate_of: string | null;
  merged_from_ids: string[];
  curator_note: string | null;
}

interface OfflineQueuedReport {
  idempotency_key: string;
  raw_input: string;
  source_url: string;
  category?: string;
  address_or_ref: string;
  public_contact: string;
  note_tweet: string;
  ocr_text: string;
  flyer_image_data_url: string | null;
  latitude?: number;
  longitude?: number;
  created_at: string;
}

const OFFLINE_QUEUE_KEY = 'ayudaec_offline_intake_queue_v1';
const ECUADOR = { lat: -1.45, lng: -78.6, zoom: 6 };

const TIER_LABELS: Record<VerificationTier, string> = {
  oficial: 'Oficial',
  centro: 'Confirmado por centro',
  medio: 'Reportado por medio',
  ciudadano: 'Reportado por ciudadano',
  por_confirmar: 'Por confirmar',
};

const FALLBACK_STATE_LABELS: Record<string, string> = {
  activo: 'Activo',
  casi_lleno: 'Casi lleno',
  saturado: 'Saturado',
  cerrado_temporal: 'Cerrado temporal',
  reubicado: 'Reubicado',
  habilitada: 'Habilitada',
  paso_parcial: 'Paso parcial',
  cerrada_total: 'Cerrada total',
  en_evaluacion: 'En evaluación',
  vigente: 'Vigente',
  escalada: 'Crítica / Escalada',
  en_monitoreo: 'En monitoreo',
  levantada: 'Levantada',
  abierta: 'Abierta',
  en_atencion: 'En atención',
  parcial: 'Cubierta parcial',
  cubierta: 'Cubierta',
  sin_efecto: 'Sin efecto',
  en_pausa: 'En pausa',
  finalizado: 'Operación finalizada',
};

const RELATION_LABELS: Record<string, string> = {
  conecta_a: 'conecta a',
  abastece_a: 'abastece a',
  afecta_a: 'afecta a',
  depende_de: 'depende de',
  ubicado_en: 'ubicado en',
};

const SEVERITY_LABELS: Record<string, string> = {
  P1_vida_rescate: 'Vida en riesgo',
  P2_puentes_vias: 'Puentes y vías',
  P3_agua_salud: 'Agua y salud',
  P4_refugio: 'Refugio',
  P5_insumos: 'Insumos',
};

const FLOW_LABELS: Record<IntakeFlow, string> = {
  centros: 'Centros y albergues',
  necesidades: 'Necesidades urgentes',
  vias_alertas: 'Vías y alertas',
};

const STATE_TONES: Record<IntakeItem['curation_state'], [string, Tone]> = {
  en_cola: ['Sin revisar', 'warn'],
  por_confirmar: ['Por confirmar', 'warn'],
  aprobado: ['Publicado', 'success'],
  descartado: ['Descartado', 'neutral'],
};

function readOfflineQueue(): OfflineQueuedReport[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: OfflineQueuedReport[]) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    /* quota ignored */
  }
}

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1080;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Error leyendo el archivo.'));
    reader.readAsDataURL(file);
  });
}

function formatUtc5(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('es-EC', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Guayaquil',
  }).format(d);
}

export function QuickIntakeHub({
  actorRole,
  onGoPhase2,
  onOpenOntology,
  initialTab = 'privados',
}: {
  actorRole: string;
  onGoPhase2?: () => void;
  onOpenOntology?: () => void;
  initialTab?: IntakeTab;
}) {
  const [sessionRole, setSessionRole] = useState('public');
  const canCurate = ['super_admin', 'coordinator', 'official_media', 'field_reporter'].includes(actorRole)
    || ['super_admin', 'coordinator', 'official_media', 'field_reporter'].includes(sessionRole);

  const [rawInput, setRawInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [addressRef, setAddressRef] = useState('');
  const [point, setPoint] = useState<PickedPoint | null>(null);
  const [view, setView] = useState(ECUADOR);
  const [pasted, setPasted] = useState('');
  const [pointError, setPointError] = useState('');
  const [closer, setCloser] = useState(false);
  const [publicContact, setPublicContact] = useState('');
  const [noteTweet, setNoteTweet] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [flyerPreview, setFlyerPreview] = useState<string | null>(null);
  const [showExtras, setShowExtras] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedReport[]>(() => readOfflineQueue());
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  const [entityTypes, setEntityTypes] = useState<OntologyEntityTypeDef[]>([]);
  const [items, setItems] = useState<IntakeItem[]>([]);
  const [counts, setCounts] = useState({
    en_cola: 0,
    aprobado: 0,
    por_confirmar: 0,
    descartado: 0,
    stale: 0,
    centros: 0,
    necesidades: 0,
    vias_alertas: 0,
  });
  const [flowFilter, setFlowFilter] = useState<'all' | IntakeFlow>('all');
  const [stateFilter, setStateFilter] = useState<string>(initialTab === 'publicados' ? 'aprobado' : 'all');
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<PendingActionModal | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [queueQuery, setQueueQuery] = useState('');
  const [tab, setTab] = useState<IntakeTab>(initialTab);

  const onSession = useCallback((session: { role: string }) => setSessionRole(session.role), []);
  useEffect(() => { void readCuratorSession().then(onSession); }, [onSession]);

  const typesById = useMemo(() => {
    const map = new Map<string, OntologyEntityTypeDef>();
    for (const t of entityTypes) map.set(t.id, t);
    return map;
  }, [entityTypes]);

  const getTypeDef = useCallback(
    (category: string): OntologyEntityTypeDef | null => {
      return typesById.get(category) || null;
    },
    [typesById]
  );

  const getStateLabelFor = useCallback(
    (category: string, stateId: string): string => {
      const def = getTypeDef(category);
      const found = def?.states.find((s) => s.id === stateId);
      if (found) return found.label;
      return FALLBACK_STATE_LABELS[stateId] || stateId.replace(/_/g, ' ');
    },
    [getTypeDef]
  );

  const loadSchema = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/ontology/schema');
      if (res.ok) {
        const d = await res.json();
        if (Array.isArray(d.types)) setEntityTypes(d.types);
      }
    } catch {
      /* offline fallback keeps existing schema */
    }
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (flowFilter !== 'all') params.set('flow', flowFilter);
      if (stateFilter !== 'all') params.set('curation_state', stateFilter);
      const res = await fetch(`/api/v1/intake?${params.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setItems(d.items || []);
        if (d.counts) setCounts(d.counts);
      }
    } catch {
      setError('Sin conexión para actualizar la cola. Tus reportes nuevos se guardarán en el celular.');
    } finally {
      setLoading(false);
    }
    // Al entrar o salir cambia lo que el servidor deja ver.
  }, [flowFilter, stateFilter, sessionRole]);

  useEffect(() => {
    loadSchema();
  }, [loadSchema]);

  // También al cambiar de pestaña: un reporte recién pasado a revisión tiene que salir en «Por revisar».
  useEffect(() => {
    loadItems();
  }, [loadItems, tab]);

  const flushOfflineQueue = useCallback(async () => {
    const queue = readOfflineQueue();
    if (queue.length === 0) return;
    const remaining: OfflineQueuedReport[] = [];
    let sent = 0;
    for (const q of queue) {
      try {
        const res = await fetch('/api/v1/intake', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': q.idempotency_key,
          },
          body: JSON.stringify(q),
        });
        if (res.ok) sent += 1;
        else remaining.push(q);
      } catch {
        remaining.push(q);
      }
    }
    saveOfflineQueue(remaining);
    setOfflineQueue(remaining);
    if (sent > 0) {
      setFeedback(`Enviamos ${sent} reporte(s) que estaban guardados aquí.`);
      await loadItems();
    }
  }, [loadItems]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      flushOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageToDataUrl(file);
      setFlyerPreview(compressed);
      setShowExtras(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo comprimir el flyer.');
    }
  }

  const choosePoint = (next: PickedPoint) => {
    const inside = isInEcuador(next);
    setPoint(inside ? next : null);
    setPointError(inside ? '' : 'Ese punto está fuera de Ecuador. Marca el lugar dentro del país.');
    setCloser(false);
  };
  const pastePoint = (text: string) => {
    setPasted(text);
    const found = readPastedPoint(text);
    if (!found) return;
    choosePoint(found);
    setView({ ...found, zoom: 17 });
  };
  const clearPoint = () => {
    setPoint(null);
    setPasted('');
    setPointError('');
    setCloser(false);
    setView(ECUADOR);
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    if (!rawInput.trim() && !flyerPreview && !ocrText.trim()) {
      setError('Pega un enlace, un mensaje corto o adjunta una foto del flyer.');
      return;
    }

    if (point && !isInEcuador(point)) {
      setError('El punto está fuera de Ecuador. Márcalo otra vez dentro del país.');
      return;
    }

    const idemKey = `intake_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const urlMatch = rawInput.match(/https?:\/\/[^\s<>'"]+/i);
    const payload: OfflineQueuedReport = {
      idempotency_key: idemKey,
      raw_input: rawInput.trim(),
      source_url: urlMatch ? urlMatch[0] : '',
      category: selectedCategory || undefined,
      address_or_ref: addressRef.trim(),
      public_contact: publicContact.trim(),
      note_tweet: noteTweet.trim(),
      ocr_text: ocrText.trim(),
      flyer_image_data_url: flyerPreview,
      ...(point ? { latitude: point.lat, longitude: point.lng } : {}),
      created_at: new Date().toISOString(),
    };

    if (!navigator.onLine) {
      const next = [payload, ...readOfflineQueue()];
      saveOfflineQueue(next);
      setOfflineQueue(next);
      setRawInput('');
      setSelectedCategory('');
      setAddressRef('');
      clearPoint();
      setPublicContact('');
      setNoteTweet('');
      setOcrText('');
      setFlyerPreview(null);
      setFeedback('Sin señal: guardado en tu celular. Se enviará automáticamente al volver la conexión.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/intake', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idemKey,
        },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || 'No se pudo enviar el reporte.');
        return;
      }
      setRawInput('');
      setSelectedCategory('');
      setAddressRef('');
      clearPoint();
      setPublicContact('');
      setNoteTweet('');
      setOcrText('');
      setFlyerPreview(null);
      if (fileRef.current) fileRef.current.value = '';
      setFeedback(
        d.item?.noise_flag
          ? `No entró a la cola: parece no tener relación con la emergencia (${d.item.noise_flag}).`
          : d.item?.possible_duplicate_of
            ? `Recibido (${d.item.code}). Se parece a ${d.item.possible_duplicate_of}.`
            : `Recibido (${d.item.code}) y ya está por revisar.`
      );
      await loadItems();
    } catch {
      const next = [payload, ...readOfflineQueue()];
      saveOfflineQueue(next);
      setOfflineQueue(next);
      setRawInput('');
      clearPoint();
      setFlyerPreview(null);
      setFeedback('Conexión inestable: guardado en el dispositivo para sincronizar luego.');
    } finally {
      setSubmitting(false);
    }
  }

  async function runAction(
    id: string,
    body: Record<string, unknown>,
    okMsg: string,
    fallbackContext?: { item: IntakeItem; action: OntologyActionDef }
  ): Promise<boolean> {
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/v1/intake/${id}/action`, {
      method: 'POST',
      headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    });
    const d = await res.json();
    if (res.status === 409 && d.requires_double_confirm && fallbackContext) {
      setPendingAction({
        item: fallbackContext.item,
        action: fallbackContext.action,
        preview: d.impact_preview || null,
        loadingPreview: false,
        fieldValue: '',
        doubleConfirmed: false,
        submitting: false,
        errorMsg: d.error || null,
      });
      return false;
    }
    if (!res.ok) {
      setError(d.error || 'No se pudo aplicar la acción.');
      return false;
    }
    setFeedback(okMsg);
    setPendingAction(null);
    await loadItems();
    return true;
  }

  async function handleActionClick(item: IntakeItem, action: OntologyActionDef) {
    setError(null);
    setFeedback(null);
    const needsPanel =
      Boolean(action.impact_check) ||
      Boolean(action.requires_double_confirm) ||
      Boolean(action.required_field && action.required_field !== 'none');

    if (!needsPanel) {
      await runAction(
        item.id,
        { action: 'transition_state', target_state: action.to_state },
        `${item.code}: ${action.label}.`,
        { item, action }
      );
      return;
    }

    // Toggle off if already open on same card & action
    if (pendingAction?.item.id === item.id && pendingAction.action.id === action.id) {
      setPendingAction(null);
      return;
    }

    setPendingAction({
      item,
      action,
      preview: null,
      loadingPreview: true,
      fieldValue: '',
      doubleConfirmed: false,
      submitting: false,
      errorMsg: null,
    });

    try {
      const res = await fetch('/api/v1/ontology/impact-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: item.id, target_state: action.to_state }),
      });
      if (res.ok) {
        const d = await res.json();
        setPendingAction((prev) =>
          prev && prev.item.id === item.id && prev.action.id === action.id
            ? { ...prev, preview: d.impact_preview || null, loadingPreview: false }
            : prev
        );
      } else {
        setPendingAction((prev) =>
          prev && prev.item.id === item.id && prev.action.id === action.id
            ? { ...prev, loadingPreview: false }
            : prev
        );
      }
    } catch {
      setPendingAction((prev) =>
        prev && prev.item.id === item.id && prev.action.id === action.id
          ? { ...prev, loadingPreview: false }
          : prev
      );
    }
  }

  async function confirmPendingAction() {
    if (!pendingAction) return;
    const { item, action, preview, fieldValue, doubleConfirmed } = pendingAction;
    const reqField = action.required_field && action.required_field !== 'none'
      ? action.required_field
      : preview?.recommended_field && preview.recommended_field !== 'none'
        ? preview.recommended_field
        : 'none';
    const needsDouble = Boolean(action.requires_double_confirm) || Boolean(preview?.requires_double_confirm);

    if (reqField !== 'none' && !fieldValue.trim()) {
      setPendingAction((prev) =>
        prev ? { ...prev, errorMsg: 'Completa el campo obligatorio antes de confirmar.' } : prev
      );
      return;
    }
    if (needsDouble && !doubleConfirmed) {
      setPendingAction((prev) =>
        prev ? { ...prev, errorMsg: 'Marca la confirmación humana para aplicar este cambio crítico.' } : prev
      );
      return;
    }

    setPendingAction((prev) => (prev ? { ...prev, submitting: true, errorMsg: null } : prev));
    const payload: Record<string, unknown> = {
      action: 'transition_state',
      target_state: action.to_state,
      double_confirmed: needsDouble ? doubleConfirmed : undefined,
    };
    if (reqField === 'new_address') payload.new_address = fieldValue.trim();
    else if (reqField === 'alternate_route') payload.alternate_route = fieldValue.trim();
    else if (reqField === 'note') payload.note = fieldValue.trim();

    const ok = await runAction(
      item.id,
      payload,
      `${item.code} actualizado a «${getStateLabelFor(item.category, action.to_state)}».`,
      { item, action }
    );
    if (!ok) {
      setPendingAction((prev) => (prev ? { ...prev, submitting: false } : prev));
    }
  }

  const queueItems = useMemo(() => {
    const q = queueQuery.trim().toLowerCase();
    return items.filter((item) => {
      const pending = item.curation_state === 'en_cola' || item.curation_state === 'por_confirmar';
      if (stateFilter === 'all' && !pending) return false;
      if (stateFilter !== 'all' && item.curation_state !== stateFilter) return false;
      if (!q) return true;
      return `${item.title} ${item.code} ${item.province} ${item.city} ${item.summary}`.toLowerCase().includes(q);
    });
  }, [items, queueQuery, stateFilter]);
  const approvedDirectory = useMemo(
    () => items.filter((item) => item.curation_state === 'aprobado'),
    [items]
  );

  function openItem(id: string | null) {
    setSelectedItemId(id);
    setPendingAction(null);
  }

  function reviewNextItem() {
    if (queueItems.length === 0) return;
    const idx = queueItems.findIndex((item) => item.id === selectedItemId);
    const next = queueItems[(idx + 1) % queueItems.length];
    openItem(next.id);
    window.setTimeout(() => document.getElementById(`cola-${next.id}`)?.scrollIntoView({ block: 'start' }), 60);
  }

  const renderItem = (item: IntakeItem) => {
    const typeDef = getTypeDef(item.category);
    const actions = typeDef
      ? [...typeDef.actions].sort((a, b) => (a.priority_order ?? 99) - (b.priority_order ?? 99))
      : [{ id: 'confirm_active', label: 'Sigue activo', to_state: 'activo' } as OntologyActionDef];
    const panel = pendingAction?.item.id === item.id ? pendingAction : null;
    const field = panel
      ? panel.action.required_field && panel.action.required_field !== 'none'
        ? panel.action.required_field
        : panel.preview?.recommended_field ?? 'none'
      : 'none';
    const needsDouble = Boolean(panel?.action.requires_double_confirm || panel?.preview?.requires_double_confirm);
    const [stateLabel, tone] = STATE_TONES[item.curation_state];
    const affected = panel?.preview?.affected_items ?? [];
    const hasPoint = typeof item.latitude === 'number' && typeof item.longitude === 'number';
    const mapHref = hasPoint ? `https://www.google.com/maps/search/?api=1&query=${item.latitude},${item.longitude}` : '';

    return (
      <Row
        key={item.id}
        id={`cola-${item.id}`}
        title={item.title}
        meta={[typeDef?.label || item.category, [item.city, item.province].filter(Boolean).join(', '), item.freshness_label].filter(Boolean).join(' · ')}
        aside={<Status tone={tone}>{stateLabel}</Status>}
        open={selectedItemId === item.id}
        onToggle={() => openItem(selectedItemId === item.id ? null : item.id)}
      >
        <p className="pub-prose">{item.summary}</p>

        {item.text_incomplete && <Status tone="warn">El texto está cortado. Abre la publicación original antes de aprobar.</Status>}
        {item.sources.length === 0 && <Status tone="warn">Falta un enlace de fuente. Sin él no se puede aprobar.</Status>}

        {item.possible_duplicate_of && (
          <Notice tone="info" title={`Se parece a ${item.possible_duplicate_of}`}>
            {canCurate && (
              <div>
                <Button
                  variant="quiet"
                  compact
                  onClick={() => runAction(
                    item.id,
                    { action: 'merge_into', target_code: item.possible_duplicate_of },
                    `Unimos las fuentes en ${item.possible_duplicate_of}.`
                  )}
                >
                  Unir y conservar las fuentes
                </Button>
              </div>
            )}
          </Notice>
        )}

        {item.flyer_image_data_url && (
          <img src={item.flyer_image_data_url} alt={`Afiche de ${item.title}`} className="max-h-72 w-auto rounded-lg border border-[var(--pub-line)]" />
        )}

        <Facts
          items={[
            ['Lugar', [item.address_or_ref, item.city, item.province].filter(Boolean).join(', ')],
            ['Punto en el mapa', hasPoint && <OutLink href={mapHref}>Ver el punto en el mapa</OutLink>],
            ['Situación', getStateLabelFor(item.category, item.operational_status)],
            ['Contacto público', item.public_contact && <a href={`tel:${item.public_contact.replace(/[^\d+]/g, '')}`}>{item.public_contact}</a>],
            ['Ruta alterna', item.alternate_route],
            ['Confirmado', `${formatUtc5(item.last_confirmed_at)}. ${TIER_LABELS[item.verification_tier]}`],
            ['Prioridad', typeDef && SEVERITY_LABELS[typeDef.default_severity]],
            ['Nota del equipo', item.curator_note],
            ['Se movió', item.relocation_history.length > 0 && item.relocation_history
              .map((rh) => `${formatUtc5(rh.changed_at)}: de «${rh.from_address}» a «${rh.to_address}»`).join('. ')],
            ['Código', item.code],
          ]}
        />
        {item.sources.length > 0 && (
          <Actions>{item.sources.map((s, i) => <OutLink key={`${s.url}-${i}`} href={s.url}>{s.label}</OutLink>)}</Actions>
        )}

        <Actions>
          {canCurate && item.curation_state !== 'aprobado' && (
            <Button
              onClick={() => runAction(
                item.id,
                { action: 'approve', verification_tier: item.sources.length > 0 ? 'ciudadano' : undefined },
                `Publicamos ${item.code}.`
              )}
            >
              Aprobar y publicar
            </Button>
          )}
          {canCurate && hasPoint && (
            <Button
              variant="quiet"
              onClick={() => runAction(
                item.id,
                { action: 'edit_fields', latitude: null, longitude: null },
                `Quitamos el punto de ${item.code}.`
              )}
            >
              Quitar punto
            </Button>
          )}
          {canCurate && (
            <Button variant="quiet" onClick={() => runAction(item.id, { action: 'discard' }, `Descartamos ${item.code}.`)}>Descartar</Button>
          )}
        </Actions>

        <div className="pub-field">
          <p className="pub-label">Cambiar la situación</p>
          <div className="adm-choices">
            {actions.map((act) => (
              <button
                key={act.id}
                type="button"
                className="adm-choice"
                aria-pressed={item.operational_status === act.to_state}
                aria-expanded={panel?.action.id === act.id || undefined}
                onClick={() => handleActionClick(item, act)}
              >
                {act.label}
              </button>
            ))}
          </div>
        </div>

        {panel && (
          <Notice tone={needsDouble || affected.length ? 'warn' : 'info'} title={`${panel.action.label}: pasará a «${getStateLabelFor(item.category, panel.action.to_state)}»`}>
            {panel.loadingPreview ? (
              <p role="status">Revisando a qué otros registros afecta…</p>
            ) : affected.length > 0 ? (
              <div>
                <p>Afecta a {affected.length} {affected.length === 1 ? 'registro' : 'registros'}:</p>
                <ul>
                  {affected.slice(0, 6).map((af) => (
                    <li key={af.code}><p>{af.title} ({RELATION_LABELS[af.relation] || af.relation}, {af.code})</p></li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>No afecta a otros registros.</p>
            )}
            {field !== 'none' && (
              <TextField
                label={field === 'new_address' ? 'Nueva dirección' : field === 'alternate_route' ? 'Ruta alterna o restricción' : 'Nota o evidencia del cambio'}
                hint={panel.action.required_field_placeholder || panel.preview?.recommended_placeholder || undefined}
                value={panel.fieldValue}
                onChange={(e) => setPendingAction((prev) => prev && { ...prev, fieldValue: e.target.value, errorMsg: null })}
              />
            )}
            {needsDouble && (
              <Check
                checked={panel.doubleConfirmed}
                onChange={(e) => setPendingAction((prev) => prev && { ...prev, doubleConfirmed: e.target.checked, errorMsg: null })}
                label={<span className="text-[var(--pub-ink)]">Una persona ya verificó este cambio. {panel.preview?.confirm_reason || 'Es un cambio crítico.'}</span>}
              />
            )}
            {panel.errorMsg && <p role="alert" className="font-bold text-[var(--pub-danger)]">{panel.errorMsg}</p>}
            <Actions>
              <Button busy={panel.submitting} onClick={() => !panel.submitting && confirmPendingAction()}>
                {panel.submitting ? 'Guardando…' : 'Confirmar cambio'}
              </Button>
              <Button variant="quiet" onClick={() => setPendingAction(null)}>Cancelar</Button>
            </Actions>
          </Notice>
        )}
      </Row>
    );
  };

  const flowField = (
    <SelectField label="Tipo" value={flowFilter} onChange={(e) => setFlowFilter(e.target.value as 'all' | IntakeFlow)}>
      <option value="all">Todos</option>
      {(Object.keys(FLOW_LABELS) as IntakeFlow[]).map((f) => <option key={f} value={f}>{FLOW_LABELS[f]} ({counts[f]})</option>)}
    </SelectField>
  );

  return (
    <Page>
      <Tabs
        label="Reportes"
        value={tab}
        onChange={(next) => {
          setTab(next);
          openItem(null);
          setStateFilter(next === 'publicados' ? 'aprobado' : 'all');
        }}
        tabs={[
          { id: 'privados', label: 'Pedidos de ayuda' },
          { id: 'muro', label: 'Muro' },
          { id: 'revisar', label: 'Por revisar', count: counts.en_cola + counts.por_confirmar },
          { id: 'publicados', label: 'Publicados', count: counts.aprobado },
          { id: 'nuevo', label: 'Agregar' },
          ...(sessionRole === 'super_admin' ? [{ id: 'derechos' as const, label: 'Datos personales' }] : []),
        ]}
      />

      {offlineQueue.length > 0 && (
        <Notice tone="warn" icon={WifiOff} title={`Tienes ${offlineQueue.length} ${offlineQueue.length === 1 ? 'reporte guardado' : 'reportes guardados'} en este dispositivo`}>
          <p>Se envían solos al volver la señal.</p>
          <div><Button variant="quiet" compact onClick={flushOfflineQueue}>Enviar ahora</Button></div>
        </Notice>
      )}
      {error && <Notice tone="danger" title={error} live="alert" />}
      {feedback && <Notice tone="success" title={feedback} live="status" />}

      {tab === 'privados' && (
        <>
          {!['coordinator', 'super_admin'].includes(sessionRole) && <SignIn onSessionChange={onSession} />}
          <QuickReportsInbox role={sessionRole} />
        </>
      )}

      {tab === 'derechos' && sessionRole === 'super_admin' && <RightsInbox />}

      {tab === 'muro' && (
        <>
          {sessionRole === 'public' && <SignIn onSessionChange={onSession} />}
          <WallReview role={sessionRole} />
        </>
      )}

      {tab === 'revisar' && (
        <Section
          hint="Abre cada una, comprueba la fuente y decide si se publica."
          actions={queueItems.length > 0 && <Button onClick={reviewNextItem}>Revisar la siguiente</Button>}
        >
          <Toolbar>
            <TextField type="search" label="Buscar" value={queueQuery} onChange={(e) => setQueueQuery(e.target.value)} />
            {flowField}
            <SelectField label="Estado" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
              <option value="all">Todo lo pendiente</option>
              <option value="en_cola">Sin revisar ({counts.en_cola})</option>
              <option value="por_confirmar">Por confirmar ({counts.por_confirmar})</option>
              <option value="descartado">Descartado ({counts.descartado})</option>
            </SelectField>
          </Toolbar>
          {sessionRole === 'public' ? (
            <SignIn onSessionChange={onSession} />
          ) : loading ? <Skeleton /> : queueItems.length === 0 ? (
            <Empty title="No hay nada por revisar con estos filtros" />
          ) : (
            <List label="Información por revisar">{queueItems.map(renderItem)}</List>
          )}
        </Section>
      )}

      {tab === 'publicados' && (
        <Section
          hint={counts.stale > 0 ? `${counts.stale} llevan demasiado tiempo sin confirmarse. Confírmalos o ciérralos.` : 'Todo está confirmado dentro de su plazo.'}
        >
          <Toolbar>
            <TextField type="search" label="Buscar" value={queueQuery} onChange={(e) => setQueueQuery(e.target.value)} />
            {flowField}
          </Toolbar>
          {loading ? <Skeleton /> : approvedDirectory.length === 0 ? (
            <Empty title="No hay registros publicados con estos filtros" />
          ) : (
            <List label="Publicados">{queueItems.map(renderItem)}</List>
          )}
          <More summary="Ver como tabla">
            <DataTable
              label="Registros publicados"
              rows={approvedDirectory}
              rowKey={(row) => row.id}
              columns={[
                { head: 'Título', cell: (row) => row.title },
                { head: 'Lugar', cell: (row) => [row.city, row.province].filter(Boolean).join(', ') },
                { head: 'Situación', cell: (row) => getStateLabelFor(row.category, row.operational_status) },
                { head: 'Vigencia', cell: (row) => row.freshness_label },
                { head: 'Código', cell: (row) => row.code },
              ]}
            />
          </More>
        </Section>
      )}

      {tab === 'nuevo' && (
        <Section hint="Pega un enlace o un mensaje. Una persona lo revisa antes de publicarlo.">
          <form onSubmit={handleSubmit}>
            <Fields>
              {!isOnline && <Status tone="warn" icon={WifiOff}>Sin conexión: se guardará aquí y se enviará después.</Status>}
              <TextAreaField
                label="Enlace, mensaje o lugar"
                hint="Ejemplo: Acopio frente a Mi Comisariato, reciben agua y botas."
                value={rawInput}
                onChange={(e) => setRawInput(e.target.value)}
              />

              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileChange} hidden />
              {flyerPreview ? (
                <div className="flex flex-wrap items-center gap-4">
                  <img src={flyerPreview} alt="Vista previa del afiche" className="w-28 h-28 object-cover rounded-lg" />
                  <Button
                    variant="quiet"
                    compact
                    onClick={() => {
                      setFlyerPreview(null);
                      if (fileRef.current) fileRef.current.value = '';
                    }}
                  >
                    Quitar imagen
                  </Button>
                </div>
              ) : (
                <div><Button variant="quiet" icon={ImageIcon} onClick={() => fileRef.current?.click()}>Agregar foto del afiche</Button></div>
              )}

              <details className="adm-more" open={showExtras} onToggle={(e) => setShowExtras(e.currentTarget.open)}>
                <summary>Más datos (opcional)</summary>
                <div className="adm-more__body">
                  {entityTypes.length > 0 && (
                    <SelectField label="Tipo" value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)}>
                      <option value="">Detectar solo</option>
                      {entityTypes.map((t) => <option key={t.id} value={t.id}>{t.label} (vale {t.default_ttl_hours} horas)</option>)}
                    </SelectField>
                  )}
                  <TextField label="Dirección o referencia" value={addressRef} onChange={(e) => setAddressRef(e.target.value)} />
                  <div className="adm-wide">
                    <p className="pub-label">Dónde queda en el mapa (opcional)</p>
                    <p className="pub-hint">Toca el lugar en el mapa o pega el enlace largo de Google Maps. Si no marcas un punto, el registro queda solo en la lista.</p>
                    {pointError
                      ? <p role="alert" className="pub-error">{pointError}</p>
                      : point
                        ? <p role="status" className="pub-hint">Listo, lugar marcado. Si no es exacto, arrastra el pin.</p>
                        : closer
                          ? <p role="status" className="pub-hint">Ya estás más cerca. Toca otra vez el lugar exacto.</p>
                          : null}
                    {showExtras && (
                      <Suspense fallback={<Skeleton rows={3} />}>
                        <PointPickerMap
                          view={view}
                          value={point}
                          onPick={choosePoint}
                          onCloser={() => { setPointError(''); setCloser(true); }}
                        />
                      </Suspense>
                    )}
                    <TextField
                      label="O pega un enlace de Google Maps"
                      hint="Sirve el enlace largo, el que copias de la barra del navegador; el corto maps.app.goo.gl no."
                      value={pasted}
                      onChange={(e) => pastePoint(e.target.value)}
                      error={pasted.trim() && !readPastedPoint(pasted) ? 'No pudimos leer un lugar en ese enlace. Márcalo en el mapa.' : undefined}
                    />
                  </div>
                  <TextField label="Teléfono público del centro" type="tel" value={publicContact} onChange={(e) => setPublicContact(e.target.value)} />
                  <TextAreaField rows={2} label="Texto completo de la publicación" hint="Si en X sale cortada." value={noteTweet} onChange={(e) => setNoteTweet(e.target.value)} />
                  <TextAreaField rows={2} label="Lo que dice el afiche" value={ocrText} onChange={(e) => setOcrText(e.target.value)} />
                </div>
              </details>

              <p className="pub-hint">Si falta la ciudad o la provincia, queda «Por confirmar». Las cédulas y cuentas bancarias personales se borran solas.</p>
              <LegalLine />
              <div><Button type="submit" busy={submitting}>{submitting ? 'Enviando…' : 'Enviar a revisión'}</Button></div>
            </Fields>
          </form>
        </Section>
      )}

      {(onGoPhase2 || onOpenOntology) && (
        <Actions>
          {onGoPhase2 && <button type="button" className="pub-link" onClick={onGoPhase2}>Buscar a una persona desaparecida</button>}
          {onOpenOntology && <button type="button" className="pub-link" onClick={onOpenOntology}>Configurar tipos y acciones</button>}
        </Actions>
      )}
    </Page>
  );
}
