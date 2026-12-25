import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Info, QrCode, TriangleAlert } from 'lucide-react';
import {
  Actions, Button, Choices, DataTable, Dialog, Empty, Facts, FieldError, Fields, List, LoadError, Notice, OutLink,
  Page, Row, Section, SelectField, Skeleton, Status, TextAreaField, TextField,
} from './ui/admin';
import type { TacticalRoleId } from '../data/tacticalCatalog';
import { ECUADOR_PROVINCES } from '../types/sitedeck';
import { curatorAuthHeaders } from '../lib/curatorSession';
import { svgToDataUrl } from '../lib/svgToDataUrl';

interface SourceAuditEntry {
  timestamp: string;
  actor_role: string;
  prev_status: string;
  next_status: string;
  reason: string;
}

export interface SourceRecordClient {
  id: string;
  code: string;
  title: string;
  issuer_name: string;
  trust_tier: 1 | 2 | 3 | 4;
  trust_weight: number;
  tier_label: string;
  origin_kind: string;
  verification_status: 'verificada' | 'cuarentena_no_verificada' | 'duplicado_posible' | 'revocada';
  province: string;
  canton: string;
  address_summary: string;
  items_summary: string;
  source_url: string | null;
  media_ref: string | null;
  evidence_sha256: string;
  redacted_flags: string[];
  duplicate_of_code: string | null;
  priority_flag: 'normal' | 'alta' | 'critica_salud_vial';
  submitted_by_role: string;
  verified_by_role: string | null;
  short_code: string;
  verify_url: string;
  canonical_url: string;
  created_at: string;
  updated_at: string;
  audit_history: SourceAuditEntry[];
}

interface SourceQrPayload {
  code: string;
  title: string;
  trust_tier: number;
  trust_weight: number;
  verification_status: string;
  internal_url: string;
  canonical_url: string;
  evidence_sha256: string;
  qr_svg: string;
  barcode_svg: string;
}

interface AiBudgetData {
  policy: string;
  limits: { max_per_min: number; max_per_hour: number; reserved_critical_pct: number };
  current: { used_last_min: number; used_last_hour: number; remaining_hour: number };
  counters: {
    rules_handled: number;
    lnd_cache_hits: number;
    ai_calls_used: number;
    ai_calls_blocked: number;
    total_handled: number;
    estimated_savings_pct: number;
  };
}

interface ShortLinkItem {
  code: string;
  kind: string;
  label: string;
  status: string;
  scan_count: number;
  internal_url: string;
  external_redir_url: string | null;
}

const FLAG_LABELS: Record<string, string> = {
  telefono_oculto: 'Teléfono redactado',
  cuenta_bancaria_redactada: 'Cuenta bancaria redactada',
  cedula_redactada: 'Cédula redactada',
  titular_personal_riesgo_fraude: 'Titular personal (revisar)',
  requiere_respaldo_ruc: 'Requiere respaldo RUC',
  verificar_ruc_sri: 'Cruzar RUC con SRI',
  sin_firma_oficial: 'Sin firma oficial',
  urgencia_medica_sin_verificar: 'Urgencia médica reportada',
  via_cerrada_sin_verificar: 'Vía cerrada reportada',
  sin_direccion_exacta: 'Sin dirección exacta',
  candidato_nivel_3_verificar_canal_oficial: 'Candidato Nivel 3',
  candidato_nivel_2_verificar_gob_ec: 'Candidato Nivel 2 (.gob.ec)',
  posible_duplicado: 'Posible duplicado',
  medicinas_requieren_control_sanitario: 'Control sanitario requerido',
};

const STATUS_LABELS: Record<SourceRecordClient['verification_status'], string> = {
  verificada: 'Verificada',
  cuarentena_no_verificada: 'Sin verificar',
  duplicado_posible: 'Posible duplicado',
  revocada: 'Revocada',
};

export default function SourceRepositoryHub({
  activeRole,
  highlightedCode,
  onClearHighlight,
}: {
  activeRole: TacticalRoleId;
  highlightedCode?: string | null;
  onClearHighlight?: () => void;
}) {
  const [tab, setTab] = useState<'verified' | 'quarantine' | 'submit' | 'ops'>('verified');
  const [sources, setSources] = useState<SourceRecordClient[]>([]);
  const [counts, setCounts] = useState({ total: 0, verified: 0, quarantined: 0, duplicates: 0, revoked: 0 });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Verifier QR modal
  const [qrSource, setQrSource] = useState<SourceQrPayload | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  // Review state
  const [reviewTarget, setReviewTarget] = useState<SourceRecordClient | null>(null);
  const [reviewAction, setReviewAction] = useState<'approve' | 'revoke' | 'mark_duplicate'>('approve');
  const [reviewTier, setReviewTier] = useState<1 | 2 | 3>(3);
  const [reviewReason, setReviewReason] = useState('');

  // Submit new source state
  const [newTitle, setNewTitle] = useState('');
  const [newIssuer, setNewIssuer] = useState('');
  const [newKind, setNewKind] = useState('post_x');
  const [newProvince, setNewProvince] = useState('');
  const [newCanton, setNewCanton] = useState('');
  const [newAddr, setNewAddr] = useState('');
  const [newItems, setNewItems] = useState('');
  const [newUrl, setNewUrl] = useState('');

  // Ops tab state (AI budget + short links)
  const [budget, setBudget] = useState<AiBudgetData | null>(null);
  const [links, setLinks] = useState<ShortLinkItem[]>([]);

  const canReview = ['super_admin', 'coordinator', 'official_media'].includes(activeRole);

  const loadSources = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/sources');
      setLoadFailed(!res.ok);
      if (!res.ok) return;
      const d = (await res.json()) as {
        counts: typeof counts;
        sources: SourceRecordClient[];
      };
      setCounts(d.counts);
      setSources(d.sources || []);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOps = useCallback(async () => {
    const [bRes, lRes] = await Promise.all([
      fetch('/api/v1/ai/budget').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/v1/short-links').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (bRes) setBudget(bRes as AiBudgetData);
    if (lRes?.links) setLinks(lRes.links as ShortLinkItem[]);
  }, []);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  useEffect(() => {
    if (tab === 'ops') void loadOps();
  }, [tab, loadOps]);

  useEffect(() => {
    if (!highlightedCode || !sources.length) return;
    const match = sources.find((s) => s.code.toLowerCase() === highlightedCode.toLowerCase());
    if (match) {
      setTab(match.verification_status === 'verificada' ? 'verified' : 'quarantine');
      setReviewTarget(match);
    }
  }, [highlightedCode, sources]);

  const openQrVerifier = async (code: string) => {
    setQrLoading(true);
    try {
      const res = await fetch(`/api/v1/sources/${encodeURIComponent(code)}/qr`);
      if (!res.ok) return;
      setQrSource((await res.json()) as SourceQrPayload);
    } finally {
      setQrLoading(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleSubmitSource = async (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    const res = await fetch('/api/v1/sources', {
      method: 'POST',
      headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        title: newTitle,
        issuer_name: newIssuer,
        origin_kind: newKind,
        province: newProvince,
        canton: newCanton,
        address_summary: newAddr,
        items_summary: newItems,
        source_url: newUrl || null,
      }),
    });
    const d = (await res.json()) as { source?: SourceRecordClient; duplicate_detected?: boolean; error?: string };
    if (!res.ok) {
      setNotice(d.error || 'No se pudo registrar la fuente.');
      return;
    }
    setNewTitle('');
    setNewIssuer('');
    setNewCanton('');
    setNewAddr('');
    setNewItems('');
    setNewUrl('');
    setNotice(
      d.duplicate_detected
        ? `Guardada como posible duplicada (${d.source?.code}). Ocultamos teléfonos y cuentas.`
        : `Fuente ${d.source?.code} guardada. Ocultamos teléfonos y cuentas.`
    );
    await loadSources();
    setTab(d.source?.verification_status === 'verificada' ? 'verified' : 'quarantine');
  };

  const handleConfirmReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setNotice('');
    setReviewError(null);
    const res = await fetch(`/api/v1/sources/${encodeURIComponent(reviewTarget.code)}/review`, {
      method: 'PATCH',
      headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        action: reviewAction,
        reason: reviewReason,
        new_tier: reviewAction === 'approve' ? reviewTier : undefined,
      }),
    });
    const d = (await res.json()) as { error?: string };
    if (!res.ok) {
      setReviewError(d.error || 'No se pudo actualizar el estado.');
      return;
    }
    setReviewReason('');
    setReviewTarget(null);
    onClearHighlight?.();
    setNotice('Decisión guardada. El código QR ya muestra el cambio.');
    await loadSources();
  };

  const verifiedList = sources.filter((s) => s.verification_status === 'verificada');
  const quarantineList = sources.filter((s) => s.verification_status !== 'verificada');

  const downloadSvg = (filename: string, svg: string) => {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const openReview = (s: SourceRecordClient) => {
    setReviewTarget(s);
    setReviewAction(s.verification_status === 'verificada' ? 'revoke' : 'approve');
    setReviewTier(s.title.includes('Prefectura') ? 2 : 3);
  };
  const closeReview = () => {
    setReviewTarget(null);
    onClearHighlight?.();
  };
  const shown = tab === 'verified' ? verifiedList : quarantineList;

  return (
    <Page>
      <Choices
        label="Fuentes"
        value={tab}
        onChange={setTab}
        options={[
          { id: 'verified', label: `Verificadas (${counts.verified})` },
          { id: 'quarantine', label: `Por comprobar (${counts.quarantined + counts.duplicates + counts.revoked})` },
          { id: 'submit', label: 'Agregar fuente' },
          { id: 'ops', label: 'Uso de QR e IA' },
        ]}
      />

      {notice && <Notice tone="info" icon={Info} title={notice} live="status" />}

      {(tab === 'verified' || tab === 'quarantine') && (
        <Section
          title={tab === 'verified' ? 'Fuentes verificadas' : 'Fuentes por comprobar'}
          hint={
            tab === 'verified'
              ? 'Cada una tiene un código QR para que cualquiera compruebe que es real.'
              : 'No las compartas como ciertas. Ocultamos teléfonos, cédulas y cuentas bancarias.'
          }
        >
          {tab === 'quarantine' && (
            <Notice tone="warn" icon={TriangleAlert} title="San Agustín: niños con fiebre y vía cerrada">
              <p>
                Compruébalo primero con el ECU 911 o el Ministerio de Salud. Viene de un grupo de afiches de Manabí marcados
                como «DATOS NO VERIFICADOS».
              </p>
            </Notice>
          )}
          {loadFailed ? (
            <LoadError what="las fuentes" onRetry={() => void loadSources()} />
          ) : loading && !sources.length ? (
            <Skeleton />
          ) : shown.length === 0 ? (
            <Empty title={tab === 'verified' ? 'Aún no hay fuentes verificadas' : 'No hay nada por comprobar'} />
          ) : (
            <List label="Fuentes">
              {shown.map((s) => (
                <Row
                  key={s.code}
                  title={s.title}
                  meta={`${s.issuer_name}. ${s.canton && s.canton !== s.province ? `${s.canton}, ` : ''}${s.province}`}
                  aside={
                    <Status tone={s.verification_status === 'verificada' ? 'success' : s.verification_status === 'revocada' ? 'danger' : 'warn'}>
                      {STATUS_LABELS[s.verification_status]}
                    </Status>
                  }
                >
                  <p>{s.address_summary}</p>
                  {s.items_summary && <p>{s.items_summary}</p>}
                  <Facts
                    items={[
                      ['Confianza', `Nivel ${s.trust_tier} de 4 (${s.tier_label})`],
                      ['Alertas', s.redacted_flags.map((f) => FLAG_LABELS[f] || f).join(', ')],
                      ['Se parece a', s.duplicate_of_code],
                      ['Código', s.code],
                    ]}
                  />
                  <Actions>
                    <Button variant={canReview && s.verification_status !== 'verificada' ? 'primary' : 'quiet'} onClick={() => openReview(s)}>
                      {canReview ? 'Revisar' : 'Ver historial'}
                    </Button>
                    <Button variant="quiet" icon={QrCode} onClick={() => void openQrVerifier(s.code)}>Código QR</Button>
                    {s.media_ref ? (
                      <OutLink href={s.media_ref} about={s.title}>Ver evidencia</OutLink>
                    ) : (
                      s.source_url && <OutLink href={s.source_url} about={s.title}>Abrir fuente</OutLink>
                    )}
                  </Actions>
                </Row>
              ))}
            </List>
          )}
        </Section>
      )}

      {tab === 'submit' && (
        <Section
          title="Agregar fuente"
          hint="Una publicación, un afiche, un PDF o un reporte. Quitamos teléfonos, cédulas y cuentas bancarias antes de guardarlo. Lo que envía la ciudadanía queda por comprobar."
        >
          <form onSubmit={handleSubmitSource}>
            <Fields two>
              <TextField label="Título" required value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
              <TextField label="Quién lo publica" required value={newIssuer} onChange={(e) => setNewIssuer(e.target.value)} />
              <SelectField label="Qué es" value={newKind} onChange={(e) => setNewKind(e.target.value)}>
                <option value="post_x">Publicación oficial en X (Twitter)</option>
                <option value="imagen_oficial">Imagen o afiche oficial</option>
                <option value="pdf_oficial">PDF oficial (.gob.ec)</option>
                <option value="collage_no_verificado">Captura o afiche ciudadano</option>
                <option value="medio_privado">Medio de comunicación</option>
              </SelectField>
              <TextField label="Enlace (opcional)" type="url" hint="Empieza con https://" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} />
              <SelectField label="Provincia" required value={newProvince} onChange={(e) => setNewProvince(e.target.value)}>
                <option value="">Elige una</option>
                <option value="Nacional">Todo el país</option>
                {ECUADOR_PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
              </SelectField>
              <TextField label="Cantón o sector (opcional)" value={newCanton} onChange={(e) => setNewCanton(e.target.value)} />
              <div className="adm-wide">
                <TextAreaField label="Dirección o resumen" hint="Incluye el horario si lo sabes. No escribas teléfonos personales." required rows={3} value={newAddr} onChange={(e) => setNewAddr(e.target.value)} />
              </div>
              <div className="adm-wide">
                <TextField label="Qué reciben o qué urge (opcional)" value={newItems} onChange={(e) => setNewItems(e.target.value)} />
              </div>
              <div className="adm-wide"><Button type="submit">Guardar fuente</Button></div>
            </Fields>
          </form>
        </Section>
      )}

      {tab === 'ops' && (
        <>
          <Section title="Códigos QR" hint="Cada código abre una dirección corta de este sitio y cuenta cuántas veces se escanea.">
            {links.length === 0 ? (
              <Empty title="Aún no hay códigos" />
            ) : (
              <DataTable
                label="Códigos QR"
                rows={links.slice(0, 25)}
                rowKey={(l) => l.code}
                columns={[
                  { head: 'Destino', cell: (l) => l.label },
                  { head: 'Escaneos', cell: (l) => l.scan_count },
                  { head: 'Estado', cell: (l) => <Status tone={l.status === 'activo' ? 'success' : 'danger'}>{l.status === 'activo' ? 'Activo' : l.status}</Status> },
                  { head: 'Código', cell: (l) => <code>{l.code}</code> },
                  { head: 'redir.page', cell: (l) => (l.external_redir_url ? 'Sí' : 'No, solo aquí') },
                ]}
              />
            )}
            {links.length > 25 && <p className="pub-hint">Se muestran 25 de {links.length}.</p>}
          </Section>
          {budget && (
            <Section title="Uso de inteligencia artificial" hint="Primero se usan reglas y respuestas guardadas. La IA se llama solo si hace falta.">
              <Facts
                items={[
                  ['Llamadas en la última hora', `${budget.current.used_last_hour} de ${budget.limits.max_per_hour}`],
                  ['Resueltas con reglas', budget.counters.rules_handled],
                  ['Respuestas guardadas', budget.counters.lnd_cache_hits],
                  ['Llamadas evitadas', `${budget.counters.estimated_savings_pct} % (estimado)`],
                  ['Reservado para urgencias', `${budget.limits.reserved_critical_pct} %`],
                ]}
              />
            </Section>
          )}
          <Section title="Descargas">
            <Actions>
              <OutLink href="/api/v1/sources/export.lnd">Fuentes en formato .lnd</OutLink>
              <OutLink href="/api/v1/portable/schema.sql">Esquema de la base de datos (SQL)</OutLink>
            </Actions>
          </Section>
        </>
      )}

      <Dialog open={Boolean(reviewTarget)} onClose={closeReview} title={reviewTarget?.title ?? ''}>
        {reviewTarget && (
          <>
            <p>{reviewTarget.address_summary}</p>
            {canReview ? (
              <form onSubmit={handleConfirmReview}>
                <Fields>
                  <SelectField label="Decisión" value={reviewAction} onChange={(e) => setReviewAction(e.target.value as typeof reviewAction)}>
                    <option value="approve">Aprobar y publicar</option>
                    <option value="mark_duplicate">Marcar como duplicada</option>
                    <option value="revoke">Revocar: su QR mostrará una alerta</option>
                  </SelectField>
                  {reviewAction === 'approve' && (
                    <SelectField label="Nivel de confianza" value={reviewTier} onChange={(e) => setReviewTier(Number(e.target.value) as 1 | 2 | 3)}>
                      <option value={1}>1: Estado (peso 100)</option>
                      <option value={2}>2: Municipio o prefectura (peso 80)</option>
                      <option value={3}>3: Cámara u ONG (peso 60)</option>
                    </SelectField>
                  )}
                  <TextField label="Motivo" hint="Queda en el historial. Mínimo 6 letras." required minLength={6} value={reviewReason} onChange={(e) => setReviewReason(e.target.value)} />
                  <div role="alert"><FieldError id="src-review-error">{reviewError}</FieldError></div>
                  <div><Button type="submit">Guardar decisión</Button></div>
                </Fields>
              </form>
            ) : (
              <p>Solo coordinación, periodistas verificados y administración pueden decidir sobre una fuente.</p>
            )}
            <h3 className="pub-item__title">Historial</h3>
            <ul className="adm-list">
              {reviewTarget.audit_history.map((h, i) => (
                <li className="adm-row" key={i} style={{ paddingBlock: 'var(--pub-s3)' }}>
                  <p>{h.reason}</p>
                  <p className="pub-hint">{h.timestamp.slice(0, 10)}, {h.actor_role}. De {h.prev_status} a {h.next_status}</p>
                </li>
              ))}
            </ul>
            <p className="pub-hint" style={{ overflowWrap: 'anywhere' }}>Huella de la evidencia (SHA-256): <code>{reviewTarget.evidence_sha256}</code></p>
          </>
        )}
      </Dialog>

      <Dialog
        open={qrLoading || Boolean(qrSource)}
        onClose={() => setQrSource(null)}
        title="Código QR"
        width="30rem"
        footer={
          qrSource && (
            <>
              <Button variant="quiet" onClick={() => downloadSvg(`barcode-${qrSource.code}.svg`, qrSource.barcode_svg)}>Código de barras</Button>
              <Button variant="quiet" onClick={() => void handleCopy('url', qrSource.internal_url)}>{copiedKey === 'url' ? 'Enlace copiado' : 'Copiar enlace'}</Button>
              <Button icon={Download} onClick={() => downloadSvg(`qr-fuente-${qrSource.code}.svg`, qrSource.qr_svg)}>Descargar QR</Button>
            </>
          )
        }
      >
        {qrLoading || !qrSource ? (
          <Skeleton rows={2} />
        ) : (
          <>
            <p>{qrSource.title}. Quien lo escanea ve si la fuente sigue siendo válida.</p>
            <div style={{ background: '#fff', color: '#0e1726', padding: '1rem', borderRadius: 'var(--pub-r-control)', display: 'grid', justifyItems: 'center', gap: '0.75rem' }}>
              <img src={svgToDataUrl(qrSource.qr_svg)} alt={`Código QR de ${qrSource.code}`} className="w-44 h-44" />
              <img src={svgToDataUrl(qrSource.barcode_svg)} alt="" className="h-12 w-auto max-w-full object-contain" />
              <code>{qrSource.code}</code>
            </div>
            <p className="pub-hint" style={{ overflowWrap: 'anywhere' }}>{qrSource.internal_url}</p>
          </>
        )}
      </Dialog>
    </Page>
  );
}
