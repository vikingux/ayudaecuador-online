import { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { askingFirst, byDistance, GENERAL_GOODS, useCenters, useReviewed, type DonationTarget } from '../data';
import { Button, ButtonLink, Skeleton } from '../design/ui';
import { ItemList } from '../ItemList';
import { ReviewedStatus } from '../ReviewedStatus';
import { useOnlineStatus } from '../../components/PWAInstallButton';
import { MapPanel, useMapMode } from '../MapPanel';
import { PlaceFilter } from '../PlaceFilter';
import type { Near } from '../PublicApp';

export default function Donar({ near, onDonate }: { near: Near; onDonate: (target: DonationTarget) => void }) {
  const centers = useCenters();
  const reviewed = useReviewed();
  const wanted = reviewed.data?.necesidades.filter((n) => n.donatable) ?? [];
  const online = useOnlineStatus();
  const fallback = !online || reviewed.fromCache || reviewed.failed;
  const mode = useMapMode();
  const [province, setProvince] = useState('');

  const [selected, setSelected] = useState<string | null>(null);

  const provinces = [...new Set(centers.map((c) => c.provinces[0]))];
  const found = useMemo(
    () => (province ? askingFirst(centers.filter((c) => c.provinces[0] === province)) : near.at ? byDistance(centers, near.at) : askingFirst(centers)),
    [centers, province, near.at]
  );

  const map = (
    <MapPanel mode={mode} items={found} fit={near.at ? 5 : undefined} province={province} from={near.at} selected={selected} onSelect={setSelected} label="Mapa de centros de donación" />
  );

  return (
    <div className={`pub-split${mode === 'side' ? ' pub-split--map' : ''}`}>
      <div className="pub-split__side pub-stack pub-stack--loose">
        <div className="pub-stack">
          <h1 className="pub-h1" tabIndex={-1}>Quiero donar</h1>
          <p>Lleva tu donación a uno de estos centros. Aquí no recibimos dinero.</p>
        </div>
        <PlaceFilter near={near} provinces={provinces} province={province} onProvince={(p) => {
            setProvince(p);
            setSelected(null);
          }} />
        {GENERAL_GOODS.length > 0 && (
          <section className="pub-stack" aria-labelledby="donar-que">
            <h2 className="pub-h2" id="donar-que">Qué llevar</h2>
            <ul className="pub-bullets">
              {GENERAL_GOODS.map((a) => <li key={a}><Check size={20} strokeWidth={2.75} aria-hidden="true" /> {a}</li>)}
            </ul>
            <p className="pub-item__meta">Si un centro recibe otras cosas o pide algo en especial, lo dice en la lista.</p>
          </section>
        )}
      </div>

      {/* En el teléfono el botón del mapa va antes de la lista; en pantalla grande, el orden del teclado es lista y luego mapa. */}
      {mode === 'tap' && map}

      <div className="pub-stack pub-stack--loose">
        <section className="pub-stack" aria-labelledby="donar-centros">
          <h2 className="pub-h2" id="donar-centros" aria-live="polite">
            {province ? `Centros en ${province}` : near.at ? 'Los más cercanos a ti' : 'Centros de donación'}
          </h2>
          {mode !== 'none' && <p className="pub-item__meta">Al llegar, confirma con la dirección escrita.</p>}
          {near.at && <p className="pub-item__meta">Distancia en línea recta. Por carretera puede ser más.</p>}
          <ItemList key={province + !!near.at} items={found} from={near.at} page={5} selected={selected} follow={mode === 'side'}
            extraAction={({ donationTarget }) => online && donationTarget && (
              <Button variant="quiet" compact onClick={() => onDonate(donationTarget)}>
                Donar aquí<span className="pub-sr"> en {donationTarget.name}</span>
              </Button>
            )}
          />
        </section>

        <section className="pub-stack" aria-labelledby="donar-pedidos">
          <h2 className="pub-h2" id="donar-pedidos">Lo que están pidiendo</h2>
          <ReviewedStatus {...reviewed} available={reviewed.data !== null} what="pedidos" />
          {!reviewed.data && !reviewed.failed && online && <Skeleton rows={1} />}
          {wanted.length > 0 && <ItemList items={wanted} page={5} warnOld actionsEnabled={online} />}
          {reviewed.data && !wanted.length && <p>{fallback ? 'La copia disponible no tiene pedidos de donaciones. Puede haber pedidos nuevos que aún no descargaste.' : 'No tenemos pedidos de donaciones registrados.'}</p>}
        </section>
        <section className="pub-stack" aria-labelledby="donar-qr">
          <h2 className="pub-h2" id="donar-qr">Entérate cuando llegue</h2>
          <p>Pega un código QR en tu caja. Cuando el centro la reciba, lo verás aquí. Puede ser anónimo.</p>
          <div><ButtonLink variant="quiet" href="#mi-donacion">Crear mi QR</ButtonLink></div>
        </section>
        <section className="pub-stack" aria-labelledby="donar-listo">
          <h2 className="pub-h2" id="donar-listo">¿Ya ayudaste?</h2>
          <p>Vale igual si lo llevaste a un centro o directo a una familia. Sube una foto y cuéntanos.</p>
          <div><ButtonLink variant="quiet" href="#ya-ayude">Contar que ayudé</ButtonLink></div>
        </section>
        <div className="pub-stack" style={{ gap: 0, justifyItems: 'start' }}>
          <a className="pub-link" href="#necesidades">Ver en el mapa lo que se necesita</a>
        </div>
      </div>

      {mode === 'side' && map}
    </div>
  );
}
