import { lazy, Suspense, useMemo, useState } from 'react';
import { CloudRain, House, Package, TrafficCone, TriangleAlert, Users, type LucideIcon } from 'lucide-react';
import { byDistance, useLayers, type LayerId } from '../data';
import { LoadError, Skeleton } from '../design/ui';
import { ItemList } from '../ItemList';
import { ReviewedStatus } from '../ReviewedStatus';
import { useOnlineStatus } from '../../components/PWAInstallButton';
import { MapPanel, useMapMode } from '../MapPanel';
import { alertPoints, roadPoints, shelterPoints } from '../keyPoints';
import { KeyPoints } from '../KeyPointsTable';
import { PlaceFilter } from '../PlaceFilter';
import type { Near } from '../PublicApp';
import { resolveDataSaverActive } from '../../lib/dataSaver';
import { ECUADOR_PROVINCES } from '../../types/sitedeck';

const Lluvia = lazy(() => import('./Lluvia'));

export type Topic = LayerId | 'lluvia';

const NO_POINT = 'No tenemos su punto exacto en el mapa. Búscalos por ciudad y provincia.';
/** Para informarse. Los que hablan de donar van aparte, en su propia página. */
const INFO: { id: Topic; name: string; icon: LucideIcon }[] = [
  { id: 'vias', name: 'Vías', icon: TrafficCone },
  { id: 'lluvia', name: 'Lluvia', icon: CloudRain },
  { id: 'alertas', name: 'Alertas', icon: TriangleAlert },
  { id: 'albergues', name: 'Albergues', icon: House },
];
const GIVE: typeof INFO = [
  { id: 'necesidades', name: 'Lo que se necesita', icon: Users },
  { id: 'centros', name: 'Centros', icon: Package },
];
const LAYERS: { id: LayerId; label: string; note: string; empty: string }[] = [
  { id: 'vias', label: 'Vías afectadas', note: 'Una vía puede abrirse o cerrarse en cualquier momento. Confirma antes de viajar.', empty: 'No tenemos vías cerradas registradas aquí. Confirma antes de viajar.' },
  { id: 'alertas', label: 'Alertas', note: 'Cubren zonas amplias, no un punto exacto.', empty: 'No tenemos alertas registradas aquí.' },
  { id: 'albergues', label: 'Albergues', note: 'No sabemos si todavía hay espacio.', empty: 'No tenemos albergues confirmados aquí.' },
  { id: 'centros', label: 'Centros de donación', note: '', empty: 'No tenemos centros en esta provincia.' },
  { id: 'necesidades', label: 'Lo que se necesita', note: '', empty: 'No tenemos pedidos registrados aquí.' },
];

function Legend() {
  return (
    <ul className="pub-legend" aria-label="Qué significa cada punto">
      <li><span className="pub-pin pub-pin--closed" aria-hidden="true">×</span> Cerrada</li>
      <li><span className="pub-pin pub-pin--trouble" aria-hidden="true">!</span> Con problemas</li>
    </ul>
  );
}

function AlertLegend() {
  return (
    <div>
      <ul className="pub-raincolors pub-raincolors--start" aria-label="Qué significa cada color">
        <li><span className="pub-rain__key pub-rain--muy_alto" aria-hidden="true" /> 3 alertas o más</li>
        <li><span className="pub-rain__key pub-rain--alto" aria-hidden="true" /> 1 o 2 alertas</li>
        <li><span className="pub-rain__key pub-rain--medio" aria-hidden="true" /> Alerta para toda la provincia</li>
      </ul>
      <p className="pub-item__meta">El color dice cuántas alertas hay, no qué tan graves son. Sin color también puede haber riesgo.</p>
    </div>
  );
}

/** Con un botón y no un enlace: el # ya dice en qué página está. */
function toList() {
  const list = document.getElementById('mapa-lista');
  list?.focus({ preventScroll: true });
  list?.scrollIntoView({ block: 'start' });
}

export default function Mapa({ near, initial, province, onProvince }: { near: Near; initial: Topic; province: string; onProvince: (p: string) => void }) {
  const layers = useLayers();
  const mapMode = useMapMode();
  const online = useOnlineStatus();
  const [topic, setTopic] = useState(initial);
  const rainy = topic === 'lluvia';
  const active: LayerId = rainy ? 'vias' : topic;
  const topics = GIVE.some((t) => t.id === initial) ? GIVE : INFO;
  const [selected, setSelected] = useState<string | null>(null);

  const spec = LAYERS.find((l) => l.id === active)!;
  const layer = layers[active];
  const { items: all, failed, retry } = layer;
  const reviewed = active === 'albergues' || active === 'necesidades';
  const fallback = reviewed && (!online || !!layer.fromCache || failed);
  const mode = reviewed && !online ? 'none' : mapMode;
  const sorted = useMemo(
    () => {
      const here = all && province ? all.filter((i) => i.provinces.includes(province)) : all;
      return here && near.at ? byDistance(here, near.at) : here;
    },
    [all, province, near.at]
  );
  const hasPoints = !!sorted?.some((i) => i.point);
  const zoned = !!sorted?.some((i) => i.zone || i.area);
  const offMap = hasPoints ? sorted!.filter((i) => !i.point).length : 0;
  const summary = { vias: roadPoints, alertas: alertPoints, albergues: shelterPoints }[active as string];
  const points = summary && sorted?.length ? summary(sorted, province) : null;
  const hiddenClosed = active === 'vias' && hasPoints ? sorted!.filter((i) => !i.point && i.state?.tone === 'danger').length : 0;
  const notice = offMap > 0 && (
    <p className="pub-map__missing">
      <strong>
        {offMap} de {sorted!.length} no {offMap === 1 ? 'sale' : 'salen'} en el mapa{hiddenClosed > 0 && ` (${hiddenClosed} ${hiddenClosed === 1 ? 'cerrada' : 'cerradas'})`}.
      </strong>{' '}
      <button type="button" className="pub-link" onClick={toList}>Mira la lista</button>
    </p>
  );

  const map = (
    <MapPanel
      mode={mode}
      items={sorted ?? []}
      fit={near.at ? 5 : undefined}
      province={province}
      from={near.at}
      selected={selected}
      onSelect={setSelected}
      label={`Mapa: ${spec.label.toLowerCase()}`}
      primaryAction
      always
      startOpen={!resolveDataSaverActive()}
      legend={active === 'vias' && hasPoints ? <Legend /> : active === 'alertas' && zoned ? <AlertLegend /> : undefined}
      notice={notice}
    />
  );

  return (
    <div className={`pub-split pub-mapa${(rainy ? mapMode : mode) === 'side' ? ' pub-split--map' : ''}`}>
      <div className="pub-split__side pub-stack pub-stack--loose">
        <h1 className="pub-h1" tabIndex={-1}>{topics === GIVE ? 'Dónde hace falta ayuda' : 'Qué está pasando'}</h1>
        <fieldset className="pub-field">
          <legend className="pub-label pub-layers__legend">Qué quieres ver</legend>
          <div className="pub-topics">
            {topics.map(({ id, name, icon: Icon }) => (
                <label className="pub-topic" key={id}>
                  <input
                    type="radio"
                    name="layer"
                    className="pub-sr"
                    checked={topic === id}
                    onChange={() => {
                      setTopic(id);
                      setSelected(null);
                    }}
                  />
                  <Icon size={24} strokeWidth={2} aria-hidden="true" />
                  {name}
                </label>
            ))}
          </div>
        </fieldset>
        <PlaceFilter
          tight
          nearby={!rainy}
          near={near}
          provinces={ECUADOR_PROVINCES}
          province={province}
          onProvince={(p) => {
            onProvince(p);
            setSelected(null);
          }}
        />
      </div>

      {rainy && (
        <Suspense fallback={<Skeleton rows={4} />}>
          <Lluvia province={province} onProvince={onProvince} side={mapMode === 'side'} onOpenAlerts={() => setTopic('alertas')} />
        </Suspense>
      )}

      {/* En el teléfono el mapa va antes de la lista; en pantalla grande, el orden del teclado es lista y luego mapa. */}
      {!rainy && mode === 'tap' && map}

      {!rainy && <section className="pub-stack" aria-labelledby="mapa-lista">
        <div className="pub-stack" style={{ gap: '0.375rem' }}>
          <h2 className="pub-h2" id="mapa-lista" tabIndex={-1} aria-live="polite">
            {spec.label}{province ? ` en ${province}` : near.at && hasPoints ? ' cerca de ti' : ''}
          </h2>
          {points && <KeyPoints points={points} />}
          {!points && spec.note && !!sorted?.length && <p className="pub-item__meta pub-prose">{spec.note}</p>}
          {(active === 'albergues' || active === 'necesidades') && !!sorted?.length && !hasPoints && <p className="pub-item__meta pub-prose">{NO_POINT}</p>}
          {mode !== 'none' && hasPoints && (
            <p className="pub-item__meta">
              {active === 'vias' ? 'La línea marca el tramo que nombra la fuente, no el punto exacto del daño.' : 'Al llegar, confirma con la dirección escrita.'}
            </p>
          )}
          {mode !== 'none' && active === 'alertas' && zoned && <p className="pub-item__meta">Toca un cantón pintado para ver sus alertas, o elige una de la lista para ver su zona.</p>}
          {mode !== 'none' && province && !zoned && <p className="pub-item__meta">Toca el mapa para saber en qué cantón y parroquia está un lugar.</p>}
          {near.at && hasPoints && <p className="pub-item__meta">Distancia en línea recta. Por carretera puede ser más.</p>}
          {near.at && !hasPoints && !!sorted?.length && <p className="pub-item__meta">No podemos ordenarlos por cercanía. Elige tu provincia.</p>}
        </div>
        {reviewed && <ReviewedStatus {...layer} available={all !== null} what={active === 'albergues' ? 'albergues' : 'necesidades'} />}
        {!reviewed && failed && <LoadError what="estos datos" onRetry={retry} />}
        {!sorted && !failed && (!reviewed || online) && <Skeleton rows={4} />}
        {sorted?.length === 0 && <p>{fallback ? `La copia disponible no tiene ${active === 'albergues' ? 'albergues' : 'pedidos'} registrados${province ? ` en ${province}` : ''}. Puede haber registros nuevos que aún no descargaste.` : spec.empty}</p>}
        {!!sorted?.length && (
          <ItemList key={active + province} items={sorted} from={near.at} page={10} selected={selected} onSelect={setSelected} follow={mode === 'side'} warnOld={reviewed} actionsEnabled={!reviewed || online} />
        )}
        {mode !== 'none' && hasPoints && (
          <p className="pub-item__meta">
            Ubicaciones: enlaces del Ministerio y{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© colaboradores de OpenStreetMap</a>.
          </p>
        )}
        {active === 'vias' && <p>¿Viste otra vía cerrada? <a href="#reportar">Repórtala</a>.</p>}
        {(active === 'centros' || active === 'necesidades') && <p><a href="#donar">Cómo donar</a></p>}
        {active === 'albergues' && <p>¿Necesitas dónde dormir? <a href="#ayuda">Pide ayuda</a>.</p>}
        {topics === INFO && <p><a href="#provincias">{province ? `Ver y compartir todo lo de ${province}` : 'Ver todo por provincia'}</a></p>}
      </section>}

      {!rainy && mode === 'side' && map}
    </div>
  );
}
