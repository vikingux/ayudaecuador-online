import { useMemo, useState } from 'react';
import { Check, TrafficCone, TriangleAlert, X } from 'lucide-react';
import { ECUADOR_PROVINCES } from '../../types/sitedeck';
import { byDay, lookOf, readHistory } from '../history';
import { useApi } from '../data';
import { Button, LoadError, OutLink, Skeleton } from '../design/ui';
import { PlaceFilter } from '../PlaceFilter';
import type { Near } from '../PublicApp';

const ICON = { cerrada: X, problema: TrafficCone, alerta: TriangleAlert, bien: Check };
const WORD = { reabierta: 'Ya hay paso', terminada: 'Terminó la alerta' } as const;

/** Qué ha pasado con las vías y las alertas, por día y por provincia. */
export default function DiaPorDia({ near, province, onProvince }: { near: Near; province: string; onProvince: (p: string) => void }) {
  const { data, failed, retry } = useApi('/api/public/history', readHistory);
  // En todo el país un día ya es una lista larga
  const step = province ? 5 : 1;
  const [more, setMore] = useState(0);
  const shown = step * (more + 1);
  const days = useMemo(() => data && byDay(data, province), [data, province]);
  return (
    <div className="pub-stack pub-stack--loose pub-dias">
      <div className="pub-stack">
        <h1 className="pub-h1" tabIndex={-1}>Día por día{province && `: ${province}`}</h1>
        <p className="pub-prose">Las vías y alertas que hemos registrado, con la hora de la noticia. Puede faltar algo que no nos llegó.</p>
        <PlaceFilter tight nearby={false} near={near} provinces={ECUADOR_PROVINCES} province={province} onProvince={(p) => { onProvince(p); setMore(0); }} />
      </div>
      {failed && <LoadError what="la cronología" onRetry={retry} />}
      {!days && !failed && <Skeleton rows={5} />}
      {days?.length === 0 && <p>No tenemos nada registrado aquí. Eso no significa que no haya pasado nada.</p>}
      {days?.slice(0, shown).map((d) => (
        <section key={d.day} aria-label={d.day}>
          <h2 className="pub-h2">{d.day}</h2>
          <ol className="pub-dia">
            {d.events.map((e) => {
              const look = lookOf(e);
              const Icon = ICON[look];
              return (
                <li key={e.id}>
                  <span className={`pub-dia__dot pub-dia__dot--${look}`} aria-hidden="true"><Icon size={20} strokeWidth={2.5} /></span>
                  <div>
                    <time dateTime={e.at}>{e.hour}</time>
                    <strong>{e.change === 'registro' ? e.title : `${WORD[e.change]}: ${e.title}`}</strong>
                    <span className="pub-item__meta">
                      {!province && !e.title.includes(e.province) && `${e.province}. `}
                      {e.source ? <OutLink href={e.source.url} about={e.title}>{e.source.name ?? 'Ver la fuente'}</OutLink> : 'Lo confirmó el equipo.'}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {days && days.length > shown && <div><Button variant="quiet" onClick={() => setMore(more + 1)}>{province ? 'Ver días anteriores' : 'Ver el día anterior'}</Button></div>}
      <p><a href="#mapa">Ver cómo está ahora</a></p>
    </div>
  );
}
