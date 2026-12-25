import { useCallback, useEffect, useState } from 'react';
import { CircleCheck, Copy, Download, Info, TriangleAlert } from 'lucide-react';
import {
  Actions, Button, ButtonLink, Check, DataTable, Empty, Facts, Fields, List, More, Notice,
  Page, Row, Section, SelectField, Skeleton, Status, Tabs, TextAreaField, TextField,
} from './ui/admin';
import type { TacticalRoleId } from '../data/tacticalCatalog';
import { curatorAuthHeaders } from '../lib/curatorSession';
import { svgToDataUrl } from '../lib/svgToDataUrl';

type FedTab = 'custody' | 'triage' | 'edge' | 'topology' | 'files';

interface RbacRow {
  role: string;
  label: string;
  can_approve_identity: boolean;
  can_release_cargo: boolean;
  can_revoke: boolean;
  can_report_field: boolean;
  phase2_access: string;
  notes: string;
}

interface FailureModeRow {
  scenario: string;
  layer: string;
  detection: string;
  behavior: string;
}

interface SubnodeRow {
  node_id: string;
  label: string;
  layer: string;
  province: string;
  max_entry_processes: number;
  ram_budget_mb: number;
  connectivity_mode: string;
  revoked: boolean;
}

interface ResolutionRow {
  event_id: string;
  idempotency_key: string;
  entity_key: string;
  origin_layer: string;
  outcome: string;
  prev_effective_state: string | null;
  new_effective_state: string;
  reason: string;
  resolved_at: string;
}

interface CustodyLot {
  lot_id: string;
  qr_code_slug: string;
  cargo_summary: string;
  origin_center: string;
  destination_center: string;
  severity: string;
  current_status: string;
  receipts: Array<{
    seq: number;
    status: string;
    prev_hash: string;
    receipt_hash: string;
    actor_role: string;
    location_label: string;
    recorded_at_ec: string;
  }>;
}

const PRE = 'bg-[var(--pub-sunken)] p-4 rounded-lg overflow-auto text-sm';

const CONNECTION: Record<string, string> = { online: 'En línea', degraded_wan: 'Con mala señal', offline: 'Sin conexión' };

const LOT_LABELS: Record<string, string> = {
  created: 'Registrada',
  packed: 'Empacada',
  in_transit: 'En camino',
  arrived_center: 'Llegó al centro',
  delivered_verified: 'Entregada y comprobada',
};

const minutes = (m: number) => (m < 60 ? `${m} minutos` : `${Math.round((m / 60) * 10) / 10} ${m === 60 ? 'hora' : 'horas'}`);

const BLUEPRINTS = [
  { name: 'schema_mariadb.sql', label: 'Tablas de la base de datos (MariaDB)' },
  { name: 'DeltaSyncController.php', label: 'Sincronización (Laravel, PHP 8.4)' },
  { name: 'env.subnode.example', label: 'Configuración de ejemplo (.env)' },
  { name: '11-arquitectura-federada-coe.md', label: 'Guía de arquitectura' },
];

export function FederatedOpsHub({ actorRole }: { actorRole: TacticalRoleId }) {
  const [tab, setTab] = useState<FedTab>('custody');
  const [rbac, setRbac] = useState<RbacRow[]>([]);
  const [failureModes, setFailureModes] = useState<FailureModeRow[]>([]);
  const [subnodes, setSubnodes] = useState<SubnodeRow[]>([]);
  const [slaTable, setSlaTable] = useState<Record<string, { rank: number; label: string; sla_minutes: number; ttl_hours: number; dispatch_rule: string }>>({});
  const [resolutions, setResolutions] = useState<ResolutionRow[]>([]);
  const [lots, setLots] = useState<CustodyLot[]>([]);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [openingLot, setOpeningLot] = useState(false);

  // Delta sync tester
  const [deltaLayer, setDeltaLayer] = useState<'cpanel_subnode' | 'python_bridge' | 'edge_radio' | 'main'>('python_bridge');
  const [deltaEntityType, setDeltaEntityType] = useState<'custody_lot' | 'identity' | 'center' | 'incident'>('custody_lot');
  const [deltaEntityId, setDeltaEntityId] = useState('LOT-TEST-01');
  const [deltaNextState, setDeltaNextState] = useState('delivered_verified');
  const [deltaIdemp, setDeltaIdemp] = useState('evt-demo-001');
  const [deltaHumanSigned, setDeltaHumanSigned] = useState(false);

  // Triage tester
  const [triageText, setTriageText] = useState('');
  const [triageResult, setTriageResult] = useState<{
    severity: string;
    label: string;
    sla_minutes: number;
    ttl_hours: number;
    dispatch_rule: string;
    matched_terms: string[];
  } | null>(null);

  // Radio / SMS / LoRa codec
  const [radioPrio, setRadioPrio] = useState('2');
  const [radioType, setRadioType] = useState('via');
  const [radioProv, setRadioProv] = useState('MN');
  const [radioNode, setRadioNode] = useState('');
  const [radioSummary, setRadioSummary] = useState('');
  const [encodedFrame, setEncodedFrame] = useState<{
    frame: string;
    bytes: number;
    fits_sms_160: boolean;
    fits_lora_220: boolean;
    seq: string;
    expires_at_ec: string;
  } | null>(null);
  const [decodeInput, setDecodeInput] = useState('');
  const [decodeResult, setDecodeResult] = useState<{
    valid: boolean;
    status: string;
    ack_frame: string;
    reason: string;
  } | null>(null);
  const [packProvince, setPackProvince] = useState('Manabí');
  const [packInfo, setPackInfo] = useState<{ count: number; payload_bytes: number; sha256: string } | null>(null);

  // Custody QR & blueprints
  const [cargoSummary, setCargoSummary] = useState('');
  const [originCenter, setOriginCenter] = useState('');
  const [destCenter, setDestCenter] = useState('');
  const [lastQrSvg, setLastQrSvg] = useState<string>('');
  const [selectedBlueprint, setSelectedBlueprint] = useState<string>('schema_mariadb.sql');
  const [blueprintText, setBlueprintText] = useState<string>('');

  const refresh = useCallback(async () => {
    try {
      const [topoRes, stateRes] = await Promise.all([
        fetch('/api/v1/federated/topology'),
        fetch('/api/v1/federated/state'),
      ]);
      if (topoRes.ok) {
        const t = await topoRes.json();
        setRbac(t.rbac_matrix || []);
        setFailureModes(t.failure_modes || []);
        setSlaTable(t.severity_sla_table || {});
        setSubnodes(t.subnodes || []);
      }
      if (stateRes.ok) {
        const s = await stateRes.json();
        setResolutions(s.resolution_log || []);
        setLots(s.custody_lots || []);
      }
    } catch {
      // keep previous state if offline
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const loadBlueprint = useCallback(async (name: string) => {
    setSelectedBlueprint(name);
    try {
      const res = await fetch(`/api/v1/federated/blueprints/${encodeURIComponent(name)}`);
      if (res.ok) setBlueprintText(await res.text());
    } catch {
      setNotice({ kind: 'err', text: 'No se pudo cargar el blueprint seleccionado.' });
    }
  }, []);

  useEffect(() => {
    if (tab === 'files' && !blueprintText) void loadBlueprint(selectedBlueprint);
  }, [tab, blueprintText, selectedBlueprint, loadBlueprint]);

  const handleSyncDelta = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/federated/deltas/sync', {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          events: [
            {
              event_id: `ev_${Date.now().toString(36)}`,
              idempotency_key: deltaIdemp.trim() || `evt-${Date.now()}`,
              origin_node_id: deltaLayer === 'python_bridge' ? 'bridge-a2a-01' : deltaLayer === 'cpanel_subnode' ? 'cpanel-manabi-01' : 'main-ec-01',
              origin_layer: deltaLayer,
              hlc: { wall_ms: Date.now(), logical: 1, node_id: deltaLayer },
              entity_type: deltaEntityType,
              entity_id: deltaEntityId,
              prev_state: 'in_transit',
              next_state: deltaNextState,
              actor_did: `did:key:role-${actorRole}`,
              actor_role: actorRole,
              human_signed: deltaHumanSigned,
              reason: 'Prueba operativa de contrato delta HLC',
              payload_hash: 'sha256-contrato',
            },
          ],
        }),
      });
      const data = await res.json();
      const outcome = data.results?.[0];
      setNotice({
        kind: outcome?.outcome === 'applied' ? 'ok' : 'err',
        text: outcome?.reason || data.error || 'Cambio procesado.',
      });
      await refresh();
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleClassify = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/federated/triage/classify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: triageText }),
      });
      if (res.ok) setTriageResult(await res.json());
    } finally {
      setBusy(false);
    }
  };

  const handleEncode = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/federated/edge/encode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priority: Number(radioPrio),
          type: radioType,
          province_code: radioProv,
          node_short: radioNode,
          ttl_minutes: 120,
          summary: radioSummary,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setEncodedFrame(data);
        setDecodeInput(data.frame);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDecode = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/federated/edge/decode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frame: decodeInput }),
      });
      if (res.ok) setDecodeResult(await res.json());
    } finally {
      setBusy(false);
    }
  };

  const handleFetchPack = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/federated/edge-pack/${encodeURIComponent(packProvince)}`);
      const data = await res.json();
      if (res.ok) {
        setPackInfo({ count: data.count, payload_bytes: data.payload_bytes, sha256: data.sha256 });
        setNotice({ kind: 'ok', text: `${data.province_filter}: ${data.count} centros.` });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLot = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/federated/custody/create', {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          cargo_summary: cargoSummary,
          origin_center: originCenter,
          destination_center: destCenter,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo abrir custodia.');
      setLastQrSvg(data.qr_svg);
      setOpeningLot(false);
      setNotice({ kind: 'ok', text: `Carga ${data.lot.lot_id} registrada. Imprime su QR.` });
      await refresh();
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleAdvanceLot = async (lotId: string, nextStatus: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/federated/custody/${encodeURIComponent(lotId)}/transition`, {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          next_status: nextStatus,
          location_label: nextStatus === 'delivered_verified' ? destCenter : originCenter,
          note: `Verificación física: ${nextStatus}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Transición rechazada.');
      setNotice({ kind: 'ok', text: `Carga ${lotId}: ${LOT_LABELS[nextStatus] ?? nextStatus}.` });
      await refresh();
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const nextForStatus = (st: string): string | null => {
    if (st === 'created') return 'packed';
    if (st === 'packed') return 'in_transit';
    if (st === 'in_transit') return 'arrived_center';
    if (st === 'arrived_center') return 'delivered_verified';
    return null;
  };

  return (
    <Page>
      <Tabs
        label="Herramientas de la red"
        value={tab}
        onChange={(id) => { setTab(id); setNotice(null); }}
        tabs={[
          { id: 'custody', label: 'Cargas', count: lots.length },
          { id: 'triage', label: 'Urgencia' },
          { id: 'edge', label: 'Radio y SMS' },
          { id: 'topology', label: 'Servidores y permisos' },
          { id: 'files', label: 'Instalar un servidor' },
        ]}
      />

      {notice && (
        <Notice tone={notice.kind === 'ok' ? 'success' : 'warn'} icon={notice.kind === 'ok' ? CircleCheck : TriangleAlert} title={notice.text} live="status" />
      )}

      {tab === 'custody' && (
        <>
          <Section
            title="Cargas en camino"
            hint="Cada entrega deja un recibo firmado. Así se sabe quién tuvo la carga y cuándo."
            actions={!openingLot && <Button onClick={() => setOpeningLot(true)}>Registrar carga</Button>}
          >
            {openingLot && (
              <Fields two>
                <div className="adm-wide"><TextField label="Qué lleva" hint="Sin teléfonos ni datos personales." value={cargoSummary} onChange={(e) => setCargoSummary(e.target.value)} /></div>
                <TextField label="Sale de" value={originCenter} onChange={(e) => setOriginCenter(e.target.value)} />
                <TextField label="Llega a" value={destCenter} onChange={(e) => setDestCenter(e.target.value)} />
                <div className="adm-wide">
                  <Actions>
                    <Button busy={busy || !cargoSummary.trim() || !originCenter.trim() || !destCenter.trim()} onClick={() => !busy && cargoSummary.trim() && originCenter.trim() && destCenter.trim() && handleCreateLot()}>Guardar y crear QR</Button>
                    <Button variant="quiet" onClick={() => setOpeningLot(false)}>Cancelar</Button>
                  </Actions>
                </div>
              </Fields>
            )}
            {lastQrSvg && (
              <img
                src={svgToDataUrl(lastQrSvg)}
                alt="Código QR de la carga"
                style={{ width: '12rem', aspectRatio: 1, background: '#fff', padding: '0.5rem', borderRadius: 'var(--pub-r-control)' }}
              />
            )}
            {lots.length === 0 ? (
              <Empty title="No hay cargas registradas">Registra una para seguirla con su código QR.</Empty>
            ) : (
              <List label="Cargas">
                {lots.map((lot) => {
                  const next = nextForStatus(lot.current_status);
                  return (
                    <Row
                      key={lot.lot_id}
                      title={lot.cargo_summary}
                      meta={`De ${lot.origin_center} a ${lot.destination_center}`}
                      aside={<Status tone={lot.current_status === 'delivered_verified' ? 'success' : 'info'}>{LOT_LABELS[lot.current_status] ?? lot.current_status}</Status>}
                      actions={next && <Button variant="quiet" busy={busy} onClick={() => !busy && handleAdvanceLot(lot.lot_id, next)}>Marcar como: {LOT_LABELS[next].toLowerCase()}</Button>}
                    >
                      <Facts items={[['Código', lot.lot_id], ['Prioridad', lot.severity]]} />
                      <DataTable
                        label="Recibos"
                        rows={lot.receipts}
                        rowKey={(r) => String(r.seq)}
                        columns={[
                          { head: 'Paso', cell: (r) => LOT_LABELS[r.status] ?? r.status },
                          { head: 'Lugar', cell: (r) => r.location_label },
                          { head: 'Fecha', cell: (r) => r.recorded_at_ec },
                          { head: 'Huella', cell: (r) => <code>{r.receipt_hash.slice(0, 12)}</code> },
                        ]}
                      />
                    </Row>
                  );
                })}
              </List>
            )}
          </Section>
        </>
      )}

      {tab === 'triage' && (
        <Section title="¿Qué tan urgente es?" hint="Escribe lo que pasó. Reglas fijas, sin inteligencia artificial, dicen en cuánto tiempo hay que responder.">
          <Fields>
            <TextAreaField label="Qué pasó" rows={3} value={triageText} onChange={(e) => setTriageText(e.target.value)} />
            <div><Button busy={busy || !triageText.trim()} onClick={() => !busy && triageText.trim() && handleClassify()}>Calcular urgencia</Button></div>
          </Fields>
          {triageResult && (
            <Notice tone="info" icon={Info} title={triageResult.label} live="status">
              <p>Responder en {minutes(triageResult.sla_minutes)}. El dato vale {triageResult.ttl_hours} horas. {triageResult.dispatch_rule}</p>
              {triageResult.matched_terms.length > 0 && <p>Palabras que lo definieron: {triageResult.matched_terms.join(', ')}.</p>}
            </Notice>
          )}
          <DataTable
            label="Niveles de urgencia"
            rows={Object.entries(slaTable)}
            rowKey={([k]) => k}
            columns={[
              { head: 'Nivel', cell: ([, v]) => v.label },
              { head: 'Responder en', cell: ([, v]) => minutes(v.sla_minutes) },
              { head: 'El dato vale', cell: ([, v]) => `${v.ttl_hours} horas` },
              { head: 'Qué hacer', cell: ([, v]) => v.dispatch_rule },
            ]}
          />
        </Section>
      )}

      {tab === 'edge' && (
        <>
          <Section title="Escribir un mensaje corto" hint="Comprime y firma un reporte para que quepa en un SMS o en radio LoRa. No escribas datos personales: la radio es abierta.">
            <Fields two>
              <div className="adm-wide">
                <TextField label="Mensaje" hint={`${radioSummary.length} de 60 letras`} maxLength={60} value={radioSummary} onChange={(e) => setRadioSummary(e.target.value)} />
              </div>
              <SelectField label="Urgencia" value={radioPrio} onChange={(e) => setRadioPrio(e.target.value)}>
                {[1, 2, 3, 4, 5].map((p) => <option key={p} value={p}>P{p}{p === 1 ? ' (la más alta)' : p === 5 ? ' (la más baja)' : ''}</option>)}
              </SelectField>
              <SelectField label="Tema" value={radioType} onChange={(e) => setRadioType(e.target.value)}>
                <option value="rescate">Rescate</option>
                <option value="via">Vía</option>
                <option value="agua">Agua</option>
                <option value="refugio">Refugio</option>
                <option value="insumos">Insumos</option>
              </SelectField>
              <TextField label="Provincia (2 letras)" maxLength={2} value={radioProv} onChange={(e) => setRadioProv(e.target.value)} />
              <TextField label="Quién envía (6 letras)" maxLength={6} value={radioNode} onChange={(e) => setRadioNode(e.target.value)} />
              <div className="adm-wide"><Button busy={busy || !radioSummary.trim() || !radioNode.trim()} onClick={() => !busy && radioSummary.trim() && radioNode.trim() && handleEncode()}>Crear mensaje firmado</Button></div>
            </Fields>
            {encodedFrame && (
              <div className="adm-fields" role="status">
                <pre className={PRE} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{encodedFrame.frame}</pre>
                <Facts
                  items={[
                    ['Tamaño', `${encodedFrame.bytes} bytes`],
                    ['Cabe en un SMS', encodedFrame.fits_sms_160 ? 'Sí' : 'No'],
                    ['Cabe en LoRa', encodedFrame.fits_lora_220 ? 'Sí' : 'No'],
                    ['Vence', encodedFrame.expires_at_ec],
                  ]}
                />
              </div>
            )}
          </Section>
          <Section title="Comprobar un mensaje recibido">
            <Fields>
              <TextAreaField label="Mensaje (empieza con AE1)" rows={3} value={decodeInput} onChange={(e) => setDecodeInput(e.target.value)} />
              <div><Button variant="quiet" busy={busy || !decodeInput.trim()} onClick={() => !busy && decodeInput.trim() && handleDecode()}>Comprobar</Button></div>
            </Fields>
            {decodeResult && (
              <div className="adm-fields" role="status">
                <Status tone={decodeResult.valid ? 'success' : 'danger'}>{decodeResult.valid ? 'Mensaje auténtico' : 'No es válido'}</Status>
                <p>{decodeResult.reason}</p>
                <Facts items={[['Respuesta para enviar', <code key="a">{decodeResult.ack_frame}</code>], ['Estado', decodeResult.status]]} />
              </div>
            )}
          </Section>
          <More summary="Ver cuánto pesa la lista de centros sin conexión">
            <Fields>
              <TextField label="Provincia" value={packProvince} onChange={(e) => setPackProvince(e.target.value)} />
              <div><Button variant="quiet" busy={busy} onClick={() => !busy && handleFetchPack()}>Calcular</Button></div>
            </Fields>
            {packInfo && <Facts items={[['Centros', packInfo.count], ['Tamaño', `${packInfo.payload_bytes} bytes`], ['Huella (SHA-256)', <code key="h">{packInfo.sha256.slice(0, 16)}</code>]]} />}
          </More>
        </>
      )}

      {tab === 'topology' && (
        <>
          <Section title="Servidores" hint="El principal decide. Los demás siguen trabajando sin señal y luego se ponen al día.">
            {subnodes.length === 0 ? (
              <Empty title="No hay servidores secundarios" />
            ) : (
              <List label="Servidores">
                {subnodes.map((n) => (
                  <Row
                    key={n.node_id}
                    title={n.label}
                    meta={`${n.province}. ${CONNECTION[n.connectivity_mode] ?? n.connectivity_mode}`}
                    aside={<Status tone={n.revoked ? 'danger' : 'success'}>{n.revoked ? 'Sin acceso' : 'Con acceso'}</Status>}
                  >
                    <Facts items={[['Código', n.node_id], ['Memoria', `${n.ram_budget_mb} MB`], ['Procesos a la vez', n.max_entry_processes], ['Capa', n.layer]]} />
                  </Row>
                ))}
              </List>
            )}
          </Section>

          <Section title="Qué puede hacer cada rol">
            <DataTable
              label="Permisos por rol"
              rows={rbac}
              rowKey={(r) => r.role}
              columns={[
                { head: 'Rol', cell: (r) => r.label },
                { head: 'Aprueba identidades', cell: (r) => (r.can_approve_identity ? 'Sí' : 'No') },
                { head: 'Entrega cargas', cell: (r) => (r.can_release_cargo ? 'Sí' : 'No') },
                { head: 'Anula permisos', cell: (r) => (r.can_revoke ? 'Sí' : 'No') },
                { head: 'Personas buscadas', cell: (r) => r.phase2_access },
              ]}
            />
          </Section>

          <More summary="Qué pasa si algo falla">
            <DataTable
              label="Fallos previstos"
              rows={failureModes}
              rowKey={(f) => f.scenario}
              columns={[
                { head: 'Si pasa esto', cell: (f) => f.scenario },
                { head: 'El sistema hace', cell: (f) => f.behavior },
                { head: 'Cómo se detecta', cell: (f) => f.detection },
                { head: 'Dónde', cell: (f) => f.layer },
              ]}
            />
          </More>
          <More summary={`Cambios recibidos de otros servidores (${resolutions.length})`}>
            {resolutions.length === 0 ? (
              <p>Aún no ha llegado ninguno desde que se encendió el servidor.</p>
            ) : (
              <List label="Cambios recibidos">
                {resolutions.slice(0, 12).map((r, i) => (
                  <Row
                    key={`${r.idempotency_key}-${i}`}
                    title={r.entity_key}
                    meta={r.reason}
                    aside={<Status tone={r.outcome === 'applied' ? 'success' : 'warn'}>{r.outcome === 'applied' ? 'Aplicado' : r.outcome}</Status>}
                  >
                    <Facts items={[['Cambio', `De ${r.prev_effective_state || 'nada'} a ${r.new_effective_state}`], ['Origen', r.origin_layer], ['Clave única', <code key="k">{r.idempotency_key}</code>]]} />
                  </Row>
                ))}
              </List>
            )}
          </More>
          <More summary="Probar el envío de un cambio">
            <Fields two>
              <SelectField label="Quién lo envía" value={deltaLayer} onChange={(e) => setDeltaLayer(e.target.value as typeof deltaLayer)}>
                <option value="python_bridge">Puente Python (sin firma queda en espera)</option>
                <option value="cpanel_subnode">Servidor provincial (cPanel)</option>
                <option value="edge_radio">Teléfono, SMS o radio</option>
                <option value="main">Servidor principal</option>
              </SelectField>
              <SelectField label="Qué cambia" value={deltaEntityType} onChange={(e) => setDeltaEntityType(e.target.value as typeof deltaEntityType)}>
                <option value="custody_lot">Una carga</option>
                <option value="identity">Una identidad</option>
                <option value="center">Un centro</option>
                <option value="incident">Un incidente</option>
              </SelectField>
              <TextField label="Código" value={deltaEntityId} onChange={(e) => setDeltaEntityId(e.target.value)} />
              <TextField label="Estado nuevo" value={deltaNextState} onChange={(e) => setDeltaNextState(e.target.value)} />
              <TextField label="Clave única (idempotency_key)" hint="Repetirla no duplica el cambio." value={deltaIdemp} onChange={(e) => setDeltaIdemp(e.target.value)} />
              <div className="adm-wide">
                <Check label="Lleva la firma de una persona con autoridad" checked={deltaHumanSigned} onChange={(e) => setDeltaHumanSigned(e.target.checked)} />
              </div>
              <div className="adm-wide"><Button variant="quiet" busy={busy} onClick={() => !busy && handleSyncDelta()}>Enviar cambio de prueba</Button></div>
            </Fields>
          </More>
        </>
      )}

      {tab === 'files' && (
        <Section title="Archivos para instalar un servidor provincial" hint="Para un hosting compartido con cPanel, Laravel y MariaDB 10.6.">
          <Fields>
            <SelectField label="Archivo" value={selectedBlueprint} onChange={(e) => loadBlueprint(e.target.value)}>
              {BLUEPRINTS.map((b) => <option key={b.name} value={b.name}>{b.label}</option>)}
            </SelectField>
          </Fields>
          <Actions>
            <ButtonLink icon={Download} href={`/api/v1/federated/blueprints/${encodeURIComponent(selectedBlueprint)}`} download={selectedBlueprint}>Descargar</ButtonLink>
            <Button
              variant="quiet"
              icon={Copy}
              onClick={async () => {
                if (!blueprintText) return;
                await navigator.clipboard.writeText(blueprintText);
                setNotice({ kind: 'ok', text: `${selectedBlueprint} copiado.` });
              }}
            >
              Copiar
            </Button>
          </Actions>
          {blueprintText ? <pre className={PRE} style={{ maxHeight: '28rem' }}>{blueprintText}</pre> : <Skeleton rows={2} />}
        </Section>
      )}
    </Page>
  );
}
