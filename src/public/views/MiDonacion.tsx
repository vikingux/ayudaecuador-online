import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Printer, TriangleAlert } from 'lucide-react';
import { ECUADOR_PROVINCES, NEED_CATEGORIES, type NeedCategory, type PriorityMatchItem } from '../../types/sitedeck';
import type { DonationTarget } from '../data';
import { svgToDataUrl } from '../../lib/svgToDataUrl';
import { Button, ButtonLink, ChoiceGroup, ConsentCheck, Field, LoadError, Notice } from '../design/ui';
import { DonationStatus, destination } from '../DonationStatus';
import LegalLine from '../LegalLine';
import { forgetMine, keepMine, readMine, type DonationLabel } from '../myDonations';

const GOODS: NeedCategory[] = ['agua', 'alimentos', 'saneamiento', 'ropa', 'albergue', 'medicina', 'veterinaria'];
const PER_SHEET = 6;
type Errors = Partial<Record<'category' | 'what' | 'quantity' | 'province' | 'origin' | 'center' | 'name' | 'consent', string>>;

function Select({ props, value, onChange, children }: { props: object; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <div className="pub-select">
      <select {...props} className="pub-input" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
      <ChevronDown size={24} aria-hidden="true" />
    </div>
  );
}

/** Una donación: dónde va, su código y la hoja para imprimir. */
function Ticket({ folio, what, onForget }: { folio: string; what: string; onForget: () => void }) {
  const [label, setLabel] = useState<DonationLabel | null>(null);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    if (!sheet) return;
    const close = () => setSheet(false);
    document.body.classList.add('printing-labels');
    window.addEventListener('afterprint', close);
    window.print();
    return () => {
      window.removeEventListener('afterprint', close);
      document.body.classList.remove('printing-labels');
    };
  }, [sheet]);

  return (
    <li className="pub-ticket pub-stack" aria-label={`Donación ${folio}`}>
      <p className="pub-label">{what}</p>
      <DonationStatus folio={folio} onLabel={setLabel} />
      {label && (
        <div className="pub-ticket__code">
          <img src={svgToDataUrl(label.qr_svg)} alt={`Código QR de ${folio}`} width={160} height={160} />
          <div className="pub-stack">
            <p className="pub-hint">{folio}</p>
            <Button compact icon={Printer} onClick={() => setSheet(true)}>Imprimir etiquetas</Button>
            <p className="pub-hint">Salen {PER_SHEET} por hoja, una para cada caja. Sin impresora, copia ese código a mano.</p>
          </div>
        </div>
      )}
      <div><button type="button" className="pub-link" onClick={onForget}>Quitar de este teléfono<span className="pub-sr">: {folio}</span></button></div>
      {sheet && label && createPortal(
        <div className="pub-labels" aria-hidden="true">
          {Array.from({ length: PER_SHEET }, (_, i) => (
            <div className="pub-labels__one" key={i}>
              <img src={svgToDataUrl(label.qr_svg)} alt="" />
              <p><strong>{folio}</strong></p>
              <p>Para {destination(label)}</p>
              <p>Escanea al recibir. ayudaecuador.online</p>
            </div>
          ))}
        </div>,
        document.body
      )}
    </li>
  );
}

export default function MiDonacion({ initialTarget }: { initialTarget?: DonationTarget }) {
  const [target, setTarget] = useState(initialTarget);
  const [mine, setMine] = useState(readMine);
  const [adding, setAdding] = useState(() => !!initialTarget || mine.length === 0);
  const [category, setCategory] = useState<NeedCategory | ''>('');
  const [what, setWhat] = useState('');
  const [quantity, setQuantity] = useState('');
  const [origin, setOrigin] = useState('');
  const [province, setProvince] = useState(initialTarget?.province ?? '');
  const [center, setCenter] = useState('');
  const manuallyChosen = useRef(false);
  const [centers, setCenters] = useState<PriorityMatchItem[] | null>(null);
  const [centersFailed, setCentersFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [show, setShow] = useState<'anonimo' | 'nombre'>('anonimo');
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const list = useRef<HTMLHeadingElement>(null);
  const sending = useRef(false);
  const clear = (key: keyof Errors) => setErrors(({ [key]: _, ...rest }) => rest);

  // Solo salen los centros que reciben eso en esa provincia.
  useEffect(() => {
    setCenter('');
    setCenters(null);
    setCentersFailed(false);
    if (!category || !province) return;
    const active = new AbortController();
    fetch('/api/v1/donations/match', {
      method: 'POST', signal: active.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, province, limit: 20, preferred_center_slug: target?.slug }),
    }).then(async (res) => {
      const body = await res.json();
      if (!res.ok || !Array.isArray(body.matches)) throw new Error('Respuesta no válida');
      if (active.signal.aborted) return;
      const choices = (body.matches as PriorityMatchItem[]).filter(m =>
        m.province === province && m.operational_status !== 'cerrado_temporal' && m.operational_status !== 'saturado'
      );
      setCenters(choices);
      if (target && !manuallyChosen.current && choices.some(m => m.center_slug === target.slug)) setCenter(target.slug);
    }).catch(() => !active.signal.aborted && setCentersFailed(true));
    return () => active.abort();
  }, [category, province, target, attempt]);

  // Si el teléfono ya guarda otras etiquetas, abre directamente el nuevo formulario.
  useEffect(() => {
    if (target && mine.length) {
      form.current?.focus({ preventScroll: true });
      form.current?.scrollIntoView({ block: 'start' });
    }
  }, [target, mine.length]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    const found: Errors = {};
    if (!category) found.category = 'Elige qué llevas.';
    if (what.trim().length < 4) found.what = 'Escribe qué va en la caja.';
    if (!quantity.trim()) found.quantity = 'Escribe cuánto llevas.';
    if (!origin) found.origin = 'Elige la provincia.';
    if (!province) found.province = 'Elige la provincia.';
    else if (category && !center) found.center = 'Elige el centro.';
    if (show === 'nombre' && name.trim().length < 3) found.name = 'Escribe el nombre que quieres mostrar.';
    if (show === 'nombre' && !consent) found.consent = 'Marca que aceptas para mostrar tu nombre.';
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
    manuallyChosen.current = true;
    sending.current = true;
    setBusy(true);
    try {
      const res = await fetch('/api/v1/donations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actor_type: 'persona', intent: 'donar_bienes', category, item_description: what.trim(), quantity: quantity.trim(),
          origin_province: origin, target_center_slug: center,
          balance_confirmed_at: centers?.find((c) => c.center_slug === center)?.balance?.confirmed_at,
          donor_public: show === 'nombre', donor_name: show === 'nombre' ? name.trim() : '',
          lopdp_consent_accepted: show === 'nombre' && consent,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.donation?.folio !== 'string') {
        setFailure(body?.error || 'No pudimos crear tu QR.');
        if (res.status === 409) setAttempt((n) => n + 1);
        return;
      }
      const made = { folio: body.donation.folio, what: `${what.trim()}: ${quantity.trim()}`, center: body.donation.target_center_name };
      setUnsaved(!keepMine(made));
      setMine((old) => [made, ...old]);
      setAdding(false);
      setCategory('');
      setWhat('');
      setQuantity('');
      setTarget(undefined);
      requestAnimationFrame(() => {
        list.current?.scrollIntoView({ block: 'start' });
        list.current?.focus({ preventScroll: true });
      });
    } catch {
      setFailure('No hay conexión. Inténtalo otra vez cuando tengas señal.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const provinces = ECUADOR_PROVINCES.map((p) => <option key={p}>{p}</option>);

  return (
    <div className="pub-stack pub-stack--loose">
      <div className="pub-stack pub-prose">
        <h1 className="pub-h1" tabIndex={-1}>Un QR para tu donación</h1>
        <p>Pégalo en la caja. Cuando el centro lo escanee, verás aquí que llegó. No necesitas cuenta ni dejar tu teléfono.</p>
      </div>

      {mine.length > 0 && (
        <section className="pub-stack" aria-labelledby="mis-donaciones">
          <h2 className="pub-h2" id="mis-donaciones" ref={list} tabIndex={-1}>{mine.length === 1 ? 'Tu donación' : 'Tus donaciones'}</h2>
          {unsaved && <Notice tone="warn" icon={TriangleAlert} title="Este teléfono no pudo guardarla"><p>Anota el código o imprime la etiqueta antes de salir.</p></Notice>}
          <ul className="pub-tickets">
            {mine.map((d) => (
              <Ticket key={d.folio} folio={d.folio} what={d.what} onForget={() => { forgetMine(d.folio); setMine((old) => old.filter((o) => o.folio !== d.folio)); }} />
            ))}
          </ul>
          <p className="pub-hint">La lista queda solo en este teléfono. Desde otro, escanea la etiqueta.</p>
          {!adding && (
            <div className="pub-row">
              <Button variant="quiet" onClick={() => setAdding(true)}>Crear otro QR</Button>
              <ButtonLink variant="quiet" href="#ya-ayude">Contar que ayudé</ButtonLink>
            </div>
          )}
        </section>
      )}

      {(adding || !mine.length) && (
        <form className="pub-form" ref={form} tabIndex={-1} onSubmit={submit} noValidate>
          <div className="pub-form__aside">
            <Notice tone="info" title="Aquí no recibimos dinero"><p>El QR ayuda a seguir la caja. Tú la llevas al centro.</p></Notice>
          </div>
          <div className="pub-form__steps">
            {target && !category && <p>Elegiste <strong>{target.name}, {target.province}</strong>. Indica qué llevas para comprobar si lo recibe.</p>}
            <ChoiceGroup legend="¿Qué llevas?" name="category" options={GOODS.map((id) => ({ id, label: NEED_CATEGORIES.find((c) => c.id === id)!.label }))} value={category} onChange={(id) => { setCategory(id as NeedCategory); clear('category'); }} error={errors.category} />
            <Field label="¿Qué va en la caja?" hint="Por ejemplo: arroz, atún y aceite." error={errors.what}>
              {(props) => <input {...props} className="pub-input" maxLength={240} value={what} onChange={(e) => { setWhat(e.target.value); clear('what'); }} />}
            </Field>
            <Field label="¿Cuánto?" hint="Por ejemplo: 3 cajas." error={errors.quantity}>
              {(props) => <input {...props} className="pub-input" maxLength={80} value={quantity} onChange={(e) => { setQuantity(e.target.value); clear('quantity'); }} />}
            </Field>
            <Field label="¿De qué provincia sale?" error={errors.origin}>
              {(props) => <Select props={props} value={origin} onChange={(v) => { setOrigin(v); clear('origin'); }}><option value="">Elige una</option>{provinces}</Select>}
            </Field>
            <Field label="¿En qué provincia está el centro?" error={errors.province}>
              {(props) => <Select props={props} value={province} onChange={(v) => { setTarget(undefined); setProvince(v); clear('province'); clear('center'); }}><option value="">Elige una</option>{provinces}</Select>}
            </Field>
            <div aria-live="polite">
              {category && province && !centers && !centersFailed && <p>Buscando centros…</p>}
              {centersFailed && <LoadError what="los centros" onRetry={() => setAttempt((n) => n + 1)} />}
              {centers && target && !center && !centers.some(c => c.center_slug === target.slug) && (
                <Notice tone="warn" title="Revisa el destino"><p>{target.name} no está disponible para esa donación. Elige otro centro o cambia lo que llevas.</p></Notice>
              )}
              {centers && !centers.length && <p>Ningún centro de {province} recibe eso. Prueba con otra provincia.</p>}
              {center && <p className="pub-hint">Antes de salir, confirma el horario y el cupo con el centro.</p>}
            </div>
            {!!centers?.length && (
              <Field label="¿A qué centro la llevas?" error={errors.center}>
                {(props) => (
                  <Select props={props} value={center} onChange={(v) => { manuallyChosen.current = true; setCenter(v); setFailure(null); clear('center'); }}>
                    <option value="">Elige uno</option>
                    {centers.map((c) => <option key={c.center_slug} value={c.center_slug}>{c.center_name}, {c.canton}</option>)}
                  </Select>
                )}
              </Field>
            )}
            <ChoiceGroup legend="¿Cómo quieres aparecer?" name="show" options={[{ id: 'anonimo', label: 'Anónimo' }, { id: 'nombre', label: 'Con nombre' }]} value={show} onChange={(id) => { setShow(id as typeof show); clear('name'); clear('consent'); }} />
            {show === 'nombre' && (
              <>
                <Field label="Nombre" hint="Tuyo, de tu grupo o de tu empresa. Sale en público cuando el centro reciba la caja." error={errors.name}>
                  {(props) => <input {...props} className="pub-input" maxLength={120} autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); clear('name'); }} />}
                </Field>
                <ConsentCheck use="mostrar quién donó" checked={consent} onChange={(v) => { setConsent(v); clear('consent'); }} error={errors.consent} />
              </>
            )}
            <div className="pub-stack">
              {failure && <Notice tone="danger" icon={TriangleAlert} title={failure} live="alert"><p>No perdiste nada: tus datos siguen aquí.</p></Notice>}
              <LegalLine />
              <Button type="submit" wide busy={busy}>{busy ? 'Creando…' : 'Crear mi QR'}</Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
