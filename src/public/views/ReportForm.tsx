import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, LocateFixed, Phone, TriangleAlert } from 'lucide-react';
import { MAX_PHOTOS, QUICK_TOPICS, type QuickReportKind } from '../../types/quickReports';
import { ECUADOR_PROVINCES } from '../../types/sitedeck';
import type { HelpType } from '../../types/centerHelp';
import { askPosition, inEcuador, useReviewed, type Coords } from '../data';
import {
  Button, ButtonLink, Call911, ChoiceGroup, ConsentCheck, Field, FieldError, Notice, PhotoPicker, Skeleton,
} from '../design/ui';
import { pickHelp, useHelp } from '../help';
import { ItemList } from '../ItemList';
import { ReviewedStatus } from '../ReviewedStatus';
import { savePending, usePending } from '../pending';
import { newKey, SendError, sendReport, shrinkPhoto } from '../submit';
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
  topic: string; province: string; place: string; details: string; phone: string; at: Coords | null; consent: boolean;
  /** Clave de la copia rechazada que este borrador corrige. Se borra cuando la corregida ya se envió o se guardó. */
  fixes?: string;
}
type ErrorKey = 'topic' | 'province' | 'place' | 'details' | 'phone' | 'consent';
type Errors = Partial<Record<ErrorKey, string>>;
const EMPTY: Draft = { topic: '', province: '', place: '', details: '', phone: '', at: null, consent: false };

/** Android puede cerrar la pestaña al abrir la cámara: el texto se guarda mientras dure la pestaña. */
const draftKey = (kind: QuickReportKind) => `ayudaec_borrador_${kind}`;
function loadDraft(kind: QuickReportKind): Draft {
  try {
    return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(draftKey(kind)) ?? '{}') };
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

function check(kind: QuickReportKind, d: Draft, photos: number): Errors {
  const errors: Errors = {};
  if (!d.topic) errors.topic = 'Elige una opción.';
  if (!d.at) {
    if (!d.province) errors.province = 'Elige la provincia, o usa tu ubicación.';
    if (d.place.trim().length < 3) errors.place = 'Escribe el barrio, la calle o un lugar conocido.';
  }
  if (kind === 'reporte' && !d.details.trim() && !photos) errors.details = 'Escribe qué pasa o sube una foto.';
  if (!d.consent) errors.consent = kind === 'reporte'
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

function Done({ kind, id, noPhotos }: { kind: QuickReportKind; id: string; noPhotos: boolean }) {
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
function Waiting({ id }: { id: string }) {
  const { items, loaded, storageError } = usePending();
  const item = items.find((i) => i.key === id);
  const title = !loaded || storageError ? 'Estado de tu envío'
    : item?.sent ? 'Listo, ya lo recibimos'
    : !item ? 'Este envío ya no está guardado'
    : item.unreadable || item.error ? 'Tu envío necesita atención'
    : 'Lo guardamos en tu teléfono';
  const message = storageError ? 'No pudimos consultar el estado. Vuelve a intentarlo antes de enviar un pedido nuevo.'
    : !loaded ? 'Estamos consultando el estado de tu envío.'
    : item?.sent ? 'Una persona del equipo tiene que leerlo. No sabemos cuánto va a tardar.'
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
  const [done, setDone] = useState<{ id: string; noPhotos: boolean } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const attempt = useRef({ body: '', key: '' });
  const busy = useRef(false);
  const completed = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  const set = (patch: Partial<Draft>) => {
    if (busy.current || completed.current) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    saveDraft(kind, next);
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
    if (locating || busy.current || completed.current) return;
    setLocating(true);
    setGeoError(undefined);
    try {
      const at = await askPosition('Elige la provincia y escribe el lugar.');
      if (!inEcuador(at)) throw new Error('Tu ubicación aparece fuera de Ecuador. Elige la provincia y escribe el lugar.');
      setRef.current({ at });
    } catch (err) {
      setGeoError((err as Error).message);
    } finally {
      setLocating(false);
    }
  };

  const addPhotos = async (files: File[]) => {
    if (!files.length || photoBusy || busy.current || completed.current) return;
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
    if (busy.current || completed.current || photoBusy) return;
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
    const { at, consent, fixes, ...text } = draft;
    const report = {
      kind, ...text, province: at ? '' : text.province, photos, ...(at && { latitude: at.lat, longitude: at.lng }),
    };
    // Reintentar lo mismo usa la misma clave (no se duplica); si la persona corrigió algo, es un envío nuevo.
    const body = JSON.stringify(report);
    if (attempt.current.body !== body) attempt.current = { body, key: newKey() };
    const { key } = attempt.current;
    // Sin hora del teléfono: solo la copia guardada la lleva. Con un reloj atrasado, un pedido de ahora parecería viejo.
    const payload = { ...report, lopdp_consent_accepted: consent, idempotency_key: key };
    busy.current = true;
    setProgress(0);
    try {
      const sent = await sendReport(payload, setProgress).catch(async (err) => {
        if (!(err instanceof SendError) || !err.retry) throw err;
        await savePending(kind, key, payload).catch(() => {
          throw new Error('No se pudo enviar, y este teléfono no pudo guardar una copia. No cierres esta página e inténtalo otra vez.');
        });
      });
      completed.current = true;
      saveDraft(kind, null);
      if (fixes) forget(fixes);
      if (sent) setDone({ id: sent.id, noPhotos: photos.length > 0 && sent.photos_saved === 0 });
      else setWaiting(true);
    } catch (err) {
      setFailure((err as Error).message);
    } finally {
      busy.current = false;
      setProgress(null);
    }
  };

  if (waiting) return <Waiting id={attempt.current.key} />;
  if (done) return <Done kind={kind} {...done} />;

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
      </div>

      <div className="pub-form__steps">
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
            checked={draft.consent}
            onChange={(consent) => set({ consent })}
            error={errors.consent}
          />
          <LegalLine />
          {failure && (
            <Notice tone="danger" icon={TriangleAlert} title={failure} live="alert">
              <p>No perdiste nada: tus datos siguen aquí.</p>
            </Notice>
          )}
          <Button type="submit" wide busy={progress !== null || photoBusy}>
            {progress !== null
              ? progress < 100 && photos.length ? `Enviando… ${progress} %` : 'Enviando…'
              : failure ? 'Intentar otra vez' : copy.submit}
          </Button>
        </div>
      </div>
    </form>
  );
}
