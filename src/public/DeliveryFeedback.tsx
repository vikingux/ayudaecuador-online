import { useState } from 'react';
import { useOnlineStatus } from '../components/PWAInstallButton';
import { DELIVERY_ANSWERS, MISSING_HELP, type DeliveryReply } from '../types/quickReports';
import { Button, ChoiceGroup, Notice } from './design/ui';
import type { TrackingState } from './tracking';

export default function DeliveryFeedback({ state, busy, saving, error, onSend }: {
  state: TrackingState;
  busy: boolean;
  saving: boolean;
  error: string;
  onSend: (reply: DeliveryReply) => void;
}) {
  const online = useOnlineStatus();
  const [answer, setAnswer] = useState<DeliveryReply['answer'] | ''>('');
  const [missing, setMissing] = useState<DeliveryReply['missing']>([]);

  if (state.receipt === 'confirmada') return <Notice tone="success" title="Confirmaste que recibiste todo" live="status" />;
  if (state.receipt === 'por_revisar') return (
    <Notice tone="info" title="Tu respuesta quedó pendiente de revisión" live="status">
      <p>El equipo la verá en el mismo pedido. Esto no confirma cuándo llegará la ayuda.</p>
    </Notice>
  );
  if (!online) return <p>Cuando tengas señal podrás responder si recibiste la ayuda.</p>;

  return (
    <form className="pub-stack" aria-busy={busy} onSubmit={event => {
      event.preventDefault();
      if (answer && !busy) onSend({ updated_at: state.updated_at, answer, missing: answer === 'recibio_parte' ? missing : [] });
    }}>
      <p>Tu respuesta es privada y opcional. Solo la verán coordinación y administración.</p>
      <fieldset className="pub-stack" disabled={busy}>
        <ChoiceGroup legend="¿Te llegó la ayuda?" name="delivery" value={answer}
          options={Object.entries(DELIVERY_ANSWERS).map(([id, label]) => ({ id, label }))}
          onChange={id => setAnswer(id as DeliveryReply['answer'])} />
        {answer === 'recibio_parte' && (
          <fieldset className="pub-field">
            <legend className="pub-legend">¿Qué te falta? (opcional)</legend>
            <div className="pub-choices">
              {(Object.keys(MISSING_HELP) as DeliveryReply['missing']).map(id => (
                <label key={id} className="pub-choice">
                  <input type="checkbox" checked={missing.includes(id)} onChange={e => {
                    const checked = e.target.checked;
                    setMissing(old => checked ? [...old, id] : old.filter(value => value !== id));
                  }} />
                  {MISSING_HELP[id]}
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </fieldset>
      <p className="pub-hint">Revisa tu respuesta antes de enviarla. Podrás responder de nuevo si el equipo vuelve a resolver el pedido.</p>
      <div><Button type="submit" disabled={!answer || saving} busy={busy}>{busy ? 'Enviando…' : 'Enviar respuesta'}</Button></div>
      {error && <Notice tone="warn" title={error} live="alert" />}
    </form>
  );
}
