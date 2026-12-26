import { Component, lazy, Suspense, useSyncExternalStore, type ReactNode } from 'react';
import { isAppPath, isPanelHash } from './lib/appRoutes';
import { RELAY_HASH } from './lib/relayPacket';
import NotFound from './public/NotFound';
import PublicApp, { PUBLIC_VIEWS, type PublicView } from './public/PublicApp';

const AdminApp = lazy(() => import('./AdminApp'));

const readLocation = () => `${window.location.pathname}#${window.location.hash.replace(/^#/, '')}`;
const onLocation = (fn: () => void) => {
  window.addEventListener('hashchange', fn);
  window.addEventListener('popstate', fn);
  return () => {
    window.removeEventListener('hashchange', fn);
    window.removeEventListener('popstate', fn);
  };
};

/** Si el panel no se puede descargar (sin red), se explica en vez de dejar la pantalla en blanco. */
class PanelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="pub">
        <main className="pub-wrap pub-main pub-stack">
          <h1 className="pub-h1">No pudimos abrir esta página</h1>
          <p>Revisa tu conexión e inténtalo otra vez.</p>
          <div className="pub-row">
            <button type="button" className="pub-btn pub-btn--primary" onClick={() => window.location.reload()}>Volver a intentar</button>
            <a className="pub-link" href="#" onClick={() => this.setState({ failed: false })}>Ir al inicio</a>
          </div>
        </main>
      </div>
    );
  }
}

/** Lo que está en PUBLIC_VIEWS (#ayuda, #donar, #mapa, #terminos, #privacidad…) es público. El resto solo abre el panel si es una dirección suya conocida. */
export default function Root() {
  const [path, hash] = useSyncExternalStore(onLocation, readLocation).split('#');
  if (!isAppPath(path)) return <NotFound />;
  if (Object.hasOwn(PUBLIC_VIEWS, hash)) return <PublicApp view={hash as PublicView} />;
  // El código de un pedido que alguien pide llevar: #relevo-123…
  if (hash.startsWith(RELAY_HASH)) return <PublicApp view="relevo" packet={hash.slice(RELAY_HASH.length)} />;
  if (!isPanelHash(hash)) return <NotFound />;
  return (
    <PanelBoundary>
      <Suspense fallback={<div className="pub"><p className="pub-wrap pub-main" role="status">Cargando…</p></div>}>
        <AdminApp />
      </Suspense>
    </PanelBoundary>
  );
}
