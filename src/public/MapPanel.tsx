import { Component, lazy, Suspense, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Map as MapIcon, Navigation, ZoomOut } from 'lucide-react';
import { stateOf, type Item, type Point } from './data';
import { helpWords } from '../types/centerHelp';
import { Button, ButtonLink } from './design/ui';

const PublicOsmMap = lazy(() => import('./PublicOsmMap'));

/** Si el mapa falla, queda solo la lista hasta recargar la página. */
let mapFailed = false;
const listeners = new Set<() => void>();
const dropMap = () => {
  mapFailed = true;
  listeners.forEach((fn) => fn());
};

/**
 * Ningún fallo del mapa puede llevarse la página: pasa a solo lista y vuelve a dibujar.
 * Debe envolver algo que siga montado, porque el mapa también puede fallar al desmontarse.
 */
export class MapBoundary extends Component<{ children: ReactNode }, { failures: number; failed: boolean }> {
  state = { failures: 0, failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    dropMap();
    if (this.state.failures < 3) this.setState((s) => ({ failures: s.failures + 1, failed: false }));
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const wide = window.matchMedia('(min-width: 1024px)');

function subscribe(fn: () => void) {
  listeners.add(fn);
  wide.addEventListener('change', fn);
  return () => {
    listeners.delete(fn);
    wide.removeEventListener('change', fn);
  };
}

/** 'side': mapa junto a la lista · 'tap': botón «Ver mapa» · 'none': solo lista. */
export type MapMode = 'side' | 'tap' | 'none';
export const useMapMode = (): MapMode =>
  useSyncExternalStore(subscribe, () => (mapFailed ? 'none' : wide.matches ? 'side' : 'tap'));

interface MapPanelProps {
  mode: MapMode;
  items: Item[];
  /** Cuántos de los primeros puntos encuadrar (los más cercanos). */
  fit?: number;
  /** Provincia elegida: el mapa dibuja sus límites. */
  province?: string;
  from: Point | null;
  selected?: string | null;
  onSelect: (id: string | null) => void;
  label: string;
  /** En el teléfono, «Ver mapa» es la acción principal mientras el mapa está cerrado. */
  primaryAction?: boolean;
  /** En el teléfono, el mapa ya sale abierto y el botón para ocultarlo va debajo. */
  startOpen?: boolean;
  /** El mapa es lo principal de la página: se queda aunque no haya nada que marcar. */
  always?: boolean;
  /** Cuenta los albergues por cantón, tengan o no un punto exacto. */
  byCanton?: boolean;
  /** Qué significa cada punto. Va junto al mapa, siempre a la vista. */
  legend?: ReactNode;
  /** Lo que el mapa no muestra. Va encima, para que nadie crea que el mapa lo dice todo. */
  notice?: ReactNode;
}

export const MapPanel = (props: MapPanelProps) => <MapBoundary><Panel {...props} /></MapBoundary>;

/**
 * El mapa gasta datos: en el teléfono espera un toque, salvo donde es lo principal de la página (`startOpen`).
 * Una vez creado se esconde en vez de destruirse.
 */
function Panel({
  mode, items, from, fit, province, selected, onSelect, label, primaryAction, startOpen = false, always = false, byCanton = false, legend, notice,
}: MapPanelProps) {
  const [open, setOpen] = useState(startOpen);
  const [made, setMade] = useState(startOpen);
  const points = useMemo(
    () => items.flatMap((i) => (i.point
      ? [{ id: i.id, title: i.title, stretch: i.stretch, kind: byCanton || i.accepts || i.gives ? 'center' as const : i.state?.tone === 'danger' ? 'closed' as const : 'trouble' as const, ...i.point }]
      : [])),
    [items, byCanton]
  );
  const alerts = useMemo(() => items.filter((i) => i.zone || i.area), [items]);
  const zoned = alerts.length > 0;
  const alert = zoned ? items.find((i) => i.id === selected) : undefined;
  const road = items.find((i) => i.id === selected && i.route && i.provinces[0]);
  const route = useMemo(() => (road ? { ref: road.route!, province: road.provinces[0] } : undefined), [road?.route, road?.provinces[0]]);
  const routed = items.some((i) => i.route);
  if (mode === 'none') return null;
  const chosen = mode === 'tap' && items.find((i) => i.id === selected && (i.point || byCanton));
  const chosenState = chosen ? stateOf(chosen) : undefined;
  const visible = mode === 'side' || open;
  const toggle = mode === 'tap' && (
    <Button
      variant={primaryAction && !open ? 'primary' : 'quiet'}
      wide={!startOpen || !open}
      compact={startOpen && open}
      icon={MapIcon}
      aria-expanded={open}
      onClick={() => {
        setOpen(!open);
        setMade(true);
      }}
    >
      {open ? 'Ocultar mapa' : 'Ver mapa'}
    </Button>
  );
  return (
    <div className="pub-split__map pub-stack" hidden={mode === 'tap' && !always && !points.length && !zoned && !routed}>
      {!startOpen && toggle}
      {visible && notice}
      {(mode === 'side' || made) && (
        <div className="pub-map" role="region" aria-label={label} hidden={!visible}>
          <div className="pub-map__canvas">
            <Suspense fallback={null}>
              <PublicOsmMap points={points} from={from} fit={fit} province={province} zone={alert?.zone} area={alert?.area} alerts={alerts} shelters={byCanton ? items : undefined} route={route} selected={selected} onSelect={onSelect} wheelZoom={mode === 'side'} />
            </Suspense>
          </div>
          {/* Debajo del mapa, nunca encima: tapaba los botones de acercar */}
          {!!items.length && !points.length && !byCanton && !alert?.zone && !alert?.area && !route && (alert || !zoned) && (
            <p className="pub-map__card" role="status">
              {alert ? (alert.provinces.length ? 'Lee en la lista a qué lugares se refiere esta alerta.' : 'Esta alerta no nombra una provincia. Léela en la lista.') : 'Estos datos no tienen un punto exacto. Míralos en la lista.'}
            </p>
          )}
          {chosen && (
            <div className="pub-map__card" role="status">
              <p className="pub-item__title">{chosen.title}</p>
              {chosenState && <p className={`pub-state pub-state--${chosenState.tone}`}>{chosenState.label}</p>}
              {chosen.gives && <p className="pub-item__gives">{helpWords(chosen.gives)}</p>}
              <p className="pub-item__meta">{chosen.sub}</p>
              {chosen.gives && chosen.facts.filter(([label]) => label === 'Horario').map(([label, value]) => <p key={label}><strong>{label}:</strong> {value}</p>)}
              {chosen.action && (
                <div>
                  <ButtonLink variant="quiet" compact icon={Navigation} href={chosen.action.href} target="_blank" rel="noreferrer">
                    {chosen.action.label}
                  </ButtonLink>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {(legend || startOpen || alert) && (
        <div className="pub-map__foot">
          {visible && !alert && legend}
          {visible && alert && <p className="pub-item__title">{alert.title}</p>}
          {visible && alert && <Button variant="quiet" compact icon={ZoomOut} onClick={() => onSelect(null)}>Ver todas las alertas</Button>}
          {startOpen && toggle}
        </div>
      )}
    </div>
  );
}
