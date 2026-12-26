import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { INAMHI_TABLE, RAIN_CUTS, RAIN_LEVELS, type RainCuts, type RainLevel } from '../../data/rainLevels';
import { loadBoundaries, type Boundaries } from '../../public/boundaries';
import { formatWhen, useRain, type RainDay } from '../../public/data';
import { Notice, OutLink } from '../../public/design/ui';
import { More } from '../ui/admin';
import RainMap, { rainColor } from './RainMap';

export const LEVEL_LABEL: Record<RainLevel, string> = { muy_alto: 'Lluvia muy alta', alto: 'Lluvia alta', medio: 'Lluvia media' };

const dayFmt = new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', weekday: 'long', day: 'numeric', month: 'long' });
export const dayName = (date: string) => dayFmt.format(new Date(`${date}T12:00:00-05:00`)).replace(',', '');

/** El rango del nivel y no los milímetros de cada cantón: el modelo usa cuadros de unos 25 km y no da para tanto. */
export function range({ medio, alto, muy_alto: muyAlto }: RainCuts, level: RainLevel): string {
  if (level === 'muy_alto') return `${muyAlto}\u00a0mm o más`;
  return level === 'alto' ? `de ${alto} a ${muyAlto - 1}\u00a0mm` : `de ${medio} a ${alto - 1}\u00a0mm`;
}

const names = (items: RainDay['cantons']) => items.map((c) => c.canton).join(', ');

function Day({ province, label, day, cuts, limits }: { province: string; label: string; day: RainDay; cuts: RainCuts; limits: Boundaries | null }) {
  const sorted = [...day.cantons].sort((a, b) => a.canton.localeCompare(b.canton, 'es'));
  const below = sorted.filter((c) => c.level === null);
  return (
    <div className="pub-stack">
      <h3 className="pub-item__title">{label}, {dayName(day.date)}</h3>
      {limits && <RainMap province={province} label={label} limits={limits} day={day} />}
      {below.length < sorted.length && (
        <ul className="pub-stack">
          {RAIN_LEVELS.map((level) => {
            const items = sorted.filter((c) => c.level === level);
            return items.length > 0 && (
              <li key={level}>
                <p className={`pub-state${level === 'medio' ? '' : ' pub-state--warn'}`}>
                  <span className={`pub-rain__key ${rainColor(level)}`} aria-hidden="true" />
                  {LEVEL_LABEL[level]}: {range(cuts, level)}
                </p>
                <p className="pub-prose">{names(items)}</p>
              </li>
            );
          })}
        </ul>
      )}
      {below.length > 0 && (
        <More summary={below.length === sorted.length
          ? 'Ningún cantón llega al nivel medio. Ver los cantones'
          : `Ver ${below.length === 1 ? 'el cantón' : `los ${below.length} cantones`} por debajo del nivel medio`}
        >
          <p>{names(below)}</p>
        </More>
      )}
    </div>
  );
}

/** Los límites de la provincia elegida. Si no llegan, no hay mapa y queda la lista. */
export function useLimits(province: string, wanted: boolean): Boundaries | null {
  const [found, setFound] = useState<{ province: string; limits: Boundaries } | null>(null);
  useEffect(() => {
    if (!wanted) return undefined;
    let alive = true;
    loadBoundaries(province).then((limits) => alive && setFound({ province, limits }), () => {});
    return () => { alive = false; };
  }, [province, wanted]);
  return found?.province === province ? found.limits : null;
}

/** Lluvia prevista por cantón. Si no hay un pronóstico vigente no ocupa lugar ni dice nada. */
export default function RainForecast({ province, onOpenAlerts }: { province: string; onOpenAlerts: () => void }) {
  const rain = useRain(province);
  const limits = useLimits(province, !!rain);
  if (!rain) return null;
  const cuts = RAIN_CUTS[province];
  return (
    <section aria-labelledby="lluvia-title" className="pub-stack">
      <h2 id="lluvia-title" className="pub-h2">Lluvia prevista en {province}</h2>
      {rain.alerts.length > 0 && (
        <Notice tone={rain.alerts.some((a) => a.state?.tone === 'danger') ? 'danger' : 'warn'} icon={TriangleAlert} title="Primero, la alerta oficial del INAMHI">
          <ul className="pub-stack">
            {rain.alerts.map((a) => (
              <li key={a.id}>
                <p><strong>{a.title}.</strong> {a.state?.label}.</p>
                <p>{a.sub}</p>
              </li>
            ))}
          </ul>
          <button type="button" className="pub-link" onClick={onOpenAlerts}>Ver la alerta y sus indicaciones</button>
        </Notice>
      )}
      {!rain.alertsChecked && (
        <p className="pub-prose">
          No tenemos una lectura reciente de las alertas del INAMHI. <OutLink href="https://www.inamhi.gob.ec/">Ver la página del INAMHI</OutLink>
        </p>
      )}
      <p className="pub-prose">
        <strong>Es un pronóstico, no una alerta oficial.</strong> Dice cuánta lluvia puede caer en todo el día en cada cantón.
        Que se espere poca lluvia no significa que no haya peligro: el pronóstico no ve cada barrio ni cómo están los ríos y el suelo.
      </p>
      <div className="pub-provincia__feeds">
        <Day label="Hoy" day={rain.days[0]} cuts={cuts} limits={limits} province={province} />
        <Day label="Mañana" day={rain.days[1]} cuts={cuts} limits={limits} province={province} />
      </div>
      <More summary="Cómo se ponen los niveles">
        <p>
          Usamos la tabla de lluvia diaria del INAMHI. En {province}: media, {range(cuts, 'medio')}; alta, {range(cuts, 'alto')}; muy alta, {range(cuts, 'muy_alto')}.
          Un milímetro es un litro de agua por metro cuadrado.
        </p>
        <p>El INAMHI tiene un nivel más, «crítico», que también cuenta vientos y rayos. Este pronóstico solo trae lluvia, por eso no lo usa.</p>
        <p><OutLink href={INAMHI_TABLE}>Ver la tabla del INAMHI</OutLink></p>
      </More>
      <p className="pub-item__meta">
        Pronóstico leído: {formatWhen(rain.fetchedAt)}. Datos de <OutLink href="https://open-meteo.com/">Open-Meteo</OutLink> con
        licencia <OutLink href="https://creativecommons.org/licenses/by/4.0/deed.es">CC BY 4.0</OutLink>. Los niveles los pusimos nosotros.
      </p>
    </section>
  );
}
