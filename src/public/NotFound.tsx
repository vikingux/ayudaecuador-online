import { useEffect, useRef } from 'react';
import { LifeBuoy, Map as MapIcon } from 'lucide-react';
import { Call911 } from './design/ui';
import './design/tokens.css';
import './design/components.css';

/** Página 404 del sitio público. En rutas del servidor el navegador recibe HTTP 404 real. */
export default function NotFound() {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    document.title = 'Página no encontrada | ayudaecuador.online';
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="pub">
      <button type="button" className="pub-btn pub-btn--primary pub-skip" onClick={() => heading.current?.focus()}>
        Ir al contenido
      </button>
      <header className="pub-header">
        <div className="pub-wrap pub-header__in">
          <a className="pub-brand" href="/">ayudaecuador<wbr />.online</a>
          <Call911 compact />
        </div>
      </header>

      <main className="pub-main">
        <div className="pub-wrap pub-notfound">
          <h1 className="pub-h1" ref={heading} tabIndex={-1}>No encontramos esta página</h1>
          <p>El enlace puede estar mal escrito o la página ya no existe.</p>
          <div className="pub-notfound__actions">
            <a className="pub-sign pub-sign--ayuda pub-notfound__help" href="/#ayuda">
              <LifeBuoy size={44} strokeWidth={2} aria-hidden="true" />
              <span>
                <span className="pub-sign__name">Pedir ayuda</span>
                <span className="pub-sign__sub">Agua, comida, medicinas o techo</span>
              </span>
            </a>
            <a className="pub-btn pub-btn--quiet" href="/#mapa">
              <MapIcon size={22} strokeWidth={2.25} aria-hidden="true" />
              Ver el mapa de la emergencia
            </a>
          </div>
        </div>
      </main>

      <footer className="pub-footer">
        <div className="pub-wrap pub-footer__in">
          <p className="pub-soft">Red ciudadana. No reemplaza al ECU 911.</p>
        </div>
      </footer>
    </div>
  );
}
