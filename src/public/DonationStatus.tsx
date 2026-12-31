import { useEffect, useReducer, useState } from 'react';
import { Check, Package, TriangleAlert } from 'lucide-react';
import { Button, LoadError, Notice } from './design/ui';
import { DONOR_STATUS, readLabel, type DonationLabel } from './myDonations';

/** Muchos centros ya llevan su provincia en el nombre. */
export const destination = ({ center, province }: DonationLabel) => (center.includes(province) ? center : `${center}, ${province}`);

/** Dónde va una donación, para quien la envió o quien escanea la caja. */
export function DonationStatus({ folio, onLabel }: { folio: string; onLabel?: (label: DonationLabel | null) => void }) {
  const [result, setResult] = useState<{ folio: string; label: DonationLabel | null; stale: boolean }>();
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const refresh = () => {
      if (navigator.onLine && document.visibilityState === 'visible') retry();
    };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  useEffect(() => {
    const active = new AbortController();
    readLabel(folio, active.signal).then((found) => {
      if (active.signal.aborted) return;
      setResult({ folio, label: found, stale: Boolean(found?.cached) });
      onLabel?.(found);
    }, () => {
      if (active.signal.aborted) return;
      setResult(last => ({ folio, label: last?.folio === folio ? last.label : null, stale: true }));
    });
    return () => active.abort();
  }, [folio, attempt, onLabel]);

  if (result?.folio !== folio) return <p role="status">Buscando la donación…</p>;
  const { label, stale } = result;
  if (stale && !label) return <LoadError what="el estado de la donación" onRetry={retry} />;
  if (!label) return <Notice tone="warn" icon={TriangleAlert} title="No encontramos esta donación" live="status"><p>Revisa el código {folio}.</p></Notice>;
  const { title, arrived } = DONOR_STATUS[label.status];
  return (
    <Notice tone={stale ? 'warn' : arrived ? 'success' : 'info'} icon={stale ? TriangleAlert : arrived ? Check : Package} title={title} live="status">
      <p>{arrived ? 'La recibió' : 'Destino'}: {destination(label)}.</p>
      {stale ? <>
        <p>Último estado guardado. No pudimos actualizarlo.</p>
        <div><Button variant="quiet" onClick={retry}>Volver a intentar</Button></div>
      </> : <p>{arrived ? 'Gracias por ayudar.' : 'Esto cambia cuando el centro escanea el código.'}</p>}
    </Notice>
  );
}
