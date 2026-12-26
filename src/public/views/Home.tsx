import { Camera, ChevronRight, LifeBuoy, Package, type LucideIcon } from 'lucide-react';
import HomeMore, { Situation } from './HomeMore';

function Sign({ to, icon: Icon, name, sub }: { to: string; icon: LucideIcon; name: string; sub: string }) {
  return (
    <a className={`pub-sign pub-sign--${to}`} href={`#${to}`}>
      <Icon size={to === 'ayuda' ? 44 : 28} strokeWidth={2} aria-hidden="true" />
      <span>
        <span className="pub-sign__name">{name}</span>
        <span className="pub-sign__sub">{sub}</span>
      </span>
    </a>
  );
}

function Door({ to, name }: { to: string; name: string }) {
  return (
    <li>
      <a className="pub-door" href={`#${to}`}>
        {name}
        <ChevronRight size={22} strokeWidth={2.25} aria-hidden="true" />
      </a>
    </li>
  );
}

export default function Home() {
  return (
    <>
      <div className="pub-home">
        <div className="pub-home__ask">
          <h1 className="pub-home__title" tabIndex={-1}>¿Qué necesitas?</h1>
          <p className="pub-home__lead">Por las inundaciones en Ecuador. Gratis y sin registro.</p>
        </div>
        <nav className="pub-signs" aria-label="Qué quieres hacer">
          <Sign to="ayuda" icon={LifeBuoy} name="Necesito ayuda" sub="Agua, comida, medicinas o techo" />
          <Sign to="donar" icon={Package} name="Quiero donar" sub="Dónde y qué llevar" />
          <Sign to="reportar" icon={Camera} name="Reportar" sub="Una vía, un daño" />
        </nav>
        <ul className="pub-doors">
          <Door to="donde-hay-ayuda" name="Dónde hay ayuda" />
          <Door to="seguimiento" name="Consultar mi pedido" />
        </ul>
        <Situation />
      </div>
      <HomeMore />
    </>
  );
}
