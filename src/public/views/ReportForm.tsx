import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, LocateFixed, Phone, TriangleAlert, WifiOff } from 'lucide-react';
import { MAX_PHOTOS, QUICK_TOPICS, type QuickReportKind } from '../../types/quickReports';
import { ECUADOR_PROVINCES } from '../../types/sitedeck';
import type { HelpType } from '../../types/centerHelp';
import { LOPDP_CONSENT_VERSION } from '../../types/consent';
import { askPosition, inEcuador, useReviewed, type Coords } from '../data';
import {
  Button, ButtonLink, Call911, ChoiceGroup, ConsentCheck, Field, FieldError, Notice, PhotoPicker, Skeleton,
} from '../design/ui';
import { pickHelp, useHelp } from '../help';
import { ItemList } from '../ItemList';
import { ReviewedStatus } from '../ReviewedStatus';
import { savePending, usePending, type PendingReport } from '../pending';
import { cleanupSentDraft, DRAFT_SENT, submitHelpDraft } from '../pendingStorage';
import { deleteDraft, getDraftInfo, readDraft, writeDraft, type DraftContent, type DraftInfo } from '../draftStorage';
import { useRelay } from '../relay';
import { newKey, SendError, sendReport, shrinkPhoto } from '../submit';
import { createTracking } from '../tracking';
import { TrackingKey } from '../TrackingKey';
import LegalLine from '../LegalLine';
import PendingCopy, { forget } from '../PendingCopy';

const COPY = {
  ayuda: {
    title: 'Necesito ayuda',
    topic: '¿Qué necesitas?',
    where: '¿Dónde estás?',
    photosHint: 'Si puedes, muestra la situación. Hasta 3 fotos.',
    details: 'Cuéntanos más (opcional)',
    detailsHint: 'Cuántas personas son. Si hay niños, adultos mayores o alguien enfermo.',
    phone: 'Tu teléfono',
    phoneHint: 'Para que el equipo pueda comunicarse contigo.',
    privacy: 'Tus datos y fotos son privados. Solo los ve el equipo de coordinación.',
    submit: 'Pedir ayuda',
    done: 'Guardamos tu pedido',
  },
  reporte: {
    title: 'Reportar',
    topic: '¿Qué está pasando?',
    where: '¿Dónde es?',
    photosHint: 'Toma fotos solo si estás en un lugar seguro. Hasta 3 fotos.',
    details: 'Cuenta qué pasa',
    detailsHint: 'Escribe algo aquí o sube una foto.',
    phone: 'Tu teléfono (opcional)',
    phoneHint: 'Solo por si el equipo necesita preguntarte algo.',
    privacy: 'Tu teléfono, tus fotos y tu ubicación exacta son privados. Si el equipo confirma el reporte, puede publicar qué pasa y en qué lugar.',
    submit: 'Enviar reporte',
    done: 'Guardamos tu reporte',
  },
} satisfies Record<QuickReportKind, Record<string, string>>;

export interface Draft {
  topic: string; province: string; place: string; details: string; phone: string; at: Coords | null; consent: typeof LOPDP_CONSENT_VERSION | null;
  /** Clave de la copia rechazada que este borrador corrige. Se borra cuando la corregida ya se envió o se guardó. */
  fixes?: string;
}
type ErrorKey = 'topic' | 'province' | 'place' | 'details' | 'phone' | 'consent';
type Errors = Partial<Record<ErrorKey, string>>;
const EMPTY: Draft = { topic: '', province: '', place: '', details: '', phone: '', at: null, consent: null };

/** Android puede cerrar la pestaña al abrir la cámara: el texto se guarda mientras dure la pestaña. */
const draftKey = (kind: QuickReportKind) => `ayudaec_borrador_${kind}`;
function loadDraft(kind: QuickReportKind): Draft {
  try {
    const stored = JSON.parse(sessionStorage.getItem(draftKey(kind)) ?? '{}');
    return { ...EMPTY, ...stored, consent: stored?.consent === LOPDP_CONSENT_VERSION ? LOPDP_CONSENT_VERSION : null };
  } catch {
    return EMPTY;
  }
}
export function saveDraft(kind: QuickReportKind, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(draftKey(kind), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(kind));
    return true;
  } catch {
    /* sin almacenamiento, el formulario funciona igual */
    return false;
  }
}

function hasContent(draft: Draft, photos: string[]) {
  return Boolean(draft.at || photos.length || [draft.topic, draft.province, draft.place, draft.details, draft.phone].some((s) => s.trim()));
}

function sessionCopy(kind: QuickReportKind) {
  try { return sessionStorage.getItem(draftKey(kind)); } catch { return undefined; }
}

function clearSessionCopy(kind: QuickReportKind, expected: string | null | undefined) {
  if (expected !== undefined && sessionCopy(kind) === expected) saveDraft(kind, null);
}

function check(kind: QuickReportKind, d: Draft, photos: number): Errors {
  const errors: Errors = {};
  if (!d.topic) errors.topic = 'Elige una opción.';
  if (!d.at) {
    if (!d.province) errors.province = 'Elige la provincia, o usa tu ubicación.';
    if (d.place.trim().length < 3) errors.place = 'Escribe el barrio, la calle o un lugar conocido.';
  }
  if (kind === 'reporte' && !d.details.trim() && !photos) errors.details = 'Escribe qué pasa o sube una foto.';
  if (d.consent !== LOPDP_CONSENT_VERSION) errors.consent = kind === 'reporte'
    ? 'Marca que aceptas el uso de tus datos para enviar el reporte.'
    : 'Marca que aceptas el uso de tus datos para pedir ayuda.';
  const digits = d.phone.replace(/\D/g, '').length;
  if (kind === 'ayuda' && !d.phone.trim()) errors.phone = 'Escribe un teléfono para poder comunicarnos.';
  else if (d.phone.trim() && (digits < 7 || digits > 13)) errors.phone = 'Revisa el número: le faltan o le sobran dígitos.';
  return errors;
}

/** Lo que se puede ir a recibir según lo que la persona eligió. Un rescate no espera: ahí solo se pide llamar al 911. */
const NEARBY: Record<string, { want: HelpType[]; title: string; what: string }> = {
  agua_comida: { want: ['agua', 'comida'], title: 'Dónde hay agua o comida', what: 'lugares confirmados con agua o comida' },
  medicina: { want: ['salud'], title: 'Dónde hay atención de salud', what: 'lugares confirmados con atención de salud' },
  albergue: { want: ['techo'], title: 'Albergues que conocemos', what: 'albergues confirmados' },
};

function Nearby({ topic, province, at }: Pick<Draft, 'topic' | 'province' | 'at'>) {
  const { want, title, what } = NEARBY[topic];
  const { items, failed } = useHelp();
  const reviewed = useReviewed();
  const [open, setOpen] = useState<string | null>(null);
  if (!items) return <Skeleton rows={1} />;
  const found = pickHelp(items, want, province, at);
  const shelters = topic === 'albergue' && !!reviewed.data;
  const status = shelters && <ReviewedStatus {...reviewed} available what="albergues" />;
  if (!found.length) {
    const where = province ? ` en ${province}` : '';
    return (
      <div className="pub-stack">
        {status}
        <p>
          {failed ? 'No pudimos revisar si hay lugares a donde puedas ir.'
            : shelters && reviewed.fromCache ? `La copia disponible no tiene albergues registrados${where}. Puede haber registros nuevos que aún no descargaste.`
              : `No tenemos ${what}${where}.`} Envía tu pedido igual.
        </p>
      </div>
    );
  }
  return (
    <section className="pub-stack" aria-labelledby="ayuda-cerca">
      <h2 className="pub-label" id="ayuda-cerca">{title}</h2>
      <p className="pub-hint">No sabemos si queda espacio o si alcanza para todos. Envía tu pedido también.</p>
      {status}
      <ItemList items={found} from={at} page={3} selected={open} onSelect={setOpen} />
    </section>
  );
}

/** Cómo sale un pedido de una zona sin señal. Solo si el relevo está activado; sale abierta si ya no hay conexión. */
function NoSignal() {
  const { serverKey } = useRelay();
  const [offline] = useState(() => !navigator.onLine);
  if (!serverKey) return null;
  return (
    <details className="pub-fold" open={offline}>
      <summary>
        <WifiOff size={24} strokeWidth={2.25} aria-hidden="true" />
        ¿Sin señal? Otra persona puede llevar tu pedido
        <ChevronDown size={24} aria-hidden="true" />
      </summary>
      <div className="pub-stack">
        <ol className="pub-notes">
          <li><strong>Llena este formulario y pulsa «Pedir ayuda».</strong> Tu pedido queda guardado en tu teléfono.</li>
          <li><strong>Pulsa «Que otra persona lo lleve».</strong> El botón aparece cuando el pedido no se pudo enviar. Verás un código.</li>
          <li><strong>Muestra el código a alguien que vaya a salir.</strong> Lo escanea con la cámara de su teléfono o le toma una foto. Tu pedido va dentro del código, aunque nadie tenga internet.</li>
          <li><strong>Esa persona entra a la página cuando tenga internet.</strong> Si ya pulsó «Llevar el pedido», se envía solo. Si tiene una foto, abre el enlace desde la foto y lo pulsa. Si no entra, no se envía.</li>
        </ol>
        <p>Esa persona no puede leer tu pedido: va cifrado.</p>
        <p>Esto no crea señal: alguien tiene que salir a un lugar con internet.</p>
        <p>No hay que instalar nada. Si abres esta página una vez con internet, después abrirá sin señal.</p>
      </div>
    </details>
  );
}

function Done({ kind, id, noPhotos, secret }: { kind: QuickReportKind; id: string; noPhotos: boolean; secret?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="pub-stack pub-stack--loose pub-prose">
      <h1 className="pub-h1" tabIndex={-1} ref={heading}>{COPY[kind].done}</h1>
      <Notice tone="success" icon={Check} title="Tu código">
        <p className="pub-code">{id}</p>
        <p>Anótalo o toma una captura de pantalla.</p>
      </Notice>
      {kind === 'ayuda' && (secret
        ? <TrackingKey secret={secret} />
        : <p>Tu pedido llegó, pero no se pudo activar la consulta privada. Conserva el código para hablar con el equipo.</p>)}
      {noPhotos && (
        <Notice tone="warn" title="Las fotos no se guardaron">
          <p>Estamos recibiendo demasiadas. Lo que escribiste sí llegó.</p>
        </Notice>
      )}
      <div className="pub-stack">
        <h2 className="pub-h2">Qué pasa ahora</h2>
        <p>Una persona del equipo tiene que leerlo. No sabemos cuánto va a tardar.</p>
        <p><strong>Esto no avisa al ECU 911.</strong> Si hay peligro, llama ahora.</p>
      </div>
      <div className="pub-pair">
        <Call911 />
        <ButtonLink variant="quiet" href="#">Volver al inicio</ButtonLink>
      </div>
    </div>
  );
}

/** El aviso de arriba (PendingReports) dice si ya se envió y da el código. */
function Waiting({ id, secret }: { id: string; secret?: string }) {
  const { items, loaded, readError } = usePending();
  const item = items.find((i) => i.key === id);
  const sent = item?.sent;
  const [receipt, setReceipt] = useState<PendingReport['sent']>();
  useEffect(() => {
    if (sent?.tracking_enabled) setReceipt(sent);
  }, [sent]);
  const arrived = sent ?? receipt;
  const title = !loaded || readError ? 'Estado de tu envío'
    : arrived ? 'Listo, ya lo recibimos'
    : !item ? 'Este envío ya no está guardado'
    : item.unreadable || item.error ? 'Tu envío necesita atención'
    : 'Lo guardamos en tu teléfono';
  const message = readError ? 'No pudimos consultar el estado. Vuelve a intentarlo antes de enviar un pedido nuevo.'
    : !loaded ? 'Estamos consultando el estado de tu envío.'
    : arrived ? 'Una persona del equipo tiene que leerlo. No sabemos cuánto va a tardar.'
    : !item ? 'Se borró de este dispositivo. Si no anotaste un código, no podemos confirmar si llegó.'
    : item.unreadable || item.error ? 'El aviso de arriba dice qué pasó y qué puedes hacer.'
    : 'Todavía no confirmamos que llegó. Una copia quedó en este teléfono y se enviará cuando vuelva la señal. Deja esta página abierta, o vuelve a abrirla con señal en este navegador. Arriba verás tu código cuando llegue.';
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="pub-stack pub-stack--loose pub-prose">
      <h1 className="pub-h1" tabIndex={-1} ref={heading}>{title}</h1>
      {loaded && !readError && (item?.kind === 'ayuda' || (arrived && secret)) && !item?.error && !item?.unreadable && (
        secret && (!arrived || arrived.tracking_enabled)
          ? <TrackingKey secret={secret} pending={!arrived} />
          : <p>La clave de consulta no está disponible en esta pestaña. Si enviaste el pedido en otra, usa la clave que apareció allí.</p>
      )}
      <div className="pub-stack">
        <p>{message}</p>
        {item && !item.sent && <PendingCopy id={id} />}
        <p><strong>Esto no avisa al ECU 911.</strong> Si hay peligro, llama ahora. La llamada puede funcionar aunque no tengas internet.</p>
      </div>
      <div className="pub-pair">
        <Call911 />
        <ButtonLink variant="quiet" href="#">Volver al inicio</ButtonLink>
      </div>
    </div>
  );
}

export default function ReportForm({ kind }: { kind: QuickReportKind }) {
  const copy = COPY[kind];
  const [draft, setDraft] = useState(() => loadDraft(kind));
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string>();
  const [errors, setErrors] = useState<Errors>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; noPhotos: boolean; secret?: string } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [saved, setSaved] = useState<DraftInfo | null>(null);
  const [draftAction, setDraftAction] = useState<'save' | 'restore' | 'delete' | null>(null);
  const [draftFailure, setDraftFailure] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<'restore' | 'delete' | null>(null);
  const [cleanupFailure, setCleanupFailure] = useState(false);
  const restored = useRef<DraftInfo | null>(null);
  const alive = useRef(true);
  const locatingRef = useRef(false);
  const photoBusyRef = useRef(false);
  const attempt = useRef<{ body: string; key: string; tracking: Awaited<ReturnType<typeof createTracking>> } | null>(null);
  const busy = useRef(false);
  const completed = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const draftNotice = useRef<HTMLElement>(null);
  const metadataVersion = useRef(0);

  useEffect(() => {
    alive.current = true;
    const refresh = () => {
      const version = ++metadataVersion.current;
      void getDraftInfo(kind).then((info) => {
        if (metadataVersion.current !== version) return;
        setConfirmation(null);
        setSaved(info);
      }).catch(() => {
        if (metadataVersion.current === version) setDraftFailure('No pudimos consultar el borrador guardado. Puedes seguir llenando el formulario.');
      });
    };
    window.addEventListener(DRAFT_SENT, refresh);
    refresh();
    return () => {
      alive.current = false;
      metadataVersion.current++;
      window.removeEventListener(DRAFT_SENT, refresh);
    };
  }, [kind]);

  const showDraftNotice = () => requestAnimationFrame(() => {
    if (!alive.current) return;
    draftNotice.current?.focus({ preventScroll: true });
    draftNotice.current?.scrollIntoView({ block: 'start' });
  });

  const clearForm = () => {
    setDraft({ ...EMPTY });
    setPhotos([]);
    setErrors({});
    setPhotoError(undefined);
    setGeoError(undefined);
    setFailure(null);
    attempt.current = null;
  };

  const manageDraft = async (action: 'save' | 'restore' | 'delete', confirmed = false) => {
    if (busy.current || completed.current || locatingRef.current || photoBusyRef.current || draft.fixes) return;
    if (action === 'save' && !hasContent(draft, photos)) return;
    if (action === 'save' && saved && restored.current?.token !== saved.token) {
      setDraftFailure('Continúa o borra el borrador guardado antes de guardar otro. Lo que estás llenando sigue aquí.');
      showDraftNotice();
      return;
    }
    if (action !== 'save' && !saved) return;
    if (!confirmed && (action === 'delete' || (action === 'restore' && hasContent(draft, photos)))) {
      setConfirmation(action);
      showDraftNotice();
      return;
    }
    const previousSession = sessionCopy(kind);
    const target = saved;
    metadataVersion.current++;
    busy.current = true;
    setDraftAction(action);
    setDraftFailure(null);
    setConfirmation(null);
    try {
      if (action === 'save') {
        const { topic, province, place, details, phone, at } = draft;
        const content: DraftContent = { topic, province, place, details, phone, at, photos };
        const info = await writeDraft(kind, content, saved?.token ?? null);
        clearSessionCopy(kind, previousSession);
        if (!alive.current) return;
        setSaved(info);
        restored.current = null;
        clearForm();
      } else if (action === 'restore') {
        const content = await readDraft(kind, target!.token);
        if (!alive.current) return;
        clearSessionCopy(kind, previousSession);
        clearForm();
        const { photos: savedPhotos, ...text } = content;
        restored.current = target;
        setDraft({ ...text, consent: null });
        setPhotos(savedPhotos);
      } else {
        const removed = await deleteDraft(kind, target!.token);
        if (!removed) throw new DOMException('El borrador cambió.', 'ConstraintError');
        if (!alive.current) return;
        if (restored.current?.token === target!.token) {
          restored.current = null;
          clearForm();
        }
        setSaved(null);
      }
    } catch (err) {
      if (!alive.current) return;
      const changed = err instanceof DOMException && err.name === 'ConstraintError';
      setDraftFailure(changed
        ? 'El borrador guardado cambió en otra pestaña. Lo que estás llenando sigue aquí. Revísalo antes de continuar.'
        : action === 'save'
          ? 'No pudimos guardar el borrador. Tus datos siguen aquí. No cierres esta página e inténtalo otra vez.'
          : action === 'restore'
            ? 'No pudimos abrir el borrador. La copia sigue guardada. Puedes volver a intentarlo o borrarla.'
            : 'No pudimos borrar el borrador. La copia sigue guardada. Inténtalo otra vez.');
      const info = await getDraftInfo(kind).catch(() => undefined);
      if (alive.current && info !== undefined) setSaved(info);
    } finally {
      busy.current = false;
      if (alive.current) {
        setDraftAction(null);
        showDraftNotice();
      }
    }
  };

  const set = (patch: Partial<Draft>) => {
    if (busy.current || completed.current) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    if (!restored.current) saveDraft(kind, next);
    // Un error ya mostrado se corrige en cuanto el dato queda bien.
    if (Object.keys(errors).length) {
      const now = check(kind, next, photos.length);
      setErrors((old) => Object.fromEntries(Object.entries(old).filter(([k]) => now[k as ErrorKey])) as Errors);
    }
  };
  // La ubicación llega más tarde: se aplica sobre el borrador de ese momento.
  const setRef = useRef(set);
  setRef.current = set;

  const locate = async () => {
    if (locatingRef.current || busy.current || completed.current) return;
    locatingRef.current = true;
    setLocating(true);
    setGeoError(undefined);
    try {
      const at = await askPosition('Elige la provincia y escribe el lugar.');
      if (!inEcuador(at)) throw new Error('Tu ubicación aparece fuera de Ecuador. Elige la provincia y escribe el lugar.');
      if (alive.current) setRef.current({ at });
    } catch (err) {
      if (alive.current) setGeoError((err as Error).message);
    } finally {
      locatingRef.current = false;
      if (alive.current) setLocating(false);
    }
  };

  const addPhotos = async (files: File[]) => {
    if (!files.length || photoBusyRef.current || busy.current || completed.current) return;
    photoBusyRef.current = true;
    setPhotoBusy(true);
    setPhotoError(undefined);
    const room = MAX_PHOTOS - photos.length;
    const added: string[] = [];
    const failed: string[] = [];
    for (const file of files.slice(0, room)) {
      try {
        added.push(await shrinkPhoto(file));
      } catch {
        failed.push(file.name);
      }
    }
    photoBusyRef.current = false;
    if (!alive.current) return;
    setPhotos((old) => [...old, ...added]);
    if (added.length) setErrors(({ details: _, ...rest }) => rest);
    if (failed.length) {
      const heic = failed.some((n) => /\.hei[cf]$/i.test(n));
      setPhotoError(
        `No pudimos abrir ${failed.join(', ')}. ${heic ? 'Es un formato de iPhone que este navegador no lee. ' : ''}Abre la foto, haz una captura de pantalla y sube la captura.`
      );
    } else if (files.length > room) {
      setPhotoError(`Solo caben ${MAX_PHOTOS} fotos. No agregamos las demás.`);
    }
    setPhotoBusy(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy.current || completed.current || photoBusyRef.current) return;
    const found = check(kind, draft, photos.length);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => {
        const bad = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        bad?.focus({ preventScroll: true });
        bad?.closest('.pub-field')?.scrollIntoView({ block: 'center' });
      });
      return;
    }
    const { topic, province, place, details, phone, at, consent, fixes } = draft;
    const report = {
      kind, topic, province: at ? '' : province, place, details, phone, photos, ...(at && { latitude: at.lat, longitude: at.lng }),
      lopdp_consent_accepted: true, lopdp_consent_version: consent,
    };
    const body = JSON.stringify(report);
    const source = restored.current;
    const previousSession = sessionCopy(kind);
    busy.current = true;
    setProgress(0);
    try {
      if (attempt.current?.body !== body) {
        const hash = source && await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${source.token}:${body}`));
        const key = hash ? `borrador-${Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')}` : newKey();
        attempt.current = { body, key, tracking: kind === 'ayuda' ? await createTracking() : null };
      }
      const currentAttempt = attempt.current;
      const { key, tracking } = currentAttempt;
      // Sin hora del teléfono: solo la copia guardada la lleva. Con un reloj atrasado, un pedido de ahora parecería viejo.
      const payload = {
        ...report, idempotency_key: key, ...(tracking && { tracking_hash: tracking.hash }),
      };
      const deliver = async () => {
        const sent = await sendReport(payload, setProgress).catch(async (err) => {
          if (!(err instanceof SendError) || !err.retry) throw err;
          const queued = await savePending(kind, key, payload, source?.token).catch(() => {
            throw new Error('No se pudo enviar, y este teléfono no pudo guardar una copia. No cierres esta página e inténtalo otra vez.');
          });
          if (!queued) currentAttempt.tracking = null;
        });
        completed.current = true;
        clearSessionCopy(kind, previousSession);
        if (fixes) forget(fixes);
        if (source) {
          const cleaned = sent
            ? await cleanupSentDraft(kind, key, source.token)
            : await deleteDraft(kind, source.token).then(() => true, () => false);
          if (!cleaned && alive.current) setCleanupFailure(true);
        }
        if (alive.current) {
          if (sent) setDone({
            id: sent.id, noPhotos: photos.length > 0 && sent.photos_saved === 0,
            secret: sent.tracking_enabled ? tracking?.key : undefined,
          });
          else setWaiting(true);
        }
      };
      if (source && kind === 'ayuda') {
        const result = await submitHelpDraft(source.token, key, payload, deliver);
        if (result === 'existing' && alive.current) {
          completed.current = true;
          currentAttempt.tracking = null;
          setWaiting(true);
        }
      } else {
        await deliver();
      }
    } catch (err) {
      if (alive.current) setFailure((err as Error).message);
    } finally {
      busy.current = false;
      if (alive.current) setProgress(null);
    }
  };

  if (waiting || done) return (
    <div className="pub-stack">
      {cleanupFailure && <Notice tone="warn" title="No pudimos borrar el borrador" live="status">
        <p>{waiting ? 'Tu envío quedó en espera y se enviará cuando vuelva la señal.' : 'El equipo ya recibió tu envío.'} No vuelvas a enviarlo. Puedes borrar el borrador al volver al formulario.</p>
      </Notice>}
      {waiting && attempt.current ? <Waiting id={attempt.current.key} secret={attempt.current.tracking?.key} /> : <Done kind={kind} {...done!} />}
    </div>
  );

  return (
    <form className="pub-form" ref={form} onSubmit={submit} noValidate>
      <h1 className="pub-h1 pub-form__head" tabIndex={-1}>{copy.title}</h1>

      <div className="pub-form__aside">
        {kind === 'ayuda' ? (
          <Notice tone="danger" icon={TriangleAlert} title="¿Hay peligro ahora? Llama al 911">
            <p>Este formulario no avisa al ECU 911. Lo lee una persona del equipo y puede tardar.</p>
            <Call911 wide />
          </Notice>
        ) : (
          <Notice tone="info" title="¿Alguien está en peligro? Llama al 911">
            <p>Este formulario no avisa al ECU 911. El equipo lo revisa antes de publicar algo.</p>
          </Notice>
        )}
        {kind === 'ayuda' && <NoSignal />}
      </div>

      <div className="pub-form__steps">
        {!draft.fixes && (
          <section className="pub-stack" aria-label="Borrador privado" ref={draftNotice} tabIndex={-1}>
            {saved ? (
              <Notice tone="info" title={restored.current?.token === saved.token ? 'Borrador abierto' : 'Tienes un borrador guardado'} live="status">
                <p>El borrador se guarda en este navegador. Recuperar la señal solo envía lo que ya pusiste en espera. Cualquiera que use este navegador puede abrirlo.</p>
                <div className="pub-pair">
                  {restored.current?.token !== saved.token && <Button variant="quiet" busy={draftAction !== null || locating || photoBusy} onClick={() => void manageDraft('restore')}>Continuar borrador</Button>}
                  <Button variant="quiet" busy={draftAction !== null || locating || photoBusy} onClick={() => void manageDraft('delete')}>Borrar borrador</Button>
                </div>
              </Notice>
            ) : null}
            {confirmation && (
              <Notice tone="warn" title={confirmation === 'delete' ? '¿Borrar el borrador guardado?' : '¿Reemplazar lo que estás llenando?'} live="alert">
                <p>{confirmation === 'delete'
                  ? restored.current?.token === saved?.token
                    ? 'Se borrará de este navegador y se vaciarán los datos y fotos que tienes abiertos en este formulario.'
                    : 'Se borrará de este navegador. Lo que tengas abierto en el formulario seguirá aquí.'
                  : 'Se abrirá la copia guardada y perderás los cambios de este formulario.'}</p>
                <div className="pub-pair">
                  <Button variant="quiet" onClick={() => setConfirmation(null)}>{confirmation === 'delete' ? 'No borrar' : 'Seguir escribiendo'}</Button>
                  <Button variant={confirmation === 'delete' ? 'danger' : 'quiet'} onClick={() => void manageDraft(confirmation, true)}>{confirmation === 'delete' ? 'Sí, borrar borrador' : 'Sí, continuar borrador'}</Button>
                </div>
              </Notice>
            )}
            {draftFailure && <Notice tone="warn" title={draftFailure} live="alert" />}
          </section>
        )}
        <div className="pub-stack">
          <ChoiceGroup
            legend={copy.topic}
            name="topic"
            options={QUICK_TOPICS[kind]}
            value={draft.topic}
            onChange={(topic) => set({ topic })}
            error={errors.topic}
          />
          {draft.topic === 'rescate' && (
            <Notice tone="alarm" icon={Phone} title="Para un rescate, llama primero al 911" live="alert">
              <p>Nosotros no enviamos rescatistas. Llama y después, si quieres, termina este pedido.</p>
              <Call911 variant="inverse" wide />
            </Notice>
          )}
          {kind === 'ayuda' && NEARBY[draft.topic] && <Nearby key={draft.topic} topic={draft.topic} province={draft.at ? '' : draft.province} at={draft.at} />}
        </div>

        <fieldset className="pub-stack">
          <legend className="pub-legend">{copy.where}</legend>
          {draft.at ? (
            <Notice tone="success" icon={Check} title="Tenemos tu ubicación" live="status">
              {draft.at.accuracy > 500 && <p>Es aproximada. Escribe abajo una referencia para encontrarte mejor.</p>}
              <div><Button variant="quiet" onClick={() => set({ at: null })}>Quitar y escribir el lugar</Button></div>
            </Notice>
          ) : (
            <>
              <Button variant="quiet" wide icon={LocateFixed} busy={locating} onClick={locate}>
                {locating ? 'Buscando tu ubicación…' : 'Usar mi ubicación'}
              </Button>
              <div role="alert"><FieldError id="form-geo">{geoError}</FieldError></div>
              <Field label="Provincia" error={errors.province}>
                {(props) => (
                  <div className="pub-select">
                    <select {...props} className="pub-input" value={draft.province} onChange={(e) => set({ province: e.target.value })}>
                      <option value="">Elige una</option>
                      {ECUADOR_PROVINCES.map((p) => <option key={p}>{p}</option>)}
                    </select>
                    <ChevronDown size={24} aria-hidden="true" />
                  </div>
                )}
              </Field>
            </>
          )}
          <Field
            label={draft.at ? 'Una referencia (opcional)' : 'Lugar'}
            hint="Ciudad, barrio, calle o un lugar conocido cerca."
            error={errors.place}
          >
            {(props) => (
              <input {...props} className="pub-input" maxLength={220} value={draft.place} onChange={(e) => set({ place: e.target.value })} />
            )}
          </Field>
        </fieldset>

        <PhotoPicker
          legend="Fotos (opcional)"
          hint={copy.photosHint}
          photos={photos}
          max={MAX_PHOTOS}
          busy={photoBusy}
          onAdd={addPhotos}
          onRemove={(i) => {
            if (busy.current || completed.current) return;
            setPhotos((old) => old.filter((_, n) => n !== i));
            setPhotoError(undefined);
            requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[data-photo-button]')?.focus());
          }}
          error={photoError}
        />

        <Field big label={copy.details} hint={copy.detailsHint} error={errors.details}>
          {(props) => (
            <textarea {...props} className="pub-input" rows={4} maxLength={1000} value={draft.details} onChange={(e) => set({ details: e.target.value })} />
          )}
        </Field>

        <Field big label={copy.phone} hint={copy.phoneHint} error={errors.phone}>
          {(props) => (
            <input
              {...props}
              className="pub-input"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={30}
              value={draft.phone}
              onChange={(e) => set({ phone: e.target.value })}
            />
          )}
        </Field>

        <div className="pub-stack">
          <p className="pub-hint">{copy.privacy}</p>
          <ConsentCheck
            use={kind === 'reporte' ? 'confirmar el daño y avisar a la gente' : 'coordinar la ayuda y contactarme'}
            checked={draft.consent === LOPDP_CONSENT_VERSION}
            onChange={(consent) => set({ consent: consent ? LOPDP_CONSENT_VERSION : null })}
            error={errors.consent}
          />
          <LegalLine />
          {failure && (
            <Notice tone="danger" icon={TriangleAlert} title={failure} live="alert">
              <p>No perdiste nada: tus datos siguen aquí.</p>
            </Notice>
          )}
          {!draft.fixes && !saved && <p className="pub-hint">Puedes guardar un borrador en este navegador, incluso sin señal. No se enviará. Cualquiera que use este dispositivo puede abrirlo.</p>}
          {!draft.fixes && <Button type="button" variant="quiet" wide disabled={!hasContent(draft, photos)} busy={draftAction !== null || progress !== null || photoBusy || locating} onClick={() => void manageDraft('save')}>
            {draftAction === 'save' ? 'Guardando borrador…' : 'Guardar borrador'}
          </Button>}
          <Button type="submit" wide busy={draftAction !== null || progress !== null || photoBusy}>
            {progress !== null
              ? progress < 100 && photos.length ? `Enviando… ${progress} %` : 'Enviando…'
              : failure ? 'Intentar otra vez' : copy.submit}
          </Button>
        </div>
      </div>
    </form>
  );
}
