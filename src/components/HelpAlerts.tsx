import { useEffect, useRef, useState } from 'react';
import { Bell, HandHeart } from 'lucide-react';
import { curatorAuthHeaders } from '../lib/curatorSession';
import { Notice } from '../public/design/ui';
import { Button } from './ui/admin';

export const HELP_ARRIVED = 'pedidos:llego';
export const HELP_CHANGED = 'pedidos:cambio';
const EVERY_MS = 30_000;

/** Campana del panel: pedidos de ayuda sin atender, y un aviso cuando llega otro. Funciona en cualquier sección. */
export default function HelpAlerts({ onOpen }: { onOpen: () => void }) {
  const [waiting, setWaiting] = useState(0);
  const [arrived, setArrived] = useState(false);
  const [review, setReview] = useState(false);
  const [stale, setStale] = useState(false);
  const seen = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    let asked = 0;
    const check = async () => {
      const turn = ++asked;
      try {
        const res = await fetch('/api/v1/quick-reports/summary', { headers: curatorAuthHeaders() });
        if (!res.ok) throw new Error(String(res.status));
        const { waiting: count, latest, review: checkDelivery } = (await res.json()) as { waiting: number; latest: string; review?: boolean };
        if (!alive || turn !== asked) return;
        setStale(false);
        setWaiting(count);
        if (!count) setArrived(false);
        // Al abrir el panel no se avisa: la campana ya dice cuántos hay.
        if (seen.current !== null && latest > seen.current) {
          setReview(!!checkDelivery);
          setArrived(true);
          window.dispatchEvent(new Event(HELP_ARRIVED));
        }
        if (seen.current === null || latest > seen.current) seen.current = latest;
      } catch {
        if (alive && turn === asked) setStale(true);
      }
    };
    void check();
    // También con la pestaña de fondo: el número sale en su título.
    const timer = window.setInterval(() => void check(), EVERY_MS);
    window.addEventListener(HELP_CHANGED, check);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(HELP_CHANGED, check);
    };
  }, []);

  useEffect(() => {
    if (!waiting) return;
    const title = document.title;
    document.title = `(${waiting}) ${title}`;
    return () => { document.title = title; };
  }, [waiting]);

  const open = () => {
    setArrived(false);
    onOpen();
  };
  const label = stale ? 'Pedidos de ayuda: no pudimos comprobar si hay nuevos'
    : waiting ? `Pedidos de ayuda sin atender: ${waiting}` : 'No hay pedidos de ayuda sin atender';

  return (
    <>
      <button type="button" className="adm-icon" aria-label={label} title={label} onClick={open}>
        <Bell size={22} aria-hidden="true" />
        {(stale || waiting > 0) && <span className={`adm-bell${stale ? ' adm-bell--stale' : ''}`} aria-hidden="true">{stale ? '?' : waiting > 99 ? '99+' : waiting}</span>}
      </button>
      {arrived && (
        <div className="adm-toast">
          <Notice tone="danger" icon={HandHeart} title={review ? 'Una entrega necesita revisión' : 'Llegó un pedido de ayuda'} live="alert">
            <p>{waiting === 1 ? 'Hay 1 sin atender.' : `Hay ${waiting} sin atender.`}</p>
            <div className="adm-actions">
              <Button compact onClick={open}>Ver pedidos</Button>
              <Button variant="quiet" compact onClick={() => setArrived(false)}>Cerrar</Button>
            </div>
          </Notice>
        </div>
      )}
    </>
  );
}
