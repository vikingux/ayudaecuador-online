import { useState } from 'react';
import { Check, Clock, TriangleAlert } from 'lucide-react';
import { Button, Notice } from './design/ui';
import PendingCopy from './PendingCopy';
import { saveDraft } from './views/ReportForm';
import { readPending, removePending, sendPending, usePending, type PendingReport } from './pending';

const when = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function Item({ item, sending }: { item: PendingReport; sending: boolean }) {
  const [failure, setFailure] = useState('');
  const name = item.kind === 'ayuda' ? 'pedido de ayuda' : 'reporte';
  const forget = () => void removePending(item.key).catch(() => {});

  /** Vuelve al formulario con lo escrito. Las fotos hay que elegirlas otra vez. La copia queda hasta que se envíe la corregida. */
  const fix = async () => {
    const p = await readPending(item.key).catch((): Record<string, unknown> => ({}));
    const text = (k: string) => (typeof p[k] === 'string' ? p[k] as string : '');
    const at = typeof p.latitude === 'number' && typeof p.longitude === 'number' ? { lat: p.latitude, lng: p.longitude, accuracy: 0 } : null;
    const draft = {
      topic: text('topic'), province: text('province'), place: text('place'), details: text('details'), phone: text('phone'), at,
      consent: p.lopdp_consent_accepted === true, fixes: item.key,
    };
    if (!draft.topic || !saveDraft(item.kind, draft)) {
      setFailure('No pudimos abrirlo para corregirlo. La copia sigue en este teléfono.');
      return;
    }
    window.location.hash = item.kind === 'ayuda' ? 'ayuda' : 'reportar';
    window.location.reload();
  };

  if (item.sent) {
    return (
      <Notice tone="success" icon={Check} title={`Tu ${name} ya llegó`} live="status">
        <p>Tu código: <strong>{item.sent.id}</strong>. Anótalo.</p>
        {item.sent.no_photos && <p>Las fotos no se guardaron. Lo que escribiste sí llegó.</p>}
        <div><Button variant="quiet" compact onClick={forget}>Ya lo anoté</Button></div>
      </Notice>
    );
  }
  return (
    <Notice
      tone={item.error ? 'danger' : 'warn'}
      icon={item.error || item.unreadable ? TriangleAlert : Clock}
      title={item.error ? `No se pudo enviar tu ${name}`
        : item.unreadable ? `No pudimos abrir la copia de tu ${name}`
        : `Falta confirmar la entrega de tu ${name}`}
      live="status"
    >
      <p>
        {item.error
          ? `${item.error} Corrígelo y envíalo otra vez. Tendrás que elegir las fotos de nuevo.`
          : item.unreadable
            ? 'No sabemos si llegó. La copia sigue en este teléfono y volveremos a intentarlo. Si todavía hace falta, llena un formulario nuevo y después borra esta copia.'
            : `Una copia quedó en este teléfono el ${when.format(new Date(item.saved_at))}. Se enviará cuando vuelva la señal, con esta página abierta.`}
      </p>
      <PendingCopy id={item.key}>
        {item.error
          ? <Button variant="quiet" compact onClick={() => void fix()}>Corregir</Button>
          : <Button variant="quiet" compact busy={sending} onClick={() => void sendPending().catch(() => {})}>{sending ? 'Enviando…' : 'Enviar ahora'}</Button>}
      </PendingCopy>
      {failure && <p role="alert">{failure}</p>}
    </Notice>
  );
}

/** Lo que espera en el teléfono se ve en todas las páginas: nadie debe creer que ya llegó. */
export default function PendingReports() {
  const { items, sending, storageError } = usePending();
  if (!items.length && !storageError) return null;
  return (
    <section className="pub-stack" aria-label="Lo que enviaste" style={{ marginBottom: 'var(--pub-s4)' }}>
      {storageError && (
        <Notice tone="warn" title="No pudimos consultar todos los envíos guardados" live="status">
          <p>Revisa el almacenamiento del navegador. Si tienes el sitio abierto en otras pestañas, ciérralas y vuelve a intentarlo.</p>
        </Notice>
      )}
      {items.map((i) => <Item key={i.key} item={i} sending={sending} />)}
    </section>
  );
}
