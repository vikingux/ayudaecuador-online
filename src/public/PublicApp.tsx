import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../components/PWAInstallButton';
import { useUiPreferences } from '../context/UiPreferencesContext';
import './design/tokens.css';
import './design/components.css';
import { askPosition, type Coords, type LayerId } from './data';
import { Call911 } from './design/ui';
import { MapBoundary } from './MapPanel';
import Donar from './views/Donar';
import Home from './views/Home';
import About from './views/About';
import ReportForm from './views/ReportForm';
import Mapa from './views/Mapa';
import Muro from './views/Muro';
import YaAyude from './views/YaAyude';

const Privacy = lazy(() => import('./Privacy'));
const Provincia = lazy(() => import('./views/Provincia'));
const Datos = lazy(() => import('./views/Datos'));
const Terminos = lazy(() => import('./views/Terminos'));
const Privacidad = lazy(() => import('./views/Privacidad'));

export const PUBLIC_VIEWS = {
  '': 'Pide ayuda, dona o reporta',
  ayuda: 'Necesito ayuda',
  donar: 'Quiero donar',
  reportar: 'Reportar',
  mapa: 'Mapa',
  datos: 'Datos',
  vias: 'Vías afectadas',
  albergues: 'Albergues',
  alertas: 'Alertas',
  necesidades: 'Lo que se necesita',
  provincias: 'Tu provincia',
  'ya-ayude': 'Ya ayudé',
  muro: 'Así estamos ayudando',
  'quienes-somos': 'Quiénes somos',
  terminos: 'Términos de uso',
  privacidad: 'Política de privacidad',
} as const;
export type PublicView = keyof typeof PUBLIC_VIEWS;

/** Direcciones que abren el mapa con otra capa elegida. */
const LAYER_OF: Partial<Record<PublicView, LayerId>> = { mapa: 'centros', vias: 'vias', albergues: 'albergues', alertas: 'alertas', necesidades: 'necesidades' };
const NAV: PublicView[] = ['ayuda', 'donar', 'reportar', 'mapa', 'provincias'];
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

export default function PublicApp({ view }: { view: PublicView }) {
  const { prefs, updatePref } = useUiPreferences();
  const online = useOnlineStatus();
  const near = useNear();
  const [privacy, setPrivacy] = useState(false);
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const dark = prefs.theme === 'dark';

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
      <div className="pub">
        <button type="button" className="pub-btn pub-btn--primary pub-skip" onClick={focusHeading}>Ir al contenido</button>
        <header className="pub-header">
          <div className="pub-wrap pub-header__in">
            <a className="pub-brand" href="#" aria-current={view === '' ? 'page' : undefined}>ayudaecuador<wbr />.online</a>
            <nav className="pub-nav" aria-label="Principal">
              {NAV.map((v) => (
                <a key={v} href={`#${v}`} aria-current={v === (LAYER_OF[view] ? 'mapa' : view) ? 'page' : undefined}>{PUBLIC_VIEWS[v]}</a>
              ))}
              <a href="#panel">Panel</a>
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
            {view && <a className="pub-back" href="#"><ArrowLeft size={20} aria-hidden="true" /> Inicio</a>}
            <MapBoundary>
              {view === '' && <Home />}
              {view === 'ayuda' && <ReportForm key="ayuda" kind="ayuda" />}
              {view === 'reportar' && <ReportForm key="reporte" kind="reporte" />}
              {view === 'donar' && <Donar near={near} />}
              {LAYER_OF[view] && <Mapa key={view} near={near} initial={LAYER_OF[view]} />}
              {view === 'provincias' && <Suspense fallback={<p role="status">Cargando…</p>}><Provincia /></Suspense>}
              {view === 'datos' && <Suspense fallback={<p role="status">Cargando…</p>}><Datos /></Suspense>}
              {view === 'ya-ayude' && <YaAyude />}
              {view === 'muro' && <Muro />}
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
              <a className="pub-link" href="#provincias">Tu provincia</a>
              <a className="pub-link" href="#datos">Datos para medios e instituciones</a>
              <a className="pub-link" href="#muro">Así estamos ayudando</a>
              <a className="pub-link" href="#quienes-somos">Quiénes somos</a>
              <a className="pub-link" href="#terminos">Términos de uso</a>
              <a className="pub-link" href="#privacidad">Privacidad</a>
              <button type="button" className="pub-link" onClick={() => setPrivacy(true)}>Tus datos y derechos</button>
              <a className="pub-link" href="#panel">Panel de información y acceso del equipo</a>
              <button type="button" className="pub-link" onClick={() => updatePref('theme', dark ? 'paper' : 'dark')}>
                {dark ? 'Pantalla clara' : 'Pantalla oscura'}
              </button>
            </nav>
            <p className="pub-soft">Red ciudadana. No reemplaza al ECU 911.</p>
          </div>
        </footer>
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
