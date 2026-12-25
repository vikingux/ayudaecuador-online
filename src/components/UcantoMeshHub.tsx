import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleCheck, Copy, Download, TriangleAlert } from 'lucide-react';
import {
  Actions, Button, DataTable, Empty, Facts, Fields, List, More, Notice,
  Page, Row, Section, SelectField, Status, Tabs, TextAreaField, TextField,
} from './ui/admin';
import type { TacticalRoleId } from '../data/tacticalCatalog';
import { curatorAuthHeaders } from '../lib/curatorSession';
import { svgToDataUrl } from '../lib/svgToDataUrl';

type MeshTab = 'issue' | 'verify' | 'mesh' | 'redir';

type UcanAbility =
  | 'identity/verify'
  | 'package/track'
  | 'pet/validate'
  | 'person/verify_phase2'
  | 'access/curate'
  | 'access/read'
  | 'mesh/sync';

interface NodeInfo {
  did: string;
  algorithm: string;
  format: string;
  key_persistence: 'env_derived' | 'ephemeral_memory';
  active_revocations: number;
  issued_count: number;
}

interface IssuedSummary {
  nnc: string;
  iss: string;
  aud: string;
  att: Array<{ with: string; can: string }>;
  domain_kind: string;
  exp: number;
  issued_at: string;
  token_sha256: string;
  token_bytes: number;
  phase2_isolated: boolean;
  label: string;
}

interface RevocationEntry {
  nnc: string;
  revoked_at: string;
  reason: string;
  actor_role: string;
}

interface VerifyResult {
  valid: boolean;
  error: string | null;
  is_revoked: boolean;
  is_expired: boolean;
  chain_depth: number;
  phase2_isolated: boolean;
  token_sha256: string;
  token_bytes: number;
  resolved_capabilities: Array<{ with: string; can: string }>;
  verified_chain_dids: string[];
  expires_at_ec: string | null;
  payload: {
    iss: string;
    aud: string;
    nnc: string;
    fct?: Record<string, string | number | boolean>;
  } | null;
}

interface RedirStatus {
  configured: boolean;
  auth_mode: string;
  mode: 'external_api' | 'local_fallback';
  api_url: string;
  branded_domain: string | null;
  fase2_blocked: boolean;
  dns_cname_target: string;
}

const DOMAIN_PRESETS: Array<{
  id: UcanAbility;
  label: string;
  resourceExample: string;
  note: string;
  phase2?: boolean;
}> = [
  {
    id: 'package/track',
    label: 'Lote de donación',
    resourceExample: 'ayudaec:lot:MANTA-AGUA-01',
    note: 'Se sigue por QR sin mostrar datos de quien dona.',
  },
  {
    id: 'identity/verify',
    label: 'Identidad de un voluntario o centro',
    resourceExample: 'ayudaec:identity:coord-manabi',
    note: 'Acredita su rol aunque no haya señal.',
  },
  {
    id: 'pet/validate',
    label: 'Mascota buscada',
    resourceExample: 'ayudaec:pet:CASE-M01',
    note: 'Solo lleva un código. No sale a páginas públicas.',
    phase2: true,
  },
  {
    id: 'person/verify_phase2',
    label: 'Persona buscada',
    resourceExample: 'ayudaec:person:CASE-P01',
    note: 'Sin nombres, fotos ni teléfonos.',
    phase2: true,
  },
  {
    id: 'access/curate',
    label: 'Permiso para revisar',
    resourceExample: 'ayudaec:queue:*',
    note: 'Acceso temporal para quien revisa reportes.',
  },
  {
    id: 'access/read',
    label: 'Permiso para leer',
    resourceExample: 'ayudaec:centers:*',
    note: 'Solo lectura para entidades aliadas.',
  },
  {
    id: 'mesh/sync',
    label: 'Intercambio entre servidores',
    resourceExample: 'ayudaec:mesh:field-node',
    note: 'Permite pasar paquetes firmados entre servidores locales.',
  },
];

const LOCAL_CRL_CACHE_KEY = 'ayudaec_ucan_crl_cache_v1';

const PRE = 'bg-[var(--pub-sunken)] p-4 rounded-lg overflow-auto text-sm';

export function UcantoMeshHub({ actorRole }: { actorRole: TacticalRoleId }) {
  const [tab, setTab] = useState<MeshTab>('issue');
  const [node, setNode] = useState<NodeInfo | null>(null);
  const [recentIssued, setRecentIssued] = useState<IssuedSummary[]>([]);
  const [revocations, setRevocations] = useState<RevocationEntry[]>([]);
  const [redirStatus, setRedirStatus] = useState<RedirStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Issue & delegate state
  const [ability, setAbility] = useState<UcanAbility>('package/track');
  const [resourceWith, setResourceWith] = useState('ayudaec:lot:MANTA-01');
  const [ttlHours, setTtlHours] = useState('48');
  const [label, setLabel] = useState('');
  const [audienceDid, setAudienceDid] = useState('');
  const [parentToken, setParentToken] = useState('');
  const [issuerSeed, setIssuerSeed] = useState('');
  const [issuedToken, setIssuedToken] = useState('');
  const [issuedMeta, setIssuedMeta] = useState<{ bytes: number; sha256: string; nnc: string } | null>(null);
  const [newPrincipal, setNewPrincipal] = useState<{
    did: string;
    private_seed_b64url_once: string;
    label: string;
  } | null>(null);

  // Verify & revoke state
  const [verifyInput, setVerifyInput] = useState('');
  const [verifyReqCan, setVerifyReqCan] = useState<string>('');
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [revokeReason, setRevokeReason] = useState('Credencial reemplazada o lote entregado');

  // Mesh bundle state
  const [bundleJson, setBundleJson] = useState('');
  const [importJson, setImportJson] = useState('');

  // redir.page state
  const [domainInput, setDomainInput] = useState('qr.ayudaecuador.online');
  const [domainResult, setDomainResult] = useState<{
    message: string;
    dns_instructions: { type: string; host: string; value: string; note: string };
  } | null>(null);
  const [linkKind, setLinkKind] = useState<'center' | 'donation_lot' | 'source_verification'>('center');
  const [linkTargetKey, setLinkTargetKey] = useState('manta-centro');
  const [linkLabel, setLinkLabel] = useState('Centro de acopio Manta');
  const [linkSlug, setLinkSlug] = useState('manta-acopio');
  const [linkPath, setLinkPath] = useState('/#centro-manta-centro');
  const [createdLink, setCreatedLink] = useState<{
    display_url: string;
    internal_url: string;
    source: string;
    qr_svg: string;
    message: string;
  } | null>(null);

  const selectedPreset = useMemo(
    () => DOMAIN_PRESETS.find((p) => p.id === ability) || DOMAIN_PRESETS[0],
    [ability]
  );

  const loadStatus = useCallback(async () => {
    try {
      const [nodeRes, redirRes] = await Promise.all([
        fetch('/api/v1/ucan/node'),
        fetch('/api/v1/redir/status'),
      ]);
      if (nodeRes.ok) {
        const data = await nodeRes.json();
        setNode(data.node);
        setRecentIssued(data.recent_issued || []);
        const revs: RevocationEntry[] = data.revocations || [];
        setRevocations(revs);
        try {
          localStorage.setItem(LOCAL_CRL_CACHE_KEY, JSON.stringify(revs));
        } catch {
          // ignore storage quota errors
        }
      }
      if (redirRes.ok) {
        setRedirStatus(await redirRes.json());
      }
    } catch {
      // Offline mode: hydrate cached CRL from device storage
      try {
        const cached = localStorage.getItem(LOCAL_CRL_CACHE_KEY);
        if (cached) setRevocations(JSON.parse(cached) as RevocationEntry[]);
      } catch {
        // ignore parse errors
      }
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const copyText = useCallback(async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ kind: 'ok', text: msg });
    } catch {
      setNotice({ kind: 'err', text: 'No se pudo copiar automáticamente; selecciona y copia manualmente.' });
    }
  }, []);

  const handleGeneratePrincipal = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/ucan/principal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'Dispositivo móvil de campo' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo crear la identidad.');
      setNewPrincipal(data);
      setAudienceDid(data.did);
      setNotice({
        kind: 'ok',
        text: 'Identidad creada. Guarda la clave privada solo en ese teléfono.',
      });
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleIssue = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/ucan/issue', {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          ability_can: ability,
          resource_with: resourceWith,
          ttl_hours: Number(ttlHours) || 24,
          label: label.trim() || undefined,
          audience_did: audienceDid.trim() || undefined,
          parent_token: parentToken.trim() || undefined,
          issuer_private_seed_b64url: issuerSeed.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo emitir el token.');
      setIssuedToken(data.token);
      setIssuedMeta({
        bytes: data.summary.token_bytes,
        sha256: data.summary.token_sha256,
        nnc: data.summary.nnc,
      });
      setVerifyInput(data.token);
      setNotice({
        kind: 'ok',
        text: 'Permiso creado.',
      });
      await loadStatus();
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/ucan/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: verifyInput,
          required_can: verifyReqCan || undefined,
        }),
      });
      const data = (await res.json()) as VerifyResult;
      setVerifyResult(data);
    } catch {
      // Offline fallback: check cached CRL only if network is unreachable
      setNotice({
        kind: 'err',
        text: 'Sin conexión al servidor. Verifica conectividad para validar firma criptográfica completa.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (target: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/ucan/revoke', {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ target, reason: revokeReason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo revocar.');
      setNotice({ kind: 'ok', text: `Permiso ${data.entry.nnc} anulado.` });
      await loadStatus();
      if (verifyInput.trim()) await handleVerify();
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleExportBundle = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/ucan/mesh-bundle');
      const data = await res.json();
      if (!res.ok) throw new Error('No se pudo exportar el paquete mesh.');
      setBundleJson(JSON.stringify(data, null, 2));
      setNotice({
        kind: 'ok',
        text: `Paquete listo: ${data.revocations.length} anulaciones y ${data.summaries.length} resúmenes.`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBundle = () => {
    if (!bundleJson) return;
    const blob = new Blob([bundleJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ayudaec-mesh-bundle-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBundle = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const parsed = JSON.parse(importJson);
      const res = await fetch('/api/v1/ucan/mesh-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Paquete mesh rechazado.');
      setNotice({
        kind: 'ok',
        text: `Paquete recibido: ${data.added_revocations} anulaciones y ${data.added_summaries} resúmenes nuevos. ${data.already_known} ya los tenías.`,
      });
      await loadStatus();
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleBrandedDomain = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/redir/branded-domain', {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ domain: domainInput }),
      });
      const data = await res.json();
      if (!res.ok && !data.dns_instructions) {
        throw new Error(data.error || 'No se pudo procesar el dominio.');
      }
      setDomainResult({
        message: data.message,
        dns_instructions: data.dns_instructions,
      });
      setNotice({ kind: data.ok ? 'ok' : 'err', text: data.message });
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCustomLink = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/redir/custom-link', {
        method: 'POST',
        headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          kind: linkKind,
          target_key: linkTargetKey,
          label: linkLabel,
          canonical_path: linkPath,
          custom_slug: linkSlug,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo crear el enlace.');
      setCreatedLink(data);
      setNotice({ kind: 'ok', text: data.message });
    } catch (err) {
      setNotice({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const handleKindChange = (next: 'center' | 'donation_lot' | 'source_verification') => {
    setLinkKind(next);
    if (next === 'center') {
      setLinkPath(`/#centro-${linkTargetKey || 'manta-centro'}`);
    } else if (next === 'donation_lot') {
      setLinkPath(`/#lote-${linkTargetKey || 'agua-01'}`);
    } else {
      setLinkPath(`/#fuente-${linkTargetKey || 'SRC-01'}`);
    }
  };

  return (
    <Page>
      <Tabs
        label="Herramientas sin conexión y QR"
        value={tab}
        onChange={(id) => { setTab(id); setNotice(null); }}
        tabs={[
          { id: 'issue', label: 'Crear permiso' },
          { id: 'verify', label: 'Comprobar permiso' },
          { id: 'mesh', label: 'Pasar datos sin internet' },
          { id: 'redir', label: 'Enlaces y QR' },
        ]}
      />

      {notice && (
        <Notice tone={notice.kind === 'ok' ? 'success' : 'danger'} icon={notice.kind === 'ok' ? CircleCheck : TriangleAlert} title={notice.text} live="status" />
      )}

      {tab === 'issue' && (
        <Section title="Crear un permiso con QR" hint="Es un código firmado que otra persona puede comprobar. Sirve para lotes, voluntarios o accesos temporales.">
          <Fields two>
            <SelectField
              label="Para qué es"
              hint={`${selectedPreset.note}${selectedPreset.phase2 ? ' No lo pongas en enlaces públicos.' : ''}`}
              value={ability}
              onChange={(e) => {
                const next = e.target.value as UcanAbility;
                setAbility(next);
                const preset = DOMAIN_PRESETS.find((p) => p.id === next);
                if (preset) setResourceWith(preset.resourceExample);
              }}
            >
              {DOMAIN_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </SelectField>
            <TextField label="Horas que dura" type="number" min={0.25} max={2160} step="any" value={ttlHours} onChange={(e) => setTtlHours(e.target.value)} />
            <TextField label="Código de lo que autoriza" hint="Nunca escribas cédula, nombre ni teléfono." value={resourceWith} onChange={(e) => setResourceWith(e.target.value)} />
            <TextField label="Nota corta (opcional)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <div className="adm-wide">
              <More summary="Darlo a un teléfono concreto o derivarlo de otro permiso">
                <p>Cada teléfono puede tener su propia identidad. La clave privada se muestra una sola vez y no se guarda en el servidor.</p>
                <div><Button variant="quiet" busy={busy} onClick={() => !busy && handleGeneratePrincipal()}>Crear identidad para un teléfono</Button></div>
                {newPrincipal && (
                  <Facts items={[['Identidad', <code key="d">{newPrincipal.did}</code>], ['Clave privada', <code key="s">{newPrincipal.private_seed_b64url_once}</code>]]} />
                )}
                <TextField label="Identidad que lo recibe (did:key)" hint="Vacío: este servidor." value={audienceDid} onChange={(e) => setAudienceDid(e.target.value)} />
                <TextAreaField label="Permiso de origen (ucan1)" hint="Pégalo para dar solo una parte de ese permiso." rows={3} value={parentToken} onChange={(e) => setParentToken(e.target.value)} />
                <TextField label="Clave privada de quien lo deriva" hint="Solo si no es este servidor." type="password" autoComplete="off" value={issuerSeed} onChange={(e) => setIssuerSeed(e.target.value)} />
              </More>
            </div>
            <div className="adm-wide"><Button busy={busy} onClick={() => !busy && handleIssue()}>Crear permiso</Button></div>
          </Fields>

          {issuedToken && issuedMeta && (
            <div className="adm-fields">
              <h3 className="pub-item__title">Permiso listo</h3>
              <img
                src={`/api/v1/ucan/qr.svg?token=${encodeURIComponent(issuedToken)}`}
                alt="Código QR del permiso"
                style={{ width: '15rem', aspectRatio: 1, background: '#fff', padding: '0.75rem', borderRadius: 'var(--pub-r-control)' }}
              />
              <Actions>
                <Button variant="quiet" icon={Copy} onClick={() => copyText(issuedToken, 'Permiso copiado.')}>Copiar permiso</Button>
                <Button variant="quiet" onClick={() => setTab('verify')}>Comprobarlo</Button>
              </Actions>
              <More summary="Ver el código completo">
                <pre className={PRE} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{issuedToken}</pre>
                <Facts items={[['Número', issuedMeta.nnc], ['Tamaño', `${issuedMeta.bytes} bytes`], ['Huella (SHA-256)', <code key="h">{issuedMeta.sha256}</code>]]} />
              </More>
            </div>
          )}
        </Section>
      )}

      {tab === 'verify' && (
        <>
          <Section title="Comprobar un permiso" hint="Pega el código para saber si es auténtico, si venció o si fue anulado.">
            <Fields>
              <TextAreaField label="Permiso (empieza con ucan1)" rows={4} value={verifyInput} onChange={(e) => setVerifyInput(e.target.value)} />
              <SelectField label="Debe servir para (opcional)" value={verifyReqCan} onChange={(e) => setVerifyReqCan(e.target.value)}>
                <option value="">Cualquier uso</option>
                {DOMAIN_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </SelectField>
              <div><Button busy={busy || !verifyInput.trim()} onClick={() => !busy && verifyInput.trim() && handleVerify()}>Comprobar</Button></div>
            </Fields>

            {verifyResult && (
              <div className="adm-fields" role="status">
                <Status tone={verifyResult.valid ? 'success' : 'danger'}>
                  {verifyResult.valid ? 'Es válido' : `No es válido: ${verifyResult.error}`}
                </Status>
                <Facts
                  items={[
                    ['Permite', verifyResult.resolved_capabilities.map((c) => `${c.can} sobre ${c.with}`).join('; ')],
                    ['Vence (hora de Ecuador)', verifyResult.expires_at_ec],
                    ['Veces que se derivó', verifyResult.chain_depth],
                    ['Tamaño', `${verifyResult.token_bytes} bytes`],
                  ]}
                />
                {verifyResult.phase2_isolated && <p><strong>Es de una persona o mascota buscada.</strong> No lo publiques ni lo pongas en enlaces abiertos.</p>}
                {verifyResult.payload?.nnc && (
                  <More summary="Anular este permiso">
                    <TextField label="Motivo" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} />
                    <div><Button variant="quiet" busy={busy} onClick={() => !busy && handleRevoke(verifyResult.payload!.nnc)}>Anular permiso</Button></div>
                  </More>
                )}
              </div>
            )}
          </Section>

          <Section title="Permisos anulados" hint="Se guardan también en este equipo para consultarlos sin señal.">
            {revocations.length === 0 ? (
              <Empty title="Ninguno" />
            ) : (
              <List label="Permisos anulados">
                {revocations.map((r) => (
                  <Row key={r.nnc} title={r.reason} meta={`${r.revoked_at.slice(0, 16).replace('T', ' ')} UTC, por ${r.actor_role}. Número ${r.nnc}`} />
                ))}
              </List>
            )}
          </Section>
        </>
      )}

      {tab === 'mesh' && (
        <>
          <Section title="Sacar un paquete" hint="Un archivo firmado con los permisos anulados y un resumen. Pásalo por USB, Wi-Fi o chat. Los datos de personas y mascotas buscadas van sin nombres.">
            <Actions>
              <Button busy={busy} onClick={() => !busy && handleExportBundle()}>Crear paquete</Button>
              {bundleJson && <Button variant="quiet" icon={Download} onClick={handleDownloadBundle}>Descargar archivo</Button>}
              {bundleJson && <Button variant="quiet" icon={Copy} onClick={() => copyText(bundleJson, 'Paquete copiado.')}>Copiar</Button>}
            </Actions>
            {bundleJson && <More summary="Ver contenido"><pre className={PRE} style={{ maxHeight: '24rem' }}>{bundleJson}</pre></More>}
          </Section>
          <Section title="Recibir un paquete" hint="Primero se comprueba la firma. Lo que ya tienes no se duplica.">
            <Fields>
              <TextAreaField label="Contenido del paquete" rows={5} value={importJson} onChange={(e) => setImportJson(e.target.value)} />
              <div><Button variant="quiet" busy={busy || !importJson.trim()} onClick={() => !busy && importJson.trim() && handleImportBundle()}>Comprobar y recibir</Button></div>
            </Fields>
          </Section>
          <More summary="Datos de este servidor">
            {node && (
              <Facts
                items={[
                  ['Identidad', <code key="d">{node.did}</code>],
                  ['Permisos creados', node.issued_count],
                  ['Permisos anulados', node.active_revocations],
                  ['Clave', node.key_persistence === 'env_derived' ? 'Fija, tomada de la configuración' : 'Temporal: cambia al reiniciar'],
                ]}
              />
            )}
            {recentIssued.length > 0 && (
              <DataTable
                label="Últimos permisos creados"
                rows={recentIssued.slice(0, 5)}
                rowKey={(s) => s.nnc}
                columns={[
                  { head: 'Número', cell: (s) => s.nnc },
                  { head: 'Uso', cell: (s) => DOMAIN_PRESETS.find((p) => p.id === s.att[0]?.can)?.label ?? s.att[0]?.can },
                  { head: 'Tamaño', cell: (s) => `${s.token_bytes} bytes` },
                ]}
              />
            )}
          </More>
        </>
      )}

      {tab === 'redir' && (
        <>
          <Section title="Crear un enlace corto con QR" hint="Para centros, lotes y fuentes públicas. Los casos de personas y mascotas buscadas están bloqueados.">
            <Fields two>
              <SelectField label="A qué lleva" value={linkKind} onChange={(e) => handleKindChange(e.target.value as typeof linkKind)}>
                <option value="center">Un centro verificado</option>
                <option value="donation_lot">Un lote de donación</option>
                <option value="source_verification">Una fuente</option>
              </SelectField>
              <TextField label="Código del centro, lote o fuente" value={linkTargetKey} onChange={(e) => setLinkTargetKey(e.target.value)} />
              <TextField label="Nombre visible" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />
              <TextField label="Final del enlace" value={linkSlug} onChange={(e) => setLinkSlug(e.target.value)} />
              <div className="adm-wide">
                <TextField label="Página que abre" value={linkPath} onChange={(e) => setLinkPath(e.target.value)} />
              </div>
              <div className="adm-wide"><Button busy={busy} onClick={() => !busy && handleCreateCustomLink()}>Crear enlace y QR</Button></div>
            </Fields>
            {createdLink && (
              <div className="adm-fields">
                <img
                  src={svgToDataUrl(createdLink.qr_svg)}
                  alt="Código QR del enlace"
                  style={{ width: '13rem', aspectRatio: 1, background: '#fff', padding: '0.5rem', borderRadius: 'var(--pub-r-control)' }}
                />
                <Facts
                  items={[
                    ['Enlace', createdLink.display_url],
                    ['Respaldo en este sitio', createdLink.internal_url],
                    ['Lo atiende', createdLink.source === 'external_redir_page' ? 'redir.page' : 'Este servidor'],
                  ]}
                />
                <div><Button variant="quiet" icon={Copy} onClick={() => copyText(createdLink.display_url, 'Enlace copiado.')}>Copiar enlace</Button></div>
              </div>
            )}
          </Section>

          <More summary="Usar un dominio propio">
            <Facts
              items={[
                ['Servicio', redirStatus?.mode === 'external_api' ? 'redir.page conectado' : 'Enlaces de este servidor (/r/)'],
                ['Dominio actual', redirStatus?.branded_domain || 'Sin configurar (REDIR_BRANDED_DOMAIN)'],
                ['Destino DNS (CNAME)', <code key="c">{redirStatus?.dns_cname_target || 'cname.redir.page'}</code>],
              ]}
            />
            <Fields>
              <TextField label="Subdominio" hint="Por ejemplo: qr.ayudaecuador.online" value={domainInput} onChange={(e) => setDomainInput(e.target.value)} />
              <div><Button variant="quiet" busy={busy} onClick={() => !busy && handleBrandedDomain()}>Validar y registrar</Button></div>
            </Fields>
            {domainResult && (
              <Facts
                items={[
                  ['Tipo de registro', domainResult.dns_instructions.type],
                  ['Host', <code key="h">{domainResult.dns_instructions.host}</code>],
                  ['Valor', <code key="v">{domainResult.dns_instructions.value}</code>],
                  ['Nota', domainResult.dns_instructions.note],
                ]}
              />
            )}
          </More>
        </>
      )}
    </Page>
  );
}
