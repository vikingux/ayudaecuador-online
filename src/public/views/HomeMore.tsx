import { useEffect, useRef, useState } from 'react';
import { ChevronRight, CloudRain, House, Map as MapIcon, TrafficCone, TriangleAlert, type LucideIcon } from 'lucide-react';
import { formatWhen, GENERAL_GOODS, isOld, useAsking, useRain, useSituation, type Item, type Layer } from '../data';
import { ItemList } from '../ItemList';
import { useWall, WallPosts } from '../WallPosts';
import { ButtonLink, LoadError, Skeleton } from '../design/ui';

const newest = (items: Item[]) => items.reduce((last, i) => (i.at > last ? i.at : last), '');
const GOODS = GENERAL_GOODS.join(', ').toLowerCase();
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function NewsRow({
  to, name, icon: Icon, layer, empty, say,
}: { to: string; name: string; icon: LucideIcon; layer: Layer; empty: string; say: (items: Item[]) => string }) {
  const { items } = layer;
  const saved = to === 'albergues' && layer.fromCache;
  if (!items) return <li>{layer.failed ? <LoadError what={name.toLowerCase()} onRetry={layer.retry} /> : <Skeleton rows={1} />}</li>;
  return (
    <li>
      <a className="pub-now" href={`#${to}`}>
        <Icon className={items.length && to !== 'albergues' ? 'pub-now__sign pub-now__sign--on' : 'pub-now__sign'} size={26} strokeWidth={2.25} aria-hidden="true" />
        <div>
          <h3 className="pub-news__name">{name}</h3>
          <p>{items?.length ? say(items) : saved ? 'La copia disponible no tiene albergues registrados. Puede haber registros nuevos.' : empty}</p>
          {to === 'albergues' && (saved || items?.some(isOld)) && <p className="pub-item__meta">Los datos pueden haber cambiado. Confirma antes de ir.</p>}
          {saved && layer.savedAt && <p className="pub-item__meta">Última descarga: {formatWhen(layer.savedAt)}</p>}
          {layer.storageFailed && <p className="pub-state pub-state--warn">No pudimos guardar una copia en este dispositivo.</p>}
          {!!items?.length && <p className="pub-item__meta">Último dato: {formatWhen(newest(items)).toLowerCase()}</p>}
        </div>
        <ChevronRight size={22} strokeWidth={2.25} aria-hidden="true" />
      </a>
    </li>
  );
}

/** Hoy, en una frase. Si no hay un pronóstico al día, la fila igual lleva a la página. */
function RainRow() {
  const rain = useRain('');
  const cantons = rain?.days[0].cantons ?? [];
  const strong = cantons.filter((c) => c.level === 'muy_alto').length;
  const high = cantons.filter((c) => c.level === 'alto').length;
  if (rain === undefined) return <li><Skeleton rows={1} /></li>;
  return (
    <li>
      <a className="pub-now" href="#lluvia">
        <CloudRain className={strong ? 'pub-now__sign pub-now__sign--on' : 'pub-now__sign'} size={26} strokeWidth={2.25} aria-hidden="true" />
        <div>
          <h3 className="pub-news__name">Lluvia</h3>
          <p>
            {!rain ? 'No tenemos un pronóstico al día.'
              : strong ? `Hoy se espera lluvia muy alta en ${count(strong, 'cantón', 'cantones')}.`
                : high ? `Hoy se espera lluvia alta en ${count(high, 'cantón', 'cantones')}.`
                  : 'Hoy no se espera lluvia alta. Eso no significa que no haya peligro.'}
          </p>
          {rain && <p className="pub-item__meta">Pronóstico, no alerta oficial. Mira el mapa.</p>}
        </div>
        <ChevronRight size={22} strokeWidth={2.25} aria-hidden="true" />
      </a>
    </li>
  );
}

function News() {
  const { vias, albergues, alertas } = useSituation();
  return (
    <ul className="pub-nows">
      <NewsRow
        to="alertas"
        name="Alertas"
        icon={TriangleAlert}
        layer={alertas}
        empty="No tenemos alertas registradas."
        say={([first, ...rest]) => `${first.title}.${rest.length ? ` Hay ${count(rest.length, 'aviso', 'avisos')} más.` : ''}`}
      />
      <RainRow />
      <NewsRow
        to="vias"
        name="Vías"
        icon={TrafficCone}
        layer={vias}
        empty="No tenemos vías cerradas registradas. Confirma antes de viajar."
        say={(items) => {
          const closed = items.filter((i) => i.state?.tone === 'danger').length;
          const rest = items.length - closed;
          return `${[closed && count(closed, 'cerrada', 'cerradas'), rest && `${rest} con problemas`].filter(Boolean).join(' y ')}. Confirma antes de viajar.`;
        }}
      />
      <NewsRow
        to="albergues"
        name="Albergues"
        icon={House}
        layer={albergues}
        empty="No tenemos albergues confirmados."
        say={(items) => (items.length === 1
          ? `Conocemos uno: ${items[0].title}. No sabemos si todavía hay espacio.`
          : `Conocemos ${items.length}. No sabemos si todavía hay espacio.`)}
      />
    </ul>
  );
}

/** Aparece solo cuando el equipo ya publicó algo. */
function WallPreview() {
  const { posts } = useWall();
  if (!posts?.length) return null;
  return (
    <section className="pub-more__wide" aria-labelledby="mas-muro">
      <h2 className="pub-h1--section" id="mas-muro">Así estamos ayudando</h2>
      <WallPosts posts={[...posts].sort((a, b) => Math.min(b.photos, 1) - Math.min(a.photos, 1)).slice(0, 3)} />
      <div className="pub-pair">
        <ButtonLink href="#ya-ayude">Contar que ayudé</ButtonLink>
        <ButtonLink variant="quiet" href="#muro">Ver todo</ButtonLink>
      </div>
    </section>
  );
}

/** Lo que publican los encargados de cada centro. Si nadie pide nada, no aparece. */
function Asking() {
  const centers = useAsking();
  if (!centers.length) return null;
  return (
    <section aria-labelledby="mas-piden">
      <div className="pub-stack">
        <h2 className="pub-h1--section" id="mas-piden">Lo que piden los centros</h2>
        <p className="pub-prose">Lo publica el equipo de cada centro y se actualiza solo. Lo más urgente va primero.</p>
      </div>
      <div className="pub-stack pub-stack--loose">
        <ItemList items={centers} page={3} />
      </div>
    </section>
  );
}

/** Avisa cuando algo está por entrar en la pantalla, para no descargar lo que nadie va a ver. */
function useNearScreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNear(true);
      watch.disconnect();
    }, { rootMargin: '200px' });
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return [ref, near] as const;
}

/** Lo último de alertas, vías y albergues. */
export function Situation() {
  const [ref, near] = useNearScreen<HTMLElement>();
  return (
    <section className="pub-home__now" aria-labelledby="mas-situacion" ref={ref}>
      <h2 className="pub-h2 pub-home__part" id="mas-situacion"><MapIcon size={26} strokeWidth={2.25} aria-hidden="true" /> Información</h2>
      {near ? <News /> : <Skeleton rows={3} />}
      <p className="pub-soft">Lo publicaron instituciones y medios. Puede cambiar en cualquier momento.</p>
    </section>
  );
}

/** Lo que conviene saber antes de pedir o donar, y lo que publican los centros y el equipo. */
export default function HomeMore() {
  const [ref, near] = useNearScreen<HTMLDivElement>();
  return (
    <div className="pub-more" ref={ref}>
      <Asking />
      <section className="pub-know" aria-label="Antes de empezar">
        <div>
          <h2 className="pub-h2">Si hay peligro ahora</h2>
          <p>Llama primero al 911. Esta página no les avisa.</p>
        </div>
        <div>
          <h2 className="pub-h2">Si pides ayuda</h2>
          <p>Te damos un código y una persona lee tu pedido. Puede llamarte. No sabemos cuánto va a tardar y no podemos asegurarte que llegue ayuda.</p>
        </div>
        <div>
          <h2 className="pub-h2">Si vas a donar</h2>
          <p>Los puntos del Ministerio reciben: {GOODS}. Aquí no recibimos dinero.</p>
        </div>
      </section>
      {near && <WallPreview />}
    </div>
  );
}
