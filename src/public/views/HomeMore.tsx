import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { formatWhen, GENERAL_GOODS, isOld, useAsking, useSituation, type Item, type Layer } from '../data';
import { ItemList } from '../ItemList';
import { useWall, WallPosts } from '../WallPosts';
import { ButtonLink, Call911, LoadError, Skeleton } from '../design/ui';

const newest = (items: Item[]) => items.reduce((last, i) => (i.at > last ? i.at : last), '');
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function NewsRow({
  to, name, layer, empty, say,
}: { to: string; name: string; layer: Layer; empty: string; say: (items: Item[]) => string }) {
  const { items } = layer;
  const saved = to === 'albergues' && layer.fromCache;
  if (!items) return <li>{layer.failed ? <LoadError what={name.toLowerCase()} onRetry={layer.retry} /> : <Skeleton rows={1} />}</li>;
  return (
    <li>
      <a className="pub-news__row" href={`#${to}`}>
        <h3 className="pub-news__name">{name}</h3>
        <p>{items?.length ? say(items) : saved ? 'La copia disponible no tiene albergues registrados. Puede haber registros nuevos.' : empty}</p>
        {to === 'albergues' && (saved || items?.some(isOld)) && <p className="pub-item__meta">Los datos pueden haber cambiado. Confirma antes de ir.</p>}
        {layer.savedAt && <p className="pub-item__meta">Última descarga: {formatWhen(layer.savedAt)}</p>}
        {layer.storageFailed && <p className="pub-state pub-state--warn">No pudimos guardar una copia en este dispositivo.</p>}
        {!!items?.length && <p className="pub-item__meta">Último dato: {formatWhen(newest(items)).toLowerCase()}</p>}
        <ArrowRight size={24} strokeWidth={2.5} aria-hidden="true" />
      </a>
    </li>
  );
}

function News() {
  const { vias, albergues, alertas } = useSituation();
  return (
    <ul className="pub-news">
      <NewsRow
        to="alertas"
        name="Alertas"
        layer={alertas}
        empty="No tenemos alertas registradas."
        say={([first, ...rest]) => `${first.title}.${rest.length ? ` Hay ${count(rest.length, 'aviso', 'avisos')} más.` : ''}`}
      />
      <NewsRow
        to="vias"
        name="Vías"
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

/** Lo que sigue a la primera pantalla. La situación se descarga solo si la persona baja hasta ahí. */
export default function HomeMore() {
  const news = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNear(true);
      watch.disconnect();
    }, { rootMargin: '200px' });
    watch.observe(news.current!);
    return () => watch.disconnect();
  }, []);

  return (
    <div className="pub-more">
      <Asking />
      <section aria-labelledby="mas-donar">
        <div className="pub-stack">
          <h2 className="pub-h1--section" id="mas-donar">Dona lo que sí reciben</h2>
          <p className="pub-prose">Esto aceptan casi todos los centros oficiales. Mira la dirección y el horario antes de salir. Aquí no recibimos dinero.</p>
        </div>
        <div className="pub-stack pub-stack--loose">
          <ul className="pub-bullets">
            {GENERAL_GOODS.map((a) => <li key={a}><Check size={22} strokeWidth={2.75} aria-hidden="true" /> {a}</li>)}
          </ul>
          <div><ButtonLink href="#donar">Ver dónde donar</ButtonLink></div>
        </div>
      </section>

      <section className="pub-band pub-band--soft" aria-labelledby="mas-situacion" ref={news}>
        <div className="pub-stack">
          <h2 className="pub-h1--section" id="mas-situacion">Cómo está la situación</h2>
          <p className="pub-prose">Es lo que publicaron instituciones y medios. Puede cambiar en cualquier momento.</p>
        </div>
        <div className="pub-stack pub-stack--loose">
          {near ? <News /> : <Skeleton rows={3} />}
          <div><ButtonLink variant="quiet" href="#provincias">Ver mi provincia</ButtonLink></div>
        </div>
      </section>

      {near && <WallPreview />}

      <section className="pub-how" aria-labelledby="mas-como">
        <h2 className="pub-h1--section" id="mas-como">Qué pasa cuando pides ayuda</h2>
        <ol className="pub-steps">
          <li>
            <h3>Nos dices qué necesitas</h3>
            <p>Dónde estás y un teléfono. Si puedes, una foto. No hace falta registrarse.</p>
          </li>
          <li>
            <h3>Te damos un código</h3>
            <p>Tu pedido queda guardado. Es privado: solo lo ve el equipo de coordinación.</p>
          </li>
          <li>
            <h3>Una persona lo lee</h3>
            <p>Puede llamarte al número que dejaste. No sabemos cuánto va a tardar y no podemos asegurarte que llegue ayuda.</p>
          </li>
        </ol>
      </section>

      <section className="pub-band pub-band--danger" aria-labelledby="mas-peligro">
        <h2 className="pub-h1--section" id="mas-peligro">¿Hay peligro ahora?</h2>
        <div className="pub-stack">
          <p className="pub-prose">Para un rescate, un incendio o una emergencia médica, llama primero al 911. Esta página no les avisa.</p>
          <div><Call911 variant="inverse" /></div>
        </div>
      </section>
    </div>
  );
}
