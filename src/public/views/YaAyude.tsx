import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, TriangleAlert } from 'lucide-react';
import { ECUADOR_PROVINCES } from '../../types/sitedeck';
import { WALL_KINDS, WALL_MAX_PHOTOS, type WallKind } from '../../types/wall';
import { Button, ButtonLink, ChoiceGroup, ConsentCheck, Field, FieldError, Notice, PhotoPicker } from '../design/ui';
import { newKey, sendReport, shrinkPhoto } from '../submit';
import LegalLine from '../LegalLine';

type Errors = Partial<Record<'kind' | 'text' | 'province' | 'photos' | 'name' | 'photoConsent' | 'consent', string>>;

function Done({ published }: { published: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="pub-stack pub-stack--loose pub-prose">
      <h1 className="pub-h1" tabIndex={-1} ref={heading}>Gracias por ayudar</h1>
      <Notice tone="success" icon={Check} title="Lo recibimos">
        <p>{published ? 'El equipo lo revisa y, si todo está bien, sale en el muro.' : 'Solo lo ve el equipo. No sale en público.'}</p>
      </Notice>
      <div className="pub-pair">
        <ButtonLink href="#muro">Ver el muro</ButtonLink>
        <ButtonLink variant="quiet" href="#">Volver al inicio</ButtonLink>
      </div>
    </div>
  );
}

export default function YaAyude() {
  const [kind, setKind] = useState<WallKind | ''>('');
  const [text, setText] = useState('');
  const [province, setProvince] = useState('');
  const [place, setPlace] = useState('');
  const [show, setShow] = useState<'anonimo' | 'nombre' | 'equipo'>('anonimo');
  const [name, setName] = useState('');
  const [photoConsent, setPhotoConsent] = useState(false);
  const [lopdpConsent, setLopdpConsent] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  const [errors, setErrors] = useState<Errors>({});
  const [progress, setProgress] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const attempt = useRef({ body: '', key: '' });
  const form = useRef<HTMLFormElement>(null);
  const cheer = kind === 'animo';
  const clear = (key: keyof Errors) => setErrors(({ [key]: _, ...rest }) => rest);

  const addPhotos = async (files: File[]) => {
    if (!files.length) return;
    setPhotoBusy(true);
    setPhotoError(undefined);
    const added: string[] = [];
    let failed = false;
    for (const file of files.slice(0, WALL_MAX_PHOTOS - photos.length)) {
      try {
        added.push(await shrinkPhoto(file));
      } catch {
        failed = true;
      }
    }
    setPhotos((old) => [...old, ...added]);
    if (added.length) clear('photos');
    if (failed) setPhotoError('No pudimos abrir una foto. Hazle una captura de pantalla y sube la captura.');
    setPhotoBusy(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (progress !== null || photoBusy) return;
    const found: Errors = {};
    if (!kind) found.kind = 'Elige una opción.';
    if (text.trim().length < 3) found.text = cheer ? 'Escribe tu mensaje.' : 'Cuenta qué entregaste.';
    if (!cheer && !province) found.province = 'Elige la provincia.';
    if (!cheer && !photos.length) found.photos = 'Sube al menos una foto de la entrega.';
    if (photos.length && !photoConsent) found.photoConsent = 'Marca esta casilla para poder enviar las fotos.';
    if (!lopdpConsent) found.consent = 'Marca que aceptas el uso de tus datos para enviar tu publicación.';
    if (show === 'nombre' && name.trim().length < 2) found.name = 'Escribe el nombre que quieres mostrar.';
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => {
        const bad = form.current?.querySelector<HTMLElement>('[aria-invalid="true"], .pub-error');
        bad?.focus({ preventScroll: true });
        (bad?.closest('.pub-field') ?? bad)?.scrollIntoView({ block: 'center' });
      });
      return;
    }
    const post = {
      kind, text, province, place, name: show === 'nombre' ? name : '', may_publish: show !== 'equipo',
      consent: photoConsent, lopdp_consent_accepted: lopdpConsent, photos,
    };
    const body = JSON.stringify(post);
    if (attempt.current.body !== body) attempt.current = { body, key: newKey() };
    setProgress(0);
    try {
      await sendReport({ ...post, idempotency_key: attempt.current.key }, setProgress, '/api/v1/muro');
      setDone(true);
    } catch (err) {
      setFailure((err as Error).message);
    } finally {
      setProgress(null);
    }
  };

  if (done) return <Done published={show !== 'equipo'} />;

  return (
    <form className="pub-form" ref={form} onSubmit={submit} noValidate>
      <div className="pub-form__head pub-stack">
        <h1 className="pub-h1" tabIndex={-1}>Ya ayudé</h1>
        <p className="pub-prose">Cuenta qué entregaste y sube una foto. Sirve para saber a dónde ya llegó ayuda y anima a otros.</p>
      </div>

      <div className="pub-form__aside">
        <Notice tone="info" title="Nada sale sin revisión">
          <p>El equipo mira cada foto antes de publicarla. No podemos comprobar cada entrega, pero sí evitar abusos.</p>
        </Notice>
      </div>

      <div className="pub-form__steps">
        <ChoiceGroup
          legend="¿Qué hiciste?"
          name="kind"
          options={WALL_KINDS}
          value={kind}
          onChange={(id) => {
            setKind(id as WallKind);
            setErrors({});
          }}
          error={errors.kind}
        />

        <Field
          big
          label={cheer ? 'Tu mensaje' : '¿Qué entregaste?'}
          hint={cheer ? 'Unas palabras para quienes la están pasando mal.' : 'Por ejemplo: 20 fundas de comida para 20 familias.'}
          error={errors.text}
        >
          {(props) => (
            <textarea {...props} className="pub-input" rows={3} maxLength={400} value={text} onChange={(e) => { setText(e.target.value); clear('text'); }} />
          )}
        </Field>

        {!cheer && (
          <fieldset className="pub-stack">
            <legend className="pub-legend">¿Dónde?</legend>
            <Field label="Provincia" error={errors.province}>
              {(props) => (
                <div className="pub-select">
                  <select {...props} className="pub-input" value={province} onChange={(e) => { setProvince(e.target.value); clear('province'); }}>
                    <option value="">Elige una</option>
                    {ECUADOR_PROVINCES.map((p) => <option key={p}>{p}</option>)}
                  </select>
                  <ChevronDown size={24} aria-hidden="true" />
                </div>
              )}
            </Field>
            <Field
              label={kind === 'centro' ? 'Nombre del centro (opcional)' : 'Ciudad o sector (opcional)'}
              hint={kind === 'centro' ? undefined : 'No escribas la dirección de una familia.'}
            >
              {(props) => <input {...props} className="pub-input" maxLength={120} value={place} onChange={(e) => setPlace(e.target.value)} />}
            </Field>
          </fieldset>
        )}

        <div className="pub-stack">
          <PhotoPicker
            legend={cheer ? 'Una foto (opcional)' : 'Fotos de la entrega'}
            hint="Hasta 3. Mejor de las cosas entregadas que de las caras."
            photos={photos}
            max={WALL_MAX_PHOTOS}
            busy={photoBusy}
            onAdd={addPhotos}
            onRemove={(i) => {
              setPhotos((old) => old.filter((_, n) => n !== i));
              setPhotoError(undefined);
              requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[data-photo-button]')?.focus());
            }}
            error={photoError ?? errors.photos}
          />
          {photos.length > 0 && (
            <div className="pub-field">
              <label className="pub-choice">
                <input type="checkbox" checked={photoConsent} aria-invalid={errors.photoConsent ? true : undefined} onChange={(e) => { setPhotoConsent(e.target.checked); clear('photoConsent'); }} />
                Las personas que salen están de acuerdo y no se reconoce a ningún niño
              </label>
              <FieldError id="muro-photo-consent">{errors.photoConsent}</FieldError>
            </div>
          )}
        </div>

        <div className="pub-stack">
          <ChoiceGroup
            legend="¿Cómo quieres aparecer?"
            name="show"
            options={[
              { id: 'anonimo', label: 'Anónimo' },
              { id: 'nombre', label: 'Con mi nombre' },
              { id: 'equipo', label: 'No publicar, solo avisar al equipo' },
            ]}
            value={show}
            onChange={(id) => setShow(id as typeof show)}
          />
          {show === 'nombre' && (
            <Field label="Nombre" hint="Tuyo, de tu grupo o de tu empresa." error={errors.name}>
              {(props) => <input {...props} className="pub-input" maxLength={60} autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); clear('name'); }} />}
            </Field>
          )}
        </div>

        <div className="pub-stack">
          {failure && <Notice tone="danger" icon={TriangleAlert} title={failure} live="alert"><p>No perdiste nada: tus datos siguen aquí.</p></Notice>}
          <ConsentCheck use="mostrar cómo se está ayudando" checked={lopdpConsent} onChange={(checked) => { setLopdpConsent(checked); clear('consent'); }} error={errors.consent} />
          <LegalLine />
          <Button type="submit" wide busy={progress !== null || photoBusy}>
            {progress !== null ? (progress < 100 && photos.length ? `Enviando… ${progress} %` : 'Enviando…') : failure ? 'Intentar otra vez' : 'Enviar'}
          </Button>
        </div>
      </div>
    </form>
  );
}
