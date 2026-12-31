import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { DeliveryReply } from '../../types/quickReports';
import DeliveryFeedback from '../DeliveryFeedback';
import { Button, Field, Notice } from '../design/ui';
import { clearTracking, hasSavedTracking, lookupTracking, normalizeTrackingKey, replyToDelivery, saveTracking, TRACKING_TTL, type TrackingState } from '../tracking';

type Result = { kind: 'live' | 'saved'; state: TrackingState };
type Query = { kind: 'idle' | 'loading' } | Result | { kind: 'error'; message: string };
type Save = 'idle' | 'saving' | 'saved' | 'error';
type Errors = Partial<Record<'id' | 'key', string>>;

const STATUS: Record<TrackingState['status'], string> = { nuevo: 'Recibido', en_atencion: 'En atención', resuelto: 'Resuelto' };
const when = new Intl.DateTimeFormat('es-EC', {
  timeZone: 'America/Guayaquil', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export default function Seguimiento() {
  const [id, setId] = useState('');
  const [key, setKey] = useState('');
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState<Query>({ kind: 'idle' });
  const [errors, setErrors] = useState<Errors>({});
  const [save, setSave] = useState<Save>('idle');
  const [stored, setStored] = useState(hasSavedTracking);
  const [replyError, setReplyError] = useState('');
  const [sending, setSending] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const request = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const saving = useRef(false);

  useEffect(() => () => {
    request.current += 1;
    controller.current?.abort();
  }, []);

  useEffect(() => {
    if (query.kind !== 'saved') return;
    const timer = window.setTimeout(() => {
      setQuery({ kind: 'error', message: 'La copia guardada caducó. Conéctate e intenta consultar otra vez.' });
      setStored(hasSavedTracking());
    }, Math.max(0, query.state.checkedAt + TRACKING_TTL - Date.now()));
    return () => window.clearTimeout(timer);
  }, [query]);

  const resetResult = () => {
    request.current += 1;
    controller.current?.abort();
    setQuery({ kind: 'idle' });
    setSending(false);
    setReplyError('');
    setSave('idle');
    setErrors({});
    setDeleted(false);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (query.kind === 'loading' || sending || saving.current) return;
    const found: Errors = {};
    if (!/^AY-[0-9A-F]{8}$/.test(id.trim().toUpperCase())) found.id = 'Escribe el código del pedido, como AY-1234ABCD.';
    if (!/^[0-9a-f]{32}$/.test(normalizeTrackingKey(key))) found.key = 'Escribe la clave completa de 32 letras y números. Puedes pegarla con guiones.';
    resetResult();
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const current = request.current;
    const active = new AbortController();
    controller.current = active;
    setQuery({ kind: 'loading' });
    try {
      const result = await lookupTracking(id, key, active.signal);
      if (request.current !== current) return;
      setStored(hasSavedTracking());
      if (result.kind === 'live' || result.kind === 'saved') {
        setQuery(result);
      } else {
        const message = result.kind === 'invalid'
          ? 'Revisa el código y la clave e intenta otra vez.'
          : result.kind === 'missing'
            ? 'No encontramos un pedido con ese código y esa clave. Revisa ambos e intenta otra vez.'
            : result.kind === 'limited'
              ? 'Hiciste varias consultas. Espera unos minutos y vuelve a intentar.'
              : 'No pudimos consultar el estado. Revisa tu conexión e intenta otra vez.';
        setQuery({ kind: 'error', message });
      }
    } catch {
      if (request.current === current) setQuery({ kind: 'error', message: 'No pudimos consultar el estado. Revisa tu conexión e intenta otra vez.' });
    }
  };

  const reply = async (response: DeliveryReply) => {
    if (query.kind !== 'live' || sending || saving.current) return;
    const current = ++request.current;
    const active = new AbortController();
    controller.current = active;
    setSending(true);
    setReplyError('');
    try {
      const result = await replyToDelivery(id, key, response, active.signal);
      if (current !== request.current) return;
      setStored(hasSavedTracking());
      setSave('idle');
      if (result.kind === 'live') setQuery(result);
      else if (result.kind === 'changed' || result.kind === 'missing') {
        setQuery({ kind: 'error', message: 'El pedido cambió o ya no está disponible. Consulta otra vez.' });
      } else setReplyError(result.kind === 'limited'
        ? 'Espera unos minutos y vuelve a intentarlo.'
        : 'No pudimos confirmar el envío. Revisa tu conexión y vuelve a intentarlo.');
    } catch {
      if (current === request.current) setReplyError('No pudimos confirmar el envío. Vuelve a intentarlo.');
    } finally {
      if (current === request.current) setSending(false);
    }
  };

  const keep = async () => {
    if (query.kind !== 'live' || sending || saving.current) return;
    saving.current = true;
    setDeleted(false);
    setSave('saving');
    let kept = false;
    try {
      kept = await saveTracking(id, key, query.state);
    } catch {
      kept = false;
    } finally {
      saving.current = false;
    }
    setStored(hasSavedTracking());
    setSave(kept ? 'saved' : 'error');
  };

  const forget = () => {
    if (saving.current || sending) return;
    request.current += 1;
    controller.current?.abort();
    setStored(!clearTracking());
    setDeleted(true);
    setSave('idle');
    if (query.kind === 'saved' || query.kind === 'loading') setQuery({ kind: 'idle' });
  };

  const clear = () => {
    if (saving.current) return;
    resetResult();
    setId('');
    setKey('');
    setVisible(false);
    form.current?.querySelector<HTMLInputElement>('input')?.focus();
  };

  if (globalThis.isSecureContext === false) {
    return (
      <div className="pub-stack">
        <h1 className="pub-h1" tabIndex={-1}>Consultar mi pedido</h1>
        <Notice tone="warn" title="Necesitas una conexión segura">
          <p>Abre este sitio con HTTPS antes de escribir tu clave privada.</p>
        </Notice>
      </div>
    );
  }

  const result = query.kind === 'live' || query.kind === 'saved' ? query : null;
  return (
    <div className="pub-tracking pub-stack pub-stack--loose">
      <div className="pub-stack">
        <h1 className="pub-h1" tabIndex={-1}>Consultar mi pedido</h1>
        <p>Usa el código y la clave privada que recibiste al pedir ayuda. No necesitas una cuenta.</p>
        <p className="pub-hint">Solo para pedidos de ayuda con seguimiento habilitado. Los reportes no tienen seguimiento.</p>
      </div>

      <form className="pub-stack" ref={form} onSubmit={submit} autoComplete="off" noValidate aria-busy={query.kind === 'loading'}>
        <Field label="Código del pedido" hint="Empieza por AY-, seguido de 8 letras y números." error={errors.id}>
          {(props) => <input {...props} className="pub-input" value={id} maxLength={32} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={save === 'saving'} onChange={(event) => { resetResult(); setId(event.target.value); }} />}
        </Field>
        <Field label="Clave privada" hint="Son 32 letras y números. Acepta espacios y guiones." error={errors.key}>
          {(props) => (
            <div className="pub-stack">
              <input {...props} className="pub-input" type={visible ? 'text' : 'password'} value={key} maxLength={96} autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={save === 'saving'} onChange={(event) => { resetResult(); setKey(event.target.value); }} />
              <div><Button variant="quiet" compact aria-controls={props.id} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? 'Ocultar clave' : 'Mostrar clave'}</Button></div>
            </div>
          )}
        </Field>
        <div className="pub-pair">
          <Button type="submit" disabled={sending} busy={query.kind === 'loading' || save === 'saving'}>{query.kind === 'loading' ? 'Consultando…' : 'Consultar estado'}</Button>
          <Button variant="quiet" busy={save === 'saving'} onClick={clear}>Limpiar consulta</Button>
        </div>
      </form>

      <div role="status" aria-live="polite" aria-atomic="true">
        {query.kind === 'loading' && <p>Consultando el estado del pedido…</p>}
        {result && <p className="pub-sr">{result.kind === 'saved' ? 'Copia guardada, sin confirmar ahora. ' : ''}Estado del pedido: {STATUS[result.state.status]}. Última actualización: {when.format(new Date(result.state.updated_at))}, hora de Ecuador continental.</p>}
      </div>
      {query.kind === 'error' && <Notice tone="warn" title="No pudimos mostrar el estado" live="alert"><p>{query.message}</p></Notice>}
      {Object.keys(errors).length > 0 && <p className="pub-sr" role="alert">Revisa los campos marcados antes de consultar.</p>}

      {result && (
        <section className="pub-tracking__result pub-stack" aria-label="Estado del pedido">
          {result.kind === 'saved' && <Notice tone="warn" title="Copia guardada, sin confirmar ahora"><p>No hay conexión con el servidor. El estado puede haber cambiado.</p></Notice>}
          <h2 className="pub-h2">{STATUS[result.state.status]}</h2>
          <p>Última actualización: <time dateTime={result.state.updated_at}>{when.format(new Date(result.state.updated_at))}</time>.</p>
          <p className="pub-hint">Hora de Ecuador continental (UTC−5).</p>
          {!result.state.receipt && <p>Este estado no confirma una entrega ni que la ayuda esté en camino.</p>}
          {result.kind === 'saved' ? (
            <div className="pub-stack">
              <p>Copia de la consulta del <time dateTime={new Date(result.state.checkedAt).toISOString()}>{when.format(result.state.checkedAt)}</time>.</p>
              <p>Caduca el <time dateTime={new Date(result.state.checkedAt + TRACKING_TTL).toISOString()}>{when.format(result.state.checkedAt + TRACKING_TTL)}</time>, hora de Ecuador continental.</p>
            </div>
          ) : (
            <div className="pub-stack">
              {result.state.status === 'resuelto' && (
                <DeliveryFeedback state={result.state} busy={sending} saving={save === 'saving'} error={replyError} onSend={reply} />
              )}
              <p className="pub-hint">Puedes guardar una sola copia cifrada en este dispositivo. Reemplaza la anterior y caduca 24 horas después de esta consulta. Tendrás que escribir el código y la clave para verla sin conexión.</p>
              <div><Button variant="quiet" disabled={sending} busy={save === 'saving'} onClick={() => void keep()}>{save === 'saving' ? 'Guardando copia…' : 'Guardar este estado por 24 horas'}</Button></div>
              <div role="status" aria-live="polite">
                {save === 'saved' && <p>Copia guardada de la consulta del {when.format(result.state.checkedAt)}. Caduca el {when.format(result.state.checkedAt + TRACKING_TTL)}, hora de Ecuador continental.</p>}
                {save === 'error' && <p>No pudimos guardar la copia en este dispositivo. Intenta otra vez.</p>}
              </div>
            </div>
          )}
        </section>
      )}

      <div className="pub-stack">
        {stored && <div><Button variant="quiet" disabled={sending} busy={save === 'saving'} onClick={forget}>Borrar copia guardada</Button></div>}
        <div role="status" aria-live="polite">{deleted && <p>{stored ? 'No pudimos borrar la copia. Intenta otra vez.' : 'Copia borrada de este dispositivo.'}</p>}</div>
        <p className="pub-hint">Esto no avisa al ECU 911. Si estás en peligro, <a className="pub-link" href="tel:911">llama al 911</a>.</p>
      </div>
    </div>
  );
}
