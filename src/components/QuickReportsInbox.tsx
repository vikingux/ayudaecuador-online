import { useCallback, useEffect, useRef, useState } from 'react';
import { MapPin, Phone } from 'lucide-react';
import { curatorAuthHeaders } from '../lib/curatorSession';
import { Actions, Button, Choices, Empty, Facts, List, LoadError, Row, Section, SelectField, Skeleton, Status, type Tone } from './ui/admin';
import { HELP_ARRIVED, HELP_CHANGED } from './HelpAlerts';
import { UnreadableNotice } from './RightsInbox';
import { locate, type Located } from '../public/boundaries';
import { MISSING_HELP, needsDeliveryReview, topicLabel, type QuickReport, type QuickReportStatus } from '../types/quickReports';

const API = '/api/v1/quick-reports';
const PAGE = 20;
const STATUS_LABEL: Record<QuickReportStatus, string> = {
  nuevo: 'Nuevo',
  en_atencion: 'En atención',
  resuelto: 'Resuelto',
};
const STATUSES = Object.keys(STATUS_LABEL) as QuickReportStatus[];

const ACTION_LABEL: Record<NonNullable<QuickReport['history']>[number]['action'], string> = {
  ...STATUS_LABEL, archivado: 'Archivado', recuperado: 'Recuperado', a_revision: 'Pasado a revisión pública', completado: 'Se completó con el texto y las fotos',
  completado_sin_fotos: 'Llegó el texto completo, pero no las fotos',
  recibio_todo: 'Recibió todo', recibio_parte: 'Recibió una parte', sigue_esperando: 'Sigue esperando',
};

const when = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

const STATUS_TONE: Record<QuickReportStatus, Tone> = { nuevo: 'danger', en_atencion: 'warn', resuelto: 'success' };

async function call(path: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  let res: Response;
  try {
    res = await fetch(API + path, {
      method: init.method,
      headers: curatorAuthHeaders(init.body ? { 'Content-Type': 'application/json' } : undefined),
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new Error('No hay conexión. Intenta otra vez.');
  }
  const body = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) throw new Error('Tu sesión ya no permite ver estos reportes. Entra de nuevo.');
  if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : 'No se pudo completar la acción.');
  return body;
}

/** Qué falta de un pedido que trajo otra persona, y si todavía puede llegar. */
function relayNote({ photos, cut, lost }: NonNullable<QuickReport['relayed']>): string {
  const missing = [photos > 0 && (photos === 1 ? 'Falta 1 foto' : `Faltan ${photos} fotos`), cut && 'el texto está recortado'].filter(Boolean).join(' y ');
  if (!missing) return '';
  if (!lost) return `${missing}: se completará si el teléfono original recupera la señal.`;
  return photos === 1 ? `${missing}: llegó, pero no se pudo guardar. Pídela al llamar.` : `${missing}: llegaron, pero no se pudieron guardar. Pídelas al llamar.`;
}

/** La foto es privada: se pide con la credencial y se olvida al salir. */
function PrivatePhoto({ id, index }: { id: string; index: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    fetch(`${API}/${id}/photos/${index}`, { headers: curatorAuthHeaders() })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error())))
      .then((blob) => {
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, index]);

  const box = 'w-24 h-24 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)]';
  if (failed) return <span className={`${box} p-2 text-sm text-[var(--pub-ink-2)]`}>No se pudo cargar la foto {index + 1}</span>;
  if (!url) return <span className={box} role="status" aria-label={`Cargando foto ${index + 1}`} />;
  return (
    <a href={url} target="_blank" rel="noreferrer" title="Abrir en grande">
      <img src={url} alt={`Foto ${index + 1} del reporte ${id}`} className={`${box} object-cover`} />
    </a>
  );
}

const pointKey = (r: QuickReport) => (r.latitude === null || r.longitude === null ? null : `${r.latitude},${r.longitude}`);
const cantonOf = (place: Located | null | undefined) => (place ? `${place.canton.replace(/^Cantón /, '')}, ${place.province}` : '');

/** Cantón de cada pedido con ubicación. Sale de este navegador: no se guarda ni se envía. Lo que falla se reintenta al actualizar. */
function usePlaces(reports: QuickReport[] | null) {
  const [places, setPlaces] = useState<ReadonlyMap<string, Located | null>>(new Map());
  const known = useRef(places);
  useEffect(() => {
    let alive = true;
    const missing = new Map<string, { lat: number; lng: number }>();
    for (const r of reports ?? []) {
      const key = pointKey(r);
      if (key && !known.current.has(key)) missing.set(key, { lat: r.latitude!, lng: r.longitude! });
    }
    if (!missing.size) return;
    void Promise.all([...missing].map(([key, at]) => locate(at).then((place) => [key, place] as const, () => null))).then((found) => {
      if (!alive) return;
      known.current = new Map([...known.current, ...found.filter((f) => f !== null)]);
      setPlaces(known.current);
    });
    return () => {
      alive = false;
    };
  }, [reports]);
  return (r: QuickReport) => places.get(pointKey(r) ?? '');
}

function ReportItem({
  report: r, place, onChange, onDeleted, defaultOpen, canErase,
}: { report: QuickReport; place: Located | null | undefined; canErase: boolean; defaultOpen?: boolean; onChange: (r: QuickReport) => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      return;
    }
    setBusy(false);
  };

  const hasPoint = r.latitude !== null && r.longitude !== null;
  const where = [r.place, r.province].filter(Boolean).join(', ');
  const mapQuery = hasPoint ? `${r.latitude},${r.longitude}` : `${where}, Ecuador`;

  const setStatus = (status: QuickReportStatus) => {
    if (!busy && r.status !== status) void run(async () => onChange((await call(`/${r.id}`, { method: 'PATCH', body: { status } })).report));
  };

  return (
    <Row
      title={topicLabel(r.kind, r.topic)}
      meta={`${r.kind === 'ayuda' ? 'Pide ayuda' : 'Reporta'} · ${(!r.place && cantonOf(place)) || where || 'Ubicación del teléfono'} · ${when.format(new Date(r.created_at))}${r.written_at ? `, escrito el ${when.format(new Date(r.written_at))}` : ''}`}
      aside={needsDeliveryReview(r) ? <Status tone="warn">Revisar entrega</Status> : <Status tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Status>}
      defaultOpen={defaultOpen}
    >
      {r.written_at && <p className="pub-hint">Se escribió el {when.format(new Date(r.written_at))}, sin señal. Llegó después: confirma si todavía hace falta.</p>}
      {r.relayed && <p className="pub-hint">Lo trajo otra persona en su teléfono. {relayNote(r.relayed)}</p>}
      {place && r.province && place.province !== r.province && (
        <p className="pub-hint">Escribió {r.province}, pero el punto del mapa cae en {place.province}. Confirma el lugar al llamar.</p>
      )}
      {r.delivery && (
        <div className="pub-stack">
          <p><strong>Quien pidió ayuda dice que {ACTION_LABEL[r.delivery.answer].toLowerCase()}.</strong></p>
          {!!r.delivery.missing.length && <p>Falta por recibir · {r.delivery.missing.map(id => MISSING_HELP[id]).join(', ')}</p>}
          {needsDeliveryReview(r) && <p>El equipo lo marcó como resuelto. Revisa la entrega y pulsa «En atención» para retomarlo.</p>}
        </div>
      )}
      {r.details && <p className="pub-prose whitespace-pre-wrap">{r.details}</p>}

      <Actions>
        {r.phone && (
          <a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`} className="pub-btn pub-btn--primary">
            <Phone aria-hidden="true" /> Llamar al {r.phone}
          </a>
        )}
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
          target="_blank"
          rel="noreferrer"
          className="pub-btn pub-btn--quiet"
        >
          <MapPin aria-hidden="true" /> Ver en el mapa{hasPoint ? '' : ' (aproximado)'}
        </a>
      </Actions>

      {r.photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {r.photos.map((p, i) => <PrivatePhoto key={p.key} id={r.id} index={i} />)}
        </div>
      )}

      <Facts items={[['Zona según el mapa', place ? `${place.canton}, ${place.province}. ${place.parish}` : null], ['Código', r.id], ['Revisión pública', r.kind === 'reporte' && r.published_code ? r.published_code : null]]} />

      {r.history && r.history.length > 0 && (
        <div className="pub-field">
          <p className="pub-label">Historial</p>
          <ul>{r.history.map((h, i) => <li key={i} className="pub-hint">{when.format(new Date(h.at))}: {ACTION_LABEL[h.action]}, por {h.by}</li>)}</ul>
        </div>
      )}

      <div className="pub-field">
        <p className="pub-label">Estado</p>
        <Choices label={`Estado del reporte ${r.id}`} options={STATUSES.map((id) => ({ id, label: STATUS_LABEL[id] }))} value={r.status} onChange={setStatus} />
      </div>

      {confirming ? (
        <div className="pub-field">
          <p>Úsalo solo si la persona pidió eliminar sus datos. Borra el pedido y sus fotos para siempre.</p>
          <Actions>
            <Button
              variant="danger"
              autoFocus
              busy={busy}
              onClick={() => !busy && run(async () => {
                await call(`/${r.id}`, { method: 'DELETE' });
                onDeleted();
              })}
            >
              Sí, borrar
            </Button>
            <Button variant="quiet" onClick={() => setConfirming(false)}>Cancelar</Button>
          </Actions>
        </div>
      ) : (
        <Actions>
          {r.kind === 'reporte' && !r.published_code && (
            <Button
              variant="quiet"
              busy={busy}
              onClick={() => !busy && run(async () => onChange((await call(`/${r.id}/publish`, { method: 'POST' })).report))}
              title="Envía solo el texto y el lugar. No incluye teléfono, fotos ni coordenadas."
            >
              Pasar a revisión pública
            </Button>
          )}
          <Button
            variant="quiet"
            busy={busy}
            onClick={() => !busy && run(async () => onChange((await call(`/${r.id}`, { method: 'PATCH', body: { archived: !r.archived_at } })).report))}
          >
            {r.archived_at ? 'Recuperar' : 'Archivar'}
          </Button>
          {canErase && r.archived_at && <Button variant="quiet" onClick={() => setConfirming(true)}>Borrar para siempre</Button>}
        </Actions>
      )}
      {error && <p role="alert" className="pub-error">{error}</p>}
    </Row>
  );
}

/** Pedidos y reportes enviados desde el sitio público. Solo los pide con sesión de coordinación. */
export default function QuickReportsInbox({ role }: { role: string }) {
  if (role === 'coordinator' || role === 'super_admin') return <Inbox canErase={role === 'super_admin'} />;
  return (
    <Empty title="Los pedidos son privados">
      Traen teléfonos, fotos y ubicaciones de familias. Entra con una cuenta de coordinación para verlos.
    </Empty>
  );
}

type Filter = 'pendientes' | 'resueltos' | 'archivados';
const shelf = (r: QuickReport): Filter => (r.archived_at ? 'archivados' : r.status === 'resuelto' && !needsDeliveryReview(r) ? 'resueltos' : 'pendientes');
const EMPTY: Record<Filter, string> = {
  pendientes: 'No hay pedidos pendientes', resueltos: 'Todavía no hay pedidos resueltos', archivados: 'No hay pedidos archivados',
};

const NO_CANTON = 'sin';

function Inbox({ canErase }: { canErase: boolean }) {
  const [reports, setReports] = useState<QuickReport[] | null>(null);
  const [unreadable, setUnreadable] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('pendientes');
  const [canton, setCanton] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const placeOf = usePlaces(reports);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const body = await call('');
      setReports(body.reports);
      setUnreadable(body.unreadable);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => document.hidden || void load(), 60_000);
    window.addEventListener(HELP_ARRIVED, load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(HELP_ARRIVED, load);
    };
  }, [load]);

  // La campana se pone al día en cuanto alguien atiende un pedido.
  useEffect(() => {
    if (reports) window.dispatchEvent(new Event(HELP_CHANGED));
  }, [reports]);

  const inFilter = (f: typeof filter) => reports?.filter((r) => shelf(r) === f) ?? [];
  const shelved = inFilter(filter);
  // Un pedido antiguo puede tener una respuesta nueva. Que se vea en la primera página.
  if (filter === 'pendientes') shelved.sort((a, b) => Number(needsDeliveryReview(b)) - Number(needsDeliveryReview(a)));
  const zones = new Map<string, number>();
  for (const r of shelved) {
    const zone = cantonOf(placeOf(r)) || NO_CANTON;
    zones.set(zone, (zones.get(zone) ?? 0) + 1);
  }
  // El cantón elegido sigue en la lista aunque ya no le queden pedidos
  if (canton && !zones.has(canton)) zones.set(canton, 0);
  const cantons = [...zones].filter(([zone]) => zone !== NO_CANTON).sort(([a, n], [b, m]) => m - n || a.localeCompare(b, 'es'));
  const visible = canton ? shelved.filter((r) => (cantonOf(placeOf(r)) || NO_CANTON) === canton) : shelved;
  const label = (f: typeof filter, name: string) => (reports ? `${name} (${inFilter(f).length})` : name);

  return (
    <Section
      hint="Llegan desde el sitio público. Solo los ve coordinación."
      actions={<Button variant="quiet" compact busy={loading} onClick={() => !loading && void load()}>{loading ? 'Actualizando…' : 'Actualizar'}</Button>}
    >
      <Choices
        label="Filtrar reportes"
        options={[{ id: 'pendientes', label: label('pendientes', 'Pendientes') }, { id: 'resueltos', label: label('resueltos', 'Resueltos') }, { id: 'archivados', label: label('archivados', 'Archivados') }]}
        value={filter}
        onChange={(f) => {
          setFilter(f);
          setLimit(PAGE);
        }}
      />
      {cantons.length > 0 && (
        <SelectField
          label="Cantón"
          hint="Según la ubicación que envió cada persona. Cerca de un límite es aproximado."
          value={canton}
          onChange={(e) => {
            setCanton(e.target.value);
            setLimit(PAGE);
          }}
        >
          <option value="">Todos ({shelved.length})</option>
          {cantons.map(([zone, n]) => <option key={zone} value={zone}>{zone} ({n})</option>)}
          {zones.has(NO_CANTON) && <option value={NO_CANTON}>Sin cantón conocido ({zones.get(NO_CANTON)})</option>}
        </SelectField>
      )}
      <UnreadableNotice count={unreadable} />
      {error && (reports ? <p role="alert" className="pub-error">{error}</p> : <LoadError what="los pedidos" onRetry={() => void load()} />)}
      {!reports && !error && <Skeleton />}
      {reports && !visible.length && (
        <Empty title={canton ? `${EMPTY[filter]} en esta zona` : EMPTY[filter]} />
      )}
      {visible.length > 0 && (
        <List label="Pedidos y reportes">
          {visible.slice(0, limit).map((r, i) => (
            <ReportItem
              key={r.id}
              report={r}
              place={placeOf(r)}
              canErase={canErase}
              defaultOpen={i === 0 && filter === 'pendientes'}
              onChange={(next) => setReports((old) => old?.map((x) => (x.id === next.id ? next : x)) ?? null)}
              onDeleted={() => setReports((old) => old?.filter((x) => x.id !== r.id) ?? null)}
            />
          ))}
        </List>
      )}
      {visible.length > limit && (
        <div><Button variant="quiet" onClick={() => setLimit(limit + PAGE)}>Ver más ({visible.length - limit})</Button></div>
      )}
    </Section>
  );
}
