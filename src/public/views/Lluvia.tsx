import { useEffect, useMemo, useState } from 'react';
import { TriangleAlert, ZoomOut } from 'lucide-react';
import { dayName, LEVEL_LABEL, range, useLimits } from '../../components/home/RainForecast';
import RainMap, { rainColor } from '../../components/home/RainMap';
import { projectLatLng } from '../../data/ecuadorProvinces';
import { INAMHI_TABLE, RAIN_CUTS, RAIN_LEVELS, type RainLevel } from '../../data/rainLevels';
import { formatWhen, useRain, type RainDay } from '../data';
import { Button, OutLink, Skeleton } from '../design/ui';
import { rainPoints } from '../keyPoints';
import { KeyPoints } from '../KeyPointsTable';
import { rainParts } from '../rainParts';

type Canton = RainDay['cantons'][number];
interface Drawing { viewBox: { width: number; height: number }; cantons: { province: string; canton: string; path: string }[] }

const DAYS = ['Hoy', 'Mañana'];
const SHORT: Record<RainLevel, string> = { muy_alto: 'Muy alta', alto: 'Alta', medio: 'Media' };
/** Ciudades para ubicarse, en las medidas del dibujo (scripts/cantones-dibujo.ts). */
const CITIES: [name: string, lat: number, lng: number][] = [
  ['Esmeraldas', 0.95, -79.62], ['Quito', -0.2, -78.5], ['Manta', -0.95, -80.72], ['Guayaquil', -2.19, -79.89], ['Cuenca', -2.9, -79.0], ['Loja', -3.99, -79.2],
];
const key = (c: { province: string; canton: string }) => `${c.province}|${c.canton}`;

let drawing: Promise<Drawing> | null = null;
const loadDrawing = () => (drawing ??= fetch('/geo/cantones-dibujo.json')
  .then((res) => {
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  })
  .catch((error) => {
    // Con mala señal se vuelve a intentar la próxima vez
    drawing = null;
    throw error;
  }));

function useDrawing(): Drawing | null {
  const [found, setFound] = useState<Drawing | null>(null);
  useEffect(() => {
    let alive = true;
    loadDrawing().then((d) => alive && setFound(d), () => {});
    return () => { alive = false; };
  }, []);
  return found;
}

/** Todo el país por cantón. Tocar uno acerca el mapa a su provincia; la lista y el filtro hacen lo mismo sin el mapa. */
function CountryMap({ day, label, onChoose }: { day: RainDay; label: string; onChoose: (canton: { province: string; canton: string }) => void }) {
  const map = useDrawing();
  const levels = useMemo(() => new Map(day.cantons.map((c) => [key(c), c.level])), [day]);
  if (!map) return <div className="pub-rainland pub-rainland--wait" />;
  return (
    <svg
      className="pub-rainland"
      viewBox={`0 0 ${map.viewBox.width} ${map.viewBox.height}`}
      role="img"
      aria-label={`Mapa de la lluvia prevista en Ecuador, ${label.toLowerCase()}. La lista de abajo dice los cantones.`}
    >
      {map.cantons.map((c) => (
        <path key={key(c)} d={c.path} className={rainColor(levels.get(key(c)) ?? null)} onClick={() => onChoose(c)} />
      ))}
      {CITIES.map(([name, lat, lng]) => {
        const at = projectLatLng(lat, lng);
        return at && (
          <g key={name} className="pub-rainland__city">
            <circle cx={at.x} cy={at.y} r="4" />
            <text x={at.x + 9} y={at.y}>{name}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** «Esmeraldas: Atacames, Muisne.» Las provincias con más cantones van primero. */
function Places({ cantons, province }: { cantons: Canton[]; province: string }) {
  const groups = new Map<string, string[]>();
  for (const c of cantons) groups.set(c.province, [...(groups.get(c.province) ?? []), c.canton]);
  if (province) return <p>{(groups.get(province) ?? []).join(', ')}</p>;
  return (
    <ul className="pub-rainplaces">
      {[...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es')).map(([name, list]) => (
        <li key={name}><strong>{name}:</strong> {list.join(', ')}</li>
      ))}
    </ul>
  );
}

/** Cuándo se espera más lluvia. Las barras comparan las partes del día entre sí; lo mismo lo dice el título. */
function When({ day, place, canton }: { day: RainDay; place: string; canton?: string }) {
  const found = rainParts(day, Date.now(), canton);
  if (!found) return null;
  const max = Math.max(...found.parts.map((p) => p.mm));
  return (
    <section className="pub-when" aria-labelledby="lluvia-cuando">
      <h3 className="pub-item__title" id="lluvia-cuando">{found.summary}</h3>
      <p className="pub-item__meta">{place}. Hora aproximada.</p>
      <ul>
        {found.parts.map((p) => (
          <li key={p.name} className={p.strong ? 'pub-when--strong' : undefined}>
            <strong>{p.name}</strong>
            <span className="pub-when__bar" aria-hidden="true"><i style={{ width: `${Math.max(2, (p.mm / max) * 100)}%` }} /></span>
            <span className="pub-item__meta">{p.hours}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Dónde se espera lluvia: el mapa arriba, la respuesta en una frase y los lugares debajo. */
export default function Lluvia({ province, onProvince, side, onOpenAlerts }: { province: string; onProvince: (p: string) => void; side: boolean; onOpenAlerts: () => void }) {
  const rain = useRain(province);
  const limits = useLimits(province || 'Manabí', !!rain && !!province);
  const [at, setAt] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);

  if (!rain) {
    return (
      <section className="pub-stack" aria-labelledby="mapa-lista">
        <h2 className="pub-h2" id="mapa-lista" tabIndex={-1}>Lluvia prevista{province && ` en ${province}`}</h2>
        {rain === undefined
          ? <Skeleton rows={4} />
          : <p>No tenemos un pronóstico al día. <OutLink href="https://www.inamhi.gob.ec/">Ver la página del INAMHI</OutLink></p>}
      </section>
    );
  }

  const day = rain.days[at];
  const label = DAYS[at];
  const by = (level: RainLevel) => day.cantons.filter((c) => c.level === level).sort((a, b) => a.canton.localeCompare(b.canton, 'es'));
  const less = day.cantons.filter((c) => c.level === null).sort((a, b) => a.canton.localeCompare(b.canton, 'es'));
  const picked = day.cantons.find((c) => key(c) === chosen);

  const pickedWhen = picked && rainParts(day, Date.now(), picked.canton)?.summary;

  const map = (
    <div className="pub-split__map pub-stack pub-rainmap">
      <fieldset className="pub-days">
        <legend className="pub-sr">Qué día</legend>
        {DAYS.map((name, i) => (
          <label className="pub-layer" key={name}>
            <input type="radio" name="dia" className="pub-sr" checked={at === i} onChange={() => setAt(i)} />
            {name}
          </label>
        ))}
      </fieldset>
      {province
        ? limits && <RainMap province={province} label={label} limits={limits} day={day} chosen={picked?.canton} onChoose={(canton) => setChosen(key({ province, canton }))} />
        : (
          <CountryMap
            day={day}
            label={label}
            onChoose={(c) => {
              setChosen(key(c));
              onProvince(c.province);
            }}
          />
        )}
      <ul className="pub-raincolors" aria-label="Qué significa cada color">
        {[...RAIN_LEVELS].reverse().map((level) => (
          <li key={level}><span className={`pub-rain__key ${rainColor(level)}`} aria-hidden="true" /> {SHORT[level]}</li>
        ))}
        <li><span className={`pub-rain__key ${rainColor(null)}`} aria-hidden="true" /> Menos</li>
      </ul>
      <p className="pub-item__meta" role="status">
        {picked && province
          ? <><strong>{picked.canton}:</strong> {picked.level ? LEVEL_LABEL[picked.level].toLowerCase() : 'menos lluvia que el nivel medio'}.{pickedWhen && ` ${pickedWhen}.`}</>
          : province ? 'Toca un cantón para ver su nivel.' : 'Toca el mapa para acercarte a una provincia.'}
      </p>
      {province && <div><Button variant="quiet" compact icon={ZoomOut} onClick={() => onProvince('')}>Ver todo el país</Button></div>}
    </div>
  );

  return (
    <>
      {!side && map}
      <section className="pub-stack" aria-labelledby="mapa-lista">
        <div className="pub-stack" style={{ gap: '0.375rem' }}>
          <h2 className="pub-h2" id="mapa-lista" tabIndex={-1} aria-live="polite">Lluvia prevista{province && ` en ${province}`}</h2>
          <p className="pub-item__meta">{label}, {dayName(day.date)}</p>
        </div>
        <KeyPoints points={rainPoints(rain.days, at, province)} />
        {province && <When day={day} place={picked?.canton ?? province} canton={picked?.canton} />}
        {rain.alerts.length > 0 && (
          <p className="pub-rainalert">
            <TriangleAlert size={22} strokeWidth={2.25} aria-hidden="true" />
            <span>
              <strong>Alerta oficial del INAMHI:</strong> {rain.alerts[0].title}. {rain.alerts[0].state?.label}.{' '}
              <button type="button" className="pub-link" onClick={onOpenAlerts}>Ver la alerta</button>
            </span>
          </p>
        )}
        {!rain.alertsChecked && (
          <p>No tenemos una lectura reciente de las alertas del INAMHI. <OutLink href="https://www.inamhi.gob.ec/">Ver la página del INAMHI</OutLink></p>
        )}
        {RAIN_LEVELS.map((level) => by(level).length > 0 && (
          <details className="pub-rainlevel" key={level}>
            <summary>
              <span className={`pub-rain__key ${rainColor(level)}`} aria-hidden="true" />
              {LEVEL_LABEL[level]}{province && `: ${range(RAIN_CUTS[province], level)}`}
              <span className="pub-layer__count">{by(level).length}</span>
            </summary>
            <Places cantons={by(level)} province={province} />
          </details>
        ))}
        {less.length > 0 && (
          <details className="pub-rainlevel">
            <summary>
              <span className={`pub-rain__key ${rainColor(null)}`} aria-hidden="true" />
              Donde se espera menos lluvia
              <span className="pub-layer__count">{less.length}</span>
            </summary>
            <Places cantons={less} province={province} />
          </details>
        )}
        <details className="pub-rainlevel">
          <summary>De dónde sale</summary>
          <p>
            Es la lluvia de todo el día en cada cantón. Los niveles son los de la <OutLink href={INAMHI_TABLE}>tabla del INAMHI</OutLink>, que
            cambian entre la Costa, la Sierra y la Amazonía.
          </p>
          <p>
            Leído: {formatWhen(rain.fetchedAt).toLowerCase()}. Datos de <OutLink href="https://open-meteo.com/">Open-Meteo</OutLink>,
            licencia <OutLink href="https://creativecommons.org/licenses/by/4.0/deed.es">CC BY 4.0</OutLink>. Límites
            aproximados del Ministerio de Gobierno (CC BY).
          </p>
        </details>
      </section>
      {side && map}
    </>
  );
}
