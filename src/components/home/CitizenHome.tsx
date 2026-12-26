import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, HandHeart, LocateFixed, Megaphone, Users } from 'lucide-react';
import { useSituation } from '../../hooks/useSituation';
import { filterByProvince, normalizeText } from '../../lib/situation';
import { Button, Field, FieldError } from '../../public/design/ui';
import { ECUADOR_PROVINCES, type EmergencyAlertLevel, type PreviewCenter } from '../../types/sitedeck';
import EcuadorMap from './EcuadorMap';
import ExposedZones from './ExposedZones';
import ProvinceSheetBar from './ProvinceSheetBar';
import RainForecast from './RainForecast';
import { AlertList, PointList, RoadList, type ListedPoint } from './SituationLists';

interface CitizenHomeProps {
  centers: PreviewCenter[];
  province: string;
  onProvinceChange: (province: string) => void;
  onDonate: () => void;
  onReport: () => void;
  onVolunteer: () => void;
  onOpenCenters: () => void;
  onOpenInfra: (tab: 'roads' | 'news') => void;
  onFocusCenter: (slug: string) => void;
}

interface Coordinates {
  latitude: number;
  longitude: number;
}

const POINTS_PREVIEW = 6;
const LEVEL_ORDER: EmergencyAlertLevel[] = ['roja', 'naranja', 'amarilla', 'blanca', 'informativa'];

function distanceKm(a: Coordinates, b: Coordinates): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Lleva la vista y el foco del teclado o del lector de pantalla a la sección. */
function goToSection(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: 'start' });
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

export default function CitizenHome({
  centers,
  province,
  onProvinceChange,
  onDonate,
  onReport,
  onVolunteer,
  onOpenCenters,
  onOpenInfra,
  onFocusCenter,
}: CitizenHomeProps) {
  const { alerts, roads, reload } = useSituation();
  const [position, setPosition] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  /** Cada búsqueda tiene su número: una respuesta tardía no pisa lo que la persona eligió después. */
  const locationRequest = useRef(0);

  useEffect(
    () => () => {
      locationRequest.current += 1;
    },
    []
  );

  const openCenters = useMemo(
    () => centers.filter((center) => center.operational_status !== 'cerrado_temporal'),
    [centers]
  );
  const visibleAlerts = filterByProvince(alerts.items, province);
  const visibleRoads = filterByProvince(roads.items, province);

  const listed = useMemo<ListedPoint[]>(() => {
    const inScope = filterByProvince(openCenters, province);
    if (!position) return inScope.map((center) => ({ center, distanceKm: null }));
    return inScope
      .map((center) => ({ center, distanceKm: distanceKm(position, center) }))
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [openCenters, province, position]);

  const alertLevels = useMemo(() => {
    const levels = new Map<string, EmergencyAlertLevel>();
    for (const alert of alerts.items) {
      if (!alert.level) continue;
      for (const name of alert.provinces) {
        const key = normalizeText(name);
        const current = levels.get(key);
        if (!current || LEVEL_ORDER.indexOf(alert.level) < LEVEL_ORDER.indexOf(current)) {
          levels.set(key, alert.level);
        }
      }
    }
    return levels;
  }, [alerts.items]);

  const mapPoints = useMemo(
    () => openCenters.map((c) => ({ id: c.slug, latitude: c.latitude, longitude: c.longitude })),
    [openCenters]
  );
  const mapRoads = useMemo(
    () => roads.items.flatMap(({ id, latitude, longitude }) =>
      latitude === null || longitude === null ? [] : [{ id, latitude, longitude }]),
    [roads.items]
  );

  /** Vías de la lista que el mapa no puede mostrar: quien no ve la suya podría creer que está libre. */
  const unplaced = visibleRoads.filter((r) => r.latitude === null || r.longitude === null).length;

  const centersByProvince = useMemo(() => {
    const counts = new Map<string, number>();
    for (const center of openCenters) {
      const key = normalizeText(center.province);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [openCenters]);

  const selectProvince = (next: string) => {
    locationRequest.current += 1;
    setLocating(false);
    setPosition(null);
    setLocationError('');
    onProvinceChange(next);
  };

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setLocationError('Este navegador no comparte la ubicación. Elige tu provincia en la lista.');
      return;
    }
    const request = (locationRequest.current += 1);
    setLocating(true);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request !== locationRequest.current) return;
        setLocating(false);
        setPosition({ latitude: coords.latitude, longitude: coords.longitude });
        onProvinceChange('');
        window.requestAnimationFrame(() => goToSection('puntos'));
      },
      () => {
        if (request !== locationRequest.current) return;
        setLocating(false);
        setLocationError('No pudimos obtener tu ubicación. Elige tu provincia en la lista.');
      },
      { timeout: 10000, maximumAge: 300000 }
    );
  };

  const place = province || 'Ecuador';
  const counts = [
    { href: '#alertas', id: 'alertas', feed: alerts, value: visibleAlerts.length, one: 'alerta activa', many: 'alertas activas' },
    { href: '#vias', id: 'vias', feed: roads, value: visibleRoads.length, one: 'vía afectada', many: 'vías afectadas' },
    { href: '#puntos', id: 'puntos', feed: null, value: listed.length, one: 'punto de donación', many: 'puntos de donación' },
  ].map(({ feed, ...item }) => ({
    ...item,
    waiting: feed?.status === 'loading',
    missing: feed?.status === 'error' && feed.items.length === 0,
  }));
  const showPoints = Boolean(province || position);

  return (
    <div className="pub-provincia">
      <section aria-labelledby="home-title" className="pub-provincia__top">
        <div className="pub-stack">
          <h1 id="home-title" className="pub-h1" tabIndex={-1}>Qué pasa en tu provincia y cómo ayudar</h1>
          <p className="pub-prose pub-soft">
            Alertas, vías afectadas y puntos de donación con su fuente. Si hay vidas en riesgo, llama al 911.
          </p>
        </div>

        <div className="pub-stack">
          <div className="pub-provincia__place">
            <Field label="Provincia">
              {(props) => (
                <div className="pub-select">
                  <select {...props} className="pub-input" value={province} onChange={(event) => selectProvince(event.target.value)}>
                    <option value="">Todo Ecuador</option>
                    {ECUADOR_PROVINCES.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={24} aria-hidden="true" />
                </div>
              )}
            </Field>
            <Button
              variant="quiet"
              icon={LocateFixed}
              aria-describedby="home-location-note"
              busy={locating}
              onClick={() => !locating && locate()}
            >
              {locating ? 'Buscando…' : 'Puntos cerca de mí'}
            </Button>
            <div role="alert">
              <FieldError id="home-location-error">{locationError}</FieldError>
            </div>
          </div>
          <p id="home-location-note" className="pub-hint">Tu ubicación se usa solo en este dispositivo.</p>
        </div>

        <ul className="pub-news" aria-label={`Resumen de ${place}`}>
          {counts.map((item) => (
            <li key={item.id}>
              <a
                href={item.href}
                onClick={(event) => {
                  event.preventDefault();
                  goToSection(item.id);
                }}
                className="pub-news__row"
              >
                <span className="pub-news__name">
                  {item.waiting
                    ? `Cargando ${item.many}…`
                    : item.missing
                      ? `No pudimos cargar ${item.many}`
                      : `${item.value} ${plural(item.value, item.one, item.many)}`}
                </span>
                <ArrowRight size={22} strokeWidth={2.25} aria-hidden="true" />
              </a>
            </li>
          ))}
          <li className="pub-provincia__tomap">
            <a
              href="#mapa-provincia"
              onClick={(event) => {
                event.preventDefault();
                goToSection('mapa-provincia');
              }}
              className="pub-news__row"
            >
              <span className="pub-news__name">Ver en el mapa</span>
              <ArrowRight size={22} strokeWidth={2.25} aria-hidden="true" />
            </a>
          </li>
        </ul>
      </section>

      <div className="pub-provincia__feeds">
        <AlertList
          items={visibleAlerts}
          status={alerts.status}
          savedAt={alerts.savedAt}
          province={province}
          onRetry={reload}
          action={
            <button type="button" className="pub-link" onClick={() => onOpenInfra('news')}>
              Ver alertas y noticias
            </button>
          }
        />
        <RoadList
          items={visibleRoads}
          status={roads.status}
          savedAt={roads.savedAt}
          province={province}
          onRetry={reload}
          action={
            <button type="button" className="pub-link" onClick={() => onOpenInfra('roads')}>
              Ver o reportar vías
            </button>
          }
        />
      </div>

      {province && <RainForecast province={province} onOpenAlerts={() => onOpenInfra('news')} />}

      {province && <ExposedZones province={province} />}

      <section id="mapa-provincia" tabIndex={-1} aria-label="Mapa de provincias" className="pub-provincia__map scroll-mt-20 outline-none">
        <EcuadorMap
          points={mapPoints}
          roads={mapRoads}
          alertLevels={alertLevels}
          selectedProvince={province}
          onSelectProvince={selectProvince}
          summary={`Mapa de Ecuador con ${mapPoints.length} puntos de donación y ${mapRoads.length} vías o puentes afectados. Usa la lista de provincias para filtrar.`}
        />
        {unplaced > 0 && (
          <p className="pub-hint">
            {unplaced} {plural(unplaced, 'vía afectada no sale', 'vías afectadas no salen')} en este mapa porque la fuente no da el lugar exacto.{' '}
            <button type="button" className="pub-link" onClick={() => goToSection('vias')}>Mira la lista</button>
          </p>
        )}
      </section>

      <section id="puntos" tabIndex={-1} aria-labelledby="puntos-title" className="scroll-mt-20 outline-none">
        <div className="pub-provincia__head">
          <h2 id="puntos-title" className="pub-h2">
            {position ? 'Puntos de donación más cercanos' : province ? `Puntos de donación en ${province}` : 'Puntos de donación por provincia'}
          </h2>
          <button type="button" className="pub-link" onClick={onOpenCenters}>Ver directorio completo</button>
        </div>

        {showPoints ? (
          listed.length > 0 ? (
            <>
              <PointList points={listed.slice(0, POINTS_PREVIEW)} onOpen={onFocusCenter} />
              {listed.length > POINTS_PREVIEW && !position && (
                <div className="pt-5">
                  <Button variant="quiet" onClick={onOpenCenters}>Ver los {listed.length} puntos de {province}</Button>
                </div>
              )}
            </>
          ) : (
            <p className="pub-prose py-5">
              Todavía no hay puntos registrados en {province}. Prueba con una provincia vecina o usa «Puntos cerca de mí».
            </p>
          )
        ) : (
          <ul className="pub-provincia__index">
            {ECUADOR_PROVINCES.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  onClick={() => {
                    selectProvince(name);
                    window.requestAnimationFrame(() => goToSection('puntos'));
                  }}
                >
                  {name}
                  <span className="pub-soft">
                    {centersByProvince.get(normalizeText(name)) ?? 0}
                    <span className="pub-sr"> puntos</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="pub-provincia__actions">
        <Button icon={HandHeart} onClick={onDonate}>Donar insumos</Button>
        <Button variant="quiet" icon={Megaphone} onClick={onReport}>Reportar</Button>
        <Button variant="quiet" icon={Users} onClick={onVolunteer}>Ser voluntario</Button>
      </div>

      {province && (
        <ProvinceSheetBar
          province={province}
          centers={filterByProvince(openCenters, province)}
          roads={roads.status === 'error' && roads.items.length === 0 ? null : visibleRoads}
          alerts={alerts.status === 'error' && alerts.items.length === 0 ? null : visibleAlerts}
          partial={{ roads: roads.status === 'error', alerts: alerts.status === 'error' }}
          loading={[roads, alerts].some((feed) => feed.status === 'loading')}
        />
      )}
    </div>
  );
}
