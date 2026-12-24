import { Component, lazy, Suspense, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Map as MapIcon, Navigation } from 'lucide-react';
import type { Item, Point } from './data';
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
  onSelect: (id: string) => void;
  label: string;
}

export const MapPanel = (props: MapPanelProps) => <MapBoundary><Panel {...props} /></MapBoundary>;

/**
 * El mapa gasta datos: en el teléfono espera un toque, y una vez creado se esconde en vez de destruirse.
 */
function Panel({
  mode, items, from, fit, province, selected, onSelect, label,
}: MapPanelProps) {
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState(false);
  const points = useMemo(
    () => items.flatMap((i) => (i.point
      ? [{ id: i.id, title: i.title, stretch: i.stretch, kind: i.accepts || i.gives ? 'center' as const : i.state?.tone === 'danger' ? 'closed' as const : 'trouble' as const, ...i.point }]
      : [])),
    [items]
  );
  const zoned = items.some((i) => i.zone);
  const alert = zoned ? items.find((i) => i.id === selected) : undefined;
  if (mode === 'none') return null;
  const chosen = mode === 'tap' && items.find((i) => i.id === selected && i.point);
  const visible = mode === 'side' || open;
  return (
    <div className="pub-split__map pub-stack" hidden={mode === 'tap' && !points.length && !zoned}>
      {mode === 'tap' && (
        <Button
          variant="quiet"
          wide
          icon={MapIcon}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setMade(true);
          }}
        >
          {open ? 'Ocultar mapa' : 'Ver mapa'}
        </Button>
      )}
      {(mode === 'side' || made) && (
        <div className="pub-map" role="region" aria-label={label} hidden={!visible}>
          <div className="pub-map__canvas">
            <Suspense fallback={null}>
              <PublicOsmMap points={points} from={from} fit={fit} province={province} zone={alert?.zone} selected={selected} onSelect={onSelect} wheelZoom={mode === 'side'} />
            </Suspense>
          </div>
          {!points.length && !alert?.zone && (
            <p className="pub-map__note">
              {alert ? (alert.provinces.length ? 'Lee en la lista a qué lugares se refiere esta alerta.' : 'Esta alerta no nombra una provincia. Léela en la lista.') : zoned ? 'Elige una alerta de la lista para ver su zona.' : 'Estos datos no tienen un punto exacto. Míralos en la lista.'}
            </p>
          )}
          {chosen && (
            <div className="pub-map__card" role="status">
              <p className="pub-item__title">{chosen.title}</p>
              {chosen.state && <p className={`pub-state pub-state--${chosen.state.tone}`}>{chosen.state.label}</p>}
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
    </div>
  );
}
