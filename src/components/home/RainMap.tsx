import { useMemo } from 'react';
import { RAIN_LEVELS, type RainLevel } from '../../data/rainLevels';
import type { Boundaries } from '../../public/boundaries';
import type { RainDay } from '../../public/data';
import { drawRain } from '../../public/rainMap';

const WORD: Record<RainLevel, string> = { muy_alto: 'muy alta', alto: 'alta', medio: 'media' };
export const rainColor = (level: RainLevel | null) => `pub-rain--${level ?? 'bajo'}`;

/** Solo la lluvia prevista, por cantón. Va aparte del mapa de alertas y siempre con la lista debajo. */
export default function RainMap({ province, label, limits, day, chosen, onChoose }: {
  province: string; label: string; limits: Boundaries; day: RainDay;
  /** Cantón marcado, y qué hacer al tocar otro. Son un atajo: la lista dice lo mismo. */
  chosen?: string; onChoose?: (canton: string) => void;
}) {
  const map = useMemo(() => drawRain(province, limits, day.cantons), [province, limits, day]);
  if (!map) return null;
  const counts = RAIN_LEVELS.flatMap((level) => {
    const n = day.cantons.filter((c) => c.level === level).length;
    return n ? [`${WORD[level]} en ${n} ${n === 1 ? 'cantón' : 'cantones'}`] : [];
  });
  const picked = map.areas.find((a) => a.canton === chosen);
  const below = !onChoose && day.cantons.some((c) => c.level === null);
  return (
    <figure className="pub-rain">
      <svg
        viewBox={`-3 -3 ${(map.width + 6).toFixed(1)} ${(map.height + 6).toFixed(1)}`}
        role="img"
        aria-label={`Mapa de la lluvia prevista en ${province}, ${label.toLowerCase()}: ${counts.join(', ') || 'ningún cantón llega al nivel medio'}. La lista de abajo dice cuáles.`}
      >
        {map.areas.map((a) => <path key={a.canton} d={a.path} className={rainColor(a.level)} onClick={onChoose && (() => onChoose(a.canton))} />)}
        <path d={map.cantonLines} className="pub-rain__line" />
        <path d={map.edge} className="pub-rain__edge" />
        {picked && <path d={picked.path} className="pub-rain__on" />}
        {map.labels.map((l) => <text key={l.text} x={l.x} y={l.y}>{l.text}</text>)}
      </svg>
      {below && <figcaption className="pub-item__meta">En gris, los cantones por debajo del nivel medio.</figcaption>}
    </figure>
  );
}
