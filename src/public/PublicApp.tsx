import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, HandHeart, Map as MapIcon, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../components/PWAInstallButton';
import { useUiPreferences } from '../context/UiPreferencesContext';
import './design/tokens.css';
import './design/components.css';
import { askPosition, type Coords } from './data';
import { Call911 } from './design/ui';
import PendingReports from './PendingReports';
import CarriedRequests from './CarriedRequests';
import { useRelay, useRelayDelivery } from './relay';
import { MapBoundary } from './MapPanel';
import DondeHayAyuda from './views/DondeHayAyuda';
import Donar from './views/Donar';
import Home from './views/Home';
import About from './views/About';
import ReportForm from './views/ReportForm';
import Seguimiento from './views/Seguimiento';
import Mapa, { type Topic } from './views/Mapa';
import Muro from './views/Muro';
import Relevo from './views/Relevo';
import YaAyude from './views/YaAyude';

const Privacy = lazy(() => import('./Privacy'));
const Provincia = lazy(() => import('./views/Provincia'));
const DiaPorDia = lazy(() => import('./views/DiaPorDia'));
const Datos = lazy(() => import('./views/Datos'));
const Terminos = lazy(() => import('./views/Terminos'));
const Privacidad = lazy(() => import('./views/Privacidad'));

export const PUBLIC_VIEWS = {
  '': 'Pide ayuda, dona o reporta',
  ayuda: 'Necesito ayuda',
  seguimiento: 'Consultar mi pedido',
  'donde-hay-ayuda': 'Dónde hay ayuda',
  donar: 'Quiero donar',
  reportar: 'Reportar',
  mapa: 'Información',
  datos: 'Datos',
  vias: 'Vías afectadas',
  lluvia: 'Lluvia prevista',
  albergues: 'Albergues',
  alertas: 'Alertas',
  necesidades: 'Lo que se necesita',
  provincias: 'Tu provincia',
  'dia-por-dia': 'Día por día',
  'ya-ayude': 'Ya ayudé',
  muro: 'Así estamos ayudando',
  relevo: 'Lleva pedidos de ayuda',
  'quienes-somos': 'Quiénes somos',
  terminos: 'Términos de uso',
  privacidad: 'Política de privacidad',
} as const;
export type PublicView = keyof typeof PUBLIC_VIEWS;

/** Direcciones que abren el mapa con otro tema elegido. */
const TOPIC_OF: Partial<Record<PublicView, Topic>> = { mapa: 'vias', vias: 'vias', lluvia: 'lluvia', albergues: 'albergues', alertas: 'alertas', necesidades: 'necesidades' };
const NAV: PublicView[] = ['ayuda', 'donar', 'reportar', 'mapa'];
/** El menú de abajo, en el teléfono, tiene dos lados: hacer algo (pedir, donar, reportar) o informarse. */
const BAR = [['', 'Ayuda', HandHeart], ['mapa', 'Información', MapIcon]] as const;
/** Páginas del lado de la información. Las demás son del lado de la ayuda. */
const INFORMS: PublicView[] = ['mapa', 'vias', 'lluvia', 'alertas', 'albergues', 'provincias', 'dia-por-dia', 'datos'];
const CHROME = { paper: '#ffffff', sepia: '#fbf4e4', dark: '#0d131d' };

/** Ubicación para ordenar centros. Solo vive en memoria; no se envía a ningún lado. */
export interface Near { at: Coords | null; busy: boolean; error: string | null; ask: () => void; clear: () => void }

function useNear(): Near {
  const [state, setState] = useState<Pick<Near, 'at' | 'busy' | 'error'>>({ at: null, busy: false, error: null });
  return {
    ...state,
    ask: () => {
      setState({ at: null, busy: true, error: null });
      askPosition('Elige tu provincia en la lista.').then(
        (at) => setState({ at, busy: false, error: null }),
        (err: Error) => setState({ at: null, busy: false, error: err.message })
      );
    },
    clear: () => setState({ at: null, busy: false, error: null }),
  };
}

export default function PublicApp({ view, packet }: { view: PublicView; packet?: string }) {
  const { prefs, updatePref } = useUiPreferences();
  const online = useOnlineStatus();
  const near = useNear();
  const { serverKey } = useRelay();
  useRelayDelivery();
  const [privacy, setPrivacy] = useState(false);
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const dark = prefs.theme === 'dark';
  const informs = INFORMS.includes(view);
  /** La provincia elegida se conserva al pasar de un tema a otro. */
  const [province, setProvince] = useState('');
  // Al llenar un formulario no hay menú abajo: le quitaría espacio al teclado y sería fácil salirse sin querer.
  const writing = view === 'ayuda' || view === 'reportar';

  const focusHeading = () => main.current?.querySelector('h1')?.focus({ preventScroll: true });

  useEffect(() => {
    document.title = view ? `${PUBLIC_VIEWS[view]} | ayudaecuador.online` : `ayudaecuador.online | ${PUBLIC_VIEWS['']}`;
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    focusHeading();
  }, [view]);

  useEffect(() => {
    // El proveedor escribe su color en el mismo ciclo; este va después.
    queueMicrotask(() => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CHROME[prefs.theme]));
  }, [prefs.theme]);

  return (
    <>
      <div className={writing ? 'pub' : 'pub pub--bar'}>
        <button type="button" className="pub-btn pub-btn--primary pub-skip" onClick={focusHeading}>Ir al contenido</button>
        <header className="pub-header">
          <div className="pub-wrap pub-header__in">
            <a className="pub-brand" href="#" aria-current={view === '' ? 'page' : undefined}>ayudaecuador<wbr />.online</a>
            <nav className="pub-nav" aria-label="Principal">
              {NAV.map((v) => (
                <a key={v} href={`#${v}`} aria-current={v === (informs ? 'mapa' : view) ? 'page' : undefined}>{PUBLIC_VIEWS[v]}</a>
              ))}
            </nav>
            <Call911 compact />
          </div>
        </header>

        {!online && (
          <div className="pub-offline" role="status">
            <div className="pub-wrap"><WifiOff size={20} aria-hidden="true" /> Sin conexión. Ves lo último que se guardó.</div>
          </div>
        )}

        <main className="pub-main" ref={main}>
          <div className="pub-wrap">
            {writing && <a className="pub-back" href="#"><ArrowLeft size={20} aria-hidden="true" /> Inicio</a>}
            <PendingReports />
            {view !== 'relevo' && <CarriedRequests />}
            <MapBoundary>
              {view === '' && <Home />}
              {view === 'ayuda' && <ReportForm key="ayuda" kind="ayuda" />}
              {view === 'seguimiento' && <Seguimiento />}
              {view === 'reportar' && <ReportForm key="reporte" kind="reporte" />}
              {view === 'donde-hay-ayuda' && <DondeHayAyuda near={near} />}
              {view === 'donar' && <Donar near={near} />}
              {TOPIC_OF[view] && <Mapa key={view} near={near} initial={TOPIC_OF[view]} province={province} onProvince={setProvince} />}
              {view === 'provincias' && <Suspense fallback={<p role="status">Cargando…</p>}><Provincia province={province} onProvince={setProvince} /></Suspense>}
              {view === 'dia-por-dia' && <Suspense fallback={<p role="status">Cargando…</p>}><DiaPorDia near={near} province={province} onProvince={setProvince} /></Suspense>}
              {view === 'datos' && <Suspense fallback={<p role="status">Cargando…</p>}><Datos /></Suspense>}
              {view === 'ya-ayude' && <YaAyude />}
              {view === 'muro' && <Muro />}
              {view === 'relevo' && <Relevo packet={packet} />}
              {view === 'quienes-somos' && <About />}
              {view === 'terminos' && <Suspense fallback={<p role="status">Cargando…</p>}><Terminos /></Suspense>}
              {view === 'privacidad' && <Suspense fallback={<p role="status">Cargando…</p>}><Privacidad onOpenRights={() => setPrivacy(true)} /></Suspense>}
            </MapBoundary>
          </div>
        </main>

        <footer className="pub-footer">
          <div className="pub-wrap pub-footer__in">
            <nav aria-label="Más opciones">
              <a className="pub-link" href="#personas">Busco a una persona</a>
              <a className="pub-link" href="#datos">Datos para medios</a>
              <a className="pub-link" href="#muro">Así estamos ayudando</a>
              {serverKey && <a className="pub-link" href="#relevo">Llevar pedidos desde zonas sin señal</a>}
              <a className="pub-link" href="#quienes-somos">Quiénes somos</a>
              <a className="pub-link" href="#terminos">Términos de uso</a>
              <a className="pub-link" href="#privacidad">Privacidad</a>
              <button type="button" className="pub-link" onClick={() => setPrivacy(true)}>Tus datos y derechos</button>
              <a className="pub-link" href="#panel">Panel del equipo</a>
              <button type="button" className="pub-link" onClick={() => updatePref('theme', dark ? 'paper' : 'dark')}>
                {dark ? 'Pantalla clara' : 'Pantalla oscura'}
              </button>
            </nav>
            <p className="pub-soft">Red ciudadana. No reemplaza al ECU 911.</p>
          </div>
        </footer>
        {!writing && (
          <nav className="pub-bar" aria-label="Menú">
            {BAR.map(([v, name, Icon]) => (
              <a key={v} href={`#${v}`} aria-current={v === view ? 'page' : (v === 'mapa') === informs ? 'true' : undefined}>
                <Icon size={24} strokeWidth={2} aria-hidden="true" />
                {name}
              </a>
            ))}
          </nav>
        )}
        {/* Dentro de .pub: fuera de aquí la ventana pierde sus colores. */}
        {privacy && (
          <Suspense fallback={null}>
            <Privacy open onClose={() => setPrivacy(false)} />
          </Suspense>
        )}
      </div>
    </>
  );
}
