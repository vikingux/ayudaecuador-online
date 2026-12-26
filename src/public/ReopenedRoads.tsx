import { CircleCheck } from 'lucide-react';
import type { Item } from './data';
import { OutLink } from './design/ui';

/** Vías que estaban cerradas y ya tienen paso, con su hora y su fuente. */
export function ReopenedRoads({ items }: { items: Item[] }) {
  if (!items.length) return null;
  return (
    <details className="pub-rainlevel pub-reopened">
      <summary>
        <CircleCheck size={22} strokeWidth={2.25} aria-hidden="true" />
        Ya se puede pasar
        <span className="pub-layer__count">{items.length}</span>
      </summary>
      <div className="pub-stack">
        <ul className="pub-stack" aria-label="Vías reabiertas">
          {items.map((i) => (
            <li key={i.id}>
              <strong>{i.title}</strong>
              <span className="pub-item__meta">{i.sub}{!i.source && '. Lo confirmó el equipo.'}</span>
              {i.source && <OutLink href={i.source} about={i.title}>Ver la fuente</OutLink>}
            </li>
          ))}
        </ul>
        <p className="pub-item__meta">Puede volver a cerrarse si sigue lloviendo.</p>
      </div>
    </details>
  );
}
