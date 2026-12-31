import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { TacticalRoleId } from '../data/tacticalCatalog';
import { curatorAuthHeaders, readCuratorSession } from '../lib/curatorSession';
import { formatStamp } from '../lib/situation';
import { DONATION_GOODS, ECUADOR_PROVINCES, NEED_CATEGORIES, NEED_CATEGORY_LABEL, type OfficialBulletinItem, type PreviewCenter, type PreviewNeed } from '../types/sitedeck';
import CenterHelpForm from './CenterHelpForm';
import { CENTER_STATUS, ORGANIZERS, URGENCY_WORDS } from './centerWords';
import RegisterCenter from './RegisterCenter';
import {
  Actions, Button, Check, Choices, Empty, Facts, Fields, List, LoadError, More, Notice, OutLink, Page, Row, Section, SelectField, Skeleton, Status,
  TextAreaField, TextField,
} from './ui/admin';

interface CenterRequest {
  id: string;
  code: string;
  name: string;
  status: string;
  ruc_masked: string;
  province: string;
  canton: string;
  address_line: string;
  latitude: number;
  longitude: number;
  representative_display: string;
  created_at: string;
  center?: { entity_type: keyof typeof ORGANIZERS; operating_hours: string; accepted_types: PreviewNeed['category'][]; evidence_note: string; id_check: { valid: boolean; reason: string } };
}
interface Manager { account: string; name: string; centers: string[] }
type View = 'cola' | 'registrar' | 'centro' | 'avisos';

const REVIEWERS: TacticalRoleId[] = ['super_admin', 'coordinator', 'official_media'];
const ADMINS: TacticalRoleId[] = ['super_admin', 'coordinator'];

/** Devuelve la respuesta o lanza un error que ya se puede mostrar. */
async function send(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: curatorAuthHeaders({ 'Content-Type': 'application/json' }),
    ...(body !== undefined && { body: JSON.stringify(body) }),
  }).catch(() => { throw new Error('No hay conexión. El cambio no se guardó.'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'No se pudo guardar. Vuelve a intentarlo.');
  return data;
}

export default function OperationalWorkflowsDeck({ activeRole, centers, onChanged, helpCenter }: {
  helpCenter?: string;
  activeRole: TacticalRoleId;
  centers: PreviewCenter[];
  /** Algo cambió en el servidor: hay que volver a pedir los centros. */
  onChanged: () => void;
}) {
  const reviews = REVIEWERS.includes(activeRole);
  const assigns = ADMINS.includes(activeRole);
  const isManager = activeRole === 'center_admin';
  const [view, setView] = useState<View>(isManager || (reviews && helpCenter) ? 'centro' : reviews ? 'cola' : 'registrar');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [requests, setRequests] = useState<CenterRequest[] | null>(null);
  const [bulletins, setBulletins] = useState<OfficialBulletinItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [b, r] = await Promise.all([
        send('GET', '/api/public/bulletins'),
        reviews ? send('GET', '/api/v1/governance/entities') : null,
      ]);
      setBulletins(b.bulletins);
      if (r) setRequests((r.entities as CenterRequest[]).filter((e) => e.center && ['pendiente', 'en_revision'].includes(e.status)));
    } catch {
      setFailed(true);
    }
  }, [reviews]);
  useEffect(() => void load(), [load]);

  /** Todo cambio pasa por aquí: se avisa si se guardó o no. */
  const run = async (work: () => Promise<unknown>, done: string) => {
    if (busy) return false;
    setBusy(true);
    setNote(null);
    try {
      await work();
      setNote({ ok: true, text: done });
      return true;
    } catch (err) {
      setNote({ ok: false, text: (err as Error).message });
      return false;
    } finally {
      setBusy(false);
      void load();
      onChanged();
    }
  };

  const views: { id: View; label: string }[] = [
    ...(reviews ? [{ id: 'cola' as const, label: `Por aprobar${requests ? ` (${requests.length})` : ''}` }] : []),
    ...(reviews || isManager ? [{ id: 'centro' as const, label: isManager ? 'Mi centro' : 'Actualizar un centro' }] : []),
    { id: 'registrar', label: 'Registrar un centro' },
    { id: 'avisos', label: `Avisos${bulletins ? ` (${bulletins.length})` : ''}` },
  ];

  return (
    <Page>
      <Section>
        <Choices label="Qué quieres hacer" options={views} value={view} onChange={(next) => { setView(next); setNote(null); }} />
        {note && <Notice tone={note.ok ? 'success' : 'danger'} title={note.text} live={note.ok ? 'status' : 'alert'} />}
        {failed && (view === 'cola' || view === 'avisos') && <LoadError what="la lista" onRetry={() => void load()} />}
      </Section>

      {view === 'cola' && !failed && (!requests ? <Skeleton rows={3} /> : requests.length === 0 ? (
        <Empty title="No hay solicitudes por aprobar" />
      ) : (
        <List label="Solicitudes por aprobar">
          {requests.map((req) => <RequestRow key={req.id} req={req} open={requests.length === 1} seesContact={assigns} busy={busy} run={run} />)}
        </List>
      ))}

      {view === 'registrar' && <RegisterCenter onSent={() => { void load(); }} />}

      {view === 'centro' && <CenterEditor initialSlug={helpCenter} centers={centers} isManager={isManager} assigns={assigns} busy={busy} run={run} />}

      {view === 'avisos' && !failed && (
        <>
          {!bulletins ? <Skeleton rows={2} /> : bulletins.length === 0 ? <Empty title="No hay avisos publicados" /> : (
            <List label="Avisos">
              {bulletins.map((b) => (
                <Row
                  key={b.id}
                  title={b.title}
                  meta={`${b.scope_label}. ${b.organization}. ${formatStamp(b.published_at)}`}
                  aside={<Status tone={b.severity === 'urgente' ? 'danger' : b.severity === 'alerta' ? 'warn' : 'info'}>{b.severity === 'urgente' ? 'Urgente' : b.severity === 'alerta' ? 'Alerta' : 'Informativo'}</Status>}
                >
                  <p className="pub-prose">{b.body}</p>
                  {reviews && <Actions><Button variant="quiet" compact busy={busy} onClick={() => void run(() => send('POST', `/api/v1/bulletins/${b.id}/withdraw`), 'Aviso retirado. Ya no se ve en público.')}>Retirar</Button></Actions>}
                </Row>
              ))}
            </List>
          )}
          {reviews && <BulletinForm busy={busy} run={run} />}
        </>
      )}

      <More summary="Datos abiertos de los centros">
        <Actions>
          <OutLink href="/api/public/centers">JSON</OutLink>
          <OutLink href="/api/public/centers/help">Dónde hay ayuda (JSON)</OutLink>
          <OutLink href="/api/v1/public/centers.geojson">GeoJSON</OutLink>
          <OutLink href="/api/v1/public/centers.lnd">.lnd</OutLink>
          <OutLink href="/api/v1/openapi.json">OpenAPI</OutLink>
        </Actions>
      </More>
    </Page>
  );
}

type Run = (work: () => Promise<unknown>, done: string) => Promise<boolean>;

function RequestRow({ req, open, seesContact, busy, run }: { req: CenterRequest; open: boolean; seesContact: boolean; busy: boolean; run: Run }) {
  const [contact, setContact] = useState('');
  const [opinion, setOpinion] = useState('');
  const [asking, setAsking] = useState(false);
  const details = req.center!;
  // Al aprobarlo sale primero en las listas, como institución pública
  const isPublicBody = ['municipio', 'universidad'].includes(details.entity_type);

  const review = (status: 'verificado' | 'rechazado', done: string) =>
    void run(() => send('PATCH', `/api/v1/governance/entities/${req.id}/status`, { status }), done);
  const showContact = async () => {
    try {
      const { representative, contact: value } = await send('POST', `/api/v1/governance/entities/${req.id}/contact`);
      setContact(`${representative}: ${value}`);
    } catch (err) {
      setContact((err as Error).message);
    }
  };
  const askAi = async () => {
    setAsking(true);
    try {
      const { result } = await send('POST', '/api/ai/triage-entity', { ...req, ...details, id_valid: details.id_check.valid, evidence_text: details.evidence_note });
      setOpinion(`${result.geo_coherence} ${result.audit_note_draft}`);
    } catch (err) {
      setOpinion((err as Error).message);
    } finally {
      setAsking(false);
    }
  };

  return (
    <Row title={req.name} meta={`${req.address_line}. ${req.canton}, ${req.province}`} aside={formatStamp(req.created_at)} defaultOpen={open}>
      <Facts
        items={[
          ['Dice ser', <>{ORGANIZERS[details.entity_type]} {isPublicBody && <Status tone="warn">Compruébalo</Status>}</>],
          ['Responsable', req.representative_display],
          ['Contacto', contact || (seesContact && <button type="button" className="pub-link" onClick={() => void showContact()}>Ver el contacto</button>)],
          ['RUC o cédula', <>{req.ruc_masked} <Status tone={details.id_check.valid ? 'success' : 'danger'}>{details.id_check.valid ? 'Número válido' : 'Número no válido'}</Status></>],
          ['Horario', details.operating_hours],
          ['Recibe', details.accepted_types.map((t) => NEED_CATEGORY_LABEL[t]).join(', ')],
          ['Respaldo', details.evidence_note || 'No escribió ninguno'],
          ['Opinión de la IA', opinion],
          ['Código', req.code],
        ]}
      />
      {isPublicBody && <p className="font-bold">Dice ser una institución pública. Llama al número oficial de la institución, no solo al que dejó aquí.</p>}
      <p className="pub-hint">Antes de aprobar, llama y comprueba que el punto del mapa es correcto. Al aprobar, el centro sale en público.</p>
      <Actions>
        <Button busy={busy} onClick={() => review('verificado', `Aprobaste ${req.name}. Ya sale en el mapa.`)}>Aprobar</Button>
        <Button variant="quiet" busy={busy} onClick={() => review('rechazado', `Rechazaste ${req.name}. La solicitud queda guardada.`)}>Rechazar</Button>
        <OutLink href={`https://www.google.com/maps/search/?api=1&query=${req.latitude},${req.longitude}`}>Ver el punto en el mapa</OutLink>
        <button type="button" className="pub-link" disabled={asking} onClick={() => void askAi()}>{asking ? 'Revisando…' : 'Pedir opinión a la IA'}</button>
      </Actions>
    </Row>
  );
}

function AcceptsForm({ center, busy, save }: { center: PreviewCenter; busy: boolean; save: (types: PreviewNeed['category'][]) => void }) {
  const [types, setTypes] = useState(center.accepted_types);
  const same = types.length === center.accepted_types.length && types.every((t) => center.accepted_types.includes(t));
  return (
    <Section title="Qué recibe" hint="Marca solo lo que el centro puede guardar y entregar. Se ve en «Quiero donar».">
      <fieldset className="pub-field">
        <legend className="pub-sr">Qué recibe el centro</legend>
        {NEED_CATEGORIES.filter((c) => DONATION_GOODS.includes(c.id) || center.accepted_types.includes(c.id)).map((c) => (
          <Check key={c.id} label={c.label} checked={types.includes(c.id)} onChange={(e) => {
            const on = e.target.checked;
            setTypes((prev) => (on ? [...prev, c.id] : prev.filter((id) => id !== c.id)));
          }} />
        ))}
      </fieldset>
      {types.length === 0 && <p role="status">Marca al menos una. Si ya no recibe nada, cambia el estado a «Lleno».</p>}
      <Actions><Button busy={busy} disabled={same || !types.length} onClick={() => save(types)}>Guardar lo que recibe</Button></Actions>
    </Section>
  );
}

function CenterEditor({ initialSlug, centers, isManager, assigns, busy, run }: { initialSlug?: string; centers: PreviewCenter[]; isManager: boolean; assigns: boolean; busy: boolean; run: Run }) {
  const [mine, setMine] = useState<string[] | null>(null);
  const [managers, setManagers] = useState<Manager[]>([]);
  const [slug, setSlug] = useState(initialSlug ?? '');
  const [item, setItem] = useState('');
  const [quantity, setQuantity] = useState('');
  const [category, setCategory] = useState<PreviewNeed['category']>('agua');
  const [urgency, setUrgency] = useState<PreviewNeed['urgency']>('alta');
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const [aiNote, setAiNote] = useState('');
  const [found, setFound] = useState<PreviewNeed[]>([]);

  useEffect(() => {
    if (isManager) void readCuratorSession().then((s) => setMine(s.centers ?? []));
    if (assigns) void send('GET', '/api/v1/center-managers').then((d) => setManagers(d.managers), () => {});
  }, [isManager, assigns]);

  if (isManager && !mine) return <Skeleton rows={3} />;
  const options = isManager ? centers.filter((c) => mine!.includes(c.slug)) : centers;
  const center = slug ? options.find((c) => c.slug === slug) : options[0];
  if (slug && !center) return <Empty title="No encontramos este centro en tu lista"><Button variant="quiet" onClick={() => setSlug('')}>Ver mis centros</Button></Empty>;
  if (!center) return <Empty title="Todavía no tienes un centro asignado">Pide a coordinación que te asigne tu centro. Después vuelve a abrir esta página.</Empty>;

  const patch = (body: object) => send('PATCH', `/api/v1/centers/${encodeURIComponent(center.slug)}`, body);
  const openNeeds = center.needs.filter((n) => n.urgency !== 'cubierta');

  const addOne = async (e: FormEvent) => {
    e.preventDefault();
    const need = { category, item_name: item, quantity_needed: quantity, urgency };
    if (await run(() => patch({ add_needs: [need] }), `Publicado: ${center.name} necesita ${item.trim()}.`)) {
      setItem('');
      setQuantity('');
    }
  };
  const readMessage = async () => {
    setReading(true);
    setAiNote('');
    try {
      const { result } = await send('POST', '/api/ai/extract-needs', { rawText: message });
      const needs = ((result?.needs ?? []) as PreviewNeed[]).filter((n) => n.item_name && NEED_CATEGORY_LABEL[n.category] && n.urgency !== 'cubierta').slice(0, 30);
      setFound(needs);
      if (!needs.length) setAiNote('La IA no encontró pedidos en ese mensaje.');
    } catch (err) {
      setAiNote((err as Error).message);
    } finally {
      setReading(false);
    }
  };

  return (
    <>
      <Section>
        <Fields>
          {options.length > 1
            ? <SelectField label="Centro" value={center.slug} onChange={(e) => { setSlug(e.target.value); setFound([]); setAiNote(''); }}>{options.map((c) => <option key={c.slug} value={c.slug}>{c.name} ({c.canton})</option>)}</SelectField>
            : <h2 className="pub-h2">{center.name}</h2>}
          <div className="pub-field">
            <p className="pub-label">Cómo está ahora</p>
            <Choices
              label="Estado del centro"
              options={(['activo', 'saturado', 'cerrado_temporal'] as const).map((id) => ({ id, label: CENTER_STATUS[id][0] }))}
              value={(center.confirmation_basis === 'centro_o_equipo' ? center.operational_status : '') as 'activo'}
              onChange={(next) => void run(() => patch({ operational_status: next }), `Guardado: ${CENTER_STATUS[next][0].toLowerCase()}.`)}
            />
            {(center.confirmation_basis !== 'centro_o_equipo' || center.confirmation_status === 'por_confirmar') && <p className="pub-soft">Por confirmar: elige cómo está hoy.</p>}
          </div>
        </Fields>
      </Section>

      <Section title="Lo que necesita" hint="Se ve en la página principal. Marca lo que ya se cubrió para que la gente no lleve de más.">
        {openNeeds.length === 0 ? <p>No hay pedidos abiertos.</p> : (
          <List label="Pedidos abiertos">
            {openNeeds.map((n) => (
              <Row key={`${n.category}-${n.item_name}`} title={n.item_name} meta={`${n.quantity_needed}. ${URGENCY_WORDS[n.urgency]}`} defaultOpen>
                <Actions><Button variant="quiet" compact busy={busy} onClick={() => void run(() => patch({ cover_need: { category: n.category, item_name: n.item_name } }), `Marcado como cubierto: ${n.item_name}.`)}>Ya está cubierto</Button></Actions>
              </Row>
            ))}
          </List>
        )}
      </Section>

      <Section title="Pedir algo">
        <form onSubmit={(e) => void addOne(e)}>
          <Fields two>
            <TextField label="Qué hace falta" required minLength={2} maxLength={120} value={item} onChange={(e) => setItem(e.target.value)} />
            <TextField label="Cuánto" placeholder="50 botellones" maxLength={80} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            <SelectField label="Tipo" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              {NEED_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </SelectField>
            <SelectField label="Urgencia" value={urgency} onChange={(e) => setUrgency(e.target.value as typeof urgency)}>
              <option value="critica">Muy urgente</option>
              <option value="alta">Urgente</option>
              <option value="media">Hace falta</option>
            </SelectField>
            <div className="adm-wide"><Button type="submit" busy={busy}>Publicar pedido</Button></div>
          </Fields>
        </form>
        <More summary="Leer un mensaje de WhatsApp o radio con la IA">
          <Fields>
            <TextAreaField label="Mensaje" hint="La IA propone la lista. No se publica nada hasta que tú la confirmes. No pegues nombres ni teléfonos." value={message} onChange={(e) => setMessage(e.target.value)} />
            <div><Button variant="quiet" busy={reading} onClick={() => !reading && message.trim() && void readMessage()}>{reading ? 'Leyendo…' : 'Leer mensaje'}</Button></div>
            {aiNote && <p role="status">{aiNote}</p>}
            {found.length > 0 && (
              <>
                <ul className="pub-bullets">{found.map((n, i) => <li key={i}>{n.item_name}: {n.quantity_needed} ({URGENCY_WORDS[n.urgency]})</li>)}</ul>
                <Actions>
                  <Button busy={busy} onClick={() => void run(() => patch({ add_needs: found }), 'Pedidos publicados.').then((ok) => { if (ok) { setFound([]); setMessage(''); } })}>Publicar estos pedidos</Button>
                  <Button variant="quiet" onClick={() => setFound([])}>Descartar</Button>
                </Actions>
              </>
            )}
          </Fields>
        </More>
      </Section>

      <AcceptsForm key={`${center.slug} ${center.accepted_types.join()}`} center={center} busy={busy}
        save={(accepted_types) => void run(() => patch({ accepted_types }), 'Guardado: ya se ve en público lo que recibe.')} />

      <CenterHelpForm key={center.slug} busy={busy} closed={center.operational_status === 'cerrado_temporal'}
        load={() => send('GET', `/api/v1/centers/${encodeURIComponent(center.slug)}/help`).then((d) => d.help)}
        save={(gives, done) => run(() => patch({ gives }), done)} />

      {assigns && (
        <Section title="Quién lo gestiona" hint="Un gestor solo puede cambiar los centros que le asignes, y recibir sus donaciones.">
          {managers.length === 0 ? <p>Todavía no ha entrado ningún gestor. Cuando entre por primera vez, su nombre sale aquí.</p> : managers.map((m) => (
            <Check
              key={m.account}
              label={managers.some((o) => o !== m && o.name.trim().toLowerCase() === m.name.trim().toLowerCase()) ? `${m.name} (cuenta ${m.account.slice(-6)}: hay otra con el mismo nombre)` : m.name}
              checked={m.centers.includes(center.slug)}
              disabled={busy}
              onChange={(e) => {
                const assigned = e.target.checked;
                void run(
                  async () => setManagers((await send('PUT', `/api/v1/centers/${encodeURIComponent(center.slug)}/managers`, { account: m.account, assigned })).managers),
                  assigned ? `${m.name} ya puede gestionar este centro.` : `${m.name} ya no gestiona este centro.`,
                );
              }}
            />
          ))}
        </Section>
      )}
    </>
  );
}

function BulletinForm({ busy, run }: { busy: boolean; run: Run }) {
  const [tier, setTier] = useState<OfficialBulletinItem['media_tier']>('provincial');
  const [province, setProvince] = useState('');
  const [canton, setCanton] = useState('');
  const [organization, setOrganization] = useState('');
  const [severity, setSeverity] = useState<OfficialBulletinItem['severity']>('alerta');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const publish = async (e: FormEvent) => {
    e.preventDefault();
    const scope_label = tier === 'cantonal' ? `${canton.trim()}, ${province}` : province;
    if (await run(() => send('POST', '/api/v1/bulletins', { title, body, media_tier: tier, scope_label, severity, organization }), 'Aviso publicado. Ya se ve en la página principal.')) {
      setTitle('');
      setBody('');
    }
  };

  return (
    <Section title="Escribir un aviso" hint="Sale en las alertas de la página principal hasta que lo retires.">
      <form onSubmit={(e) => void publish(e)}>
        <Fields two>
          <div className="adm-wide"><TextField label="Título" required minLength={5} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="adm-wide"><TextAreaField label="Mensaje" required minLength={10} maxLength={1500} value={body} onChange={(e) => setBody(e.target.value)} /></div>
          <SelectField label="Para quién" value={tier} onChange={(e) => setTier(e.target.value as typeof tier)}>
            <option value="nacional">Todo Ecuador</option>
            <option value="provincial">Una provincia</option>
            <option value="cantonal">Un cantón</option>
          </SelectField>
          {tier !== 'nacional' && (
            <SelectField label="Provincia" required value={province} onChange={(e) => setProvince(e.target.value)}>
              <option value="">Elige una</option>
              {ECUADOR_PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
            </SelectField>
          )}
          {tier === 'cantonal' && <TextField label="Cantón" required value={canton} onChange={(e) => setCanton(e.target.value)} />}
          <SelectField label="Importancia" value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
            <option value="informativo">Informativo</option>
            <option value="alerta">Alerta</option>
            <option value="urgente">Urgente</option>
          </SelectField>
          <TextField label="Quién lo firma" placeholder="Equipo de Ayuda Ecuador" maxLength={100} value={organization} onChange={(e) => setOrganization(e.target.value)} />
          <div className="adm-wide"><Button type="submit" busy={busy}>Publicar aviso</Button></div>
        </Fields>
      </form>
    </Section>
  );
}
