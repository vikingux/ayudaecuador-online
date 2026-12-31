import { useEffect, useRef } from 'react';
import '../../index.css';
import CitizenHome from '../../components/home/CitizenHome';
import { OFFICIAL_ASAMBLEA_CENTERS } from '../../data/officialAsambleaCenters';
import { OFFICIAL_MTDH_CENTERS } from '../../data/officialMtdhCenters';
import { publishCenters } from '../../lib/centerConfirmation';
import type { PreviewCenter } from '../../types/sitedeck';
import { useApi } from '../data';

const BUNDLED: PreviewCenter[] = [...OFFICIAL_MTDH_CENTERS, ...OFFICIAL_ASAMBLEA_CENTERS];
const readCenters = (body: any): PreviewCenter[] => body.centers;
const go = (hash: string) => { window.location.hash = hash; };

// El fragmento no viaja al servidor: solo separa esta copia de la que usa la lista pública.
/** La situación provincia por provincia, con un mapa que funciona sin conexión. */
export default function Provincia({ province, onProvince }: { province: string; onProvince: (p: string) => void }) {
  const { data } = useApi('/api/public/centers#provincias', readCenters);
  const root = useRef<HTMLDivElement>(null);

  // La pantalla se descarga aparte: el título aún no existe cuando la app mueve el foco.
  useEffect(() => {
    root.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={root} className="pub adm adm-embed">
      <CitizenHome
        centers={publishCenters(data?.length ? data : BUNDLED)}
        province={province}
        onProvinceChange={onProvince}
        onDonate={() => go('donar')}
        onReport={() => go('reportar')}
        onVolunteer={() => go('voluntarios')}
        onOpenCenters={() => go('donar')}
        onOpenInfra={(tab) => go(tab === 'news' ? 'alertas' : 'vias')}
        onFocusCenter={(slug) => go(`centro-${slug}`)}
      />
    </div>
  );
}
