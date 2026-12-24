import { useMemo, useState } from 'react';
import { ButtonLink, LoadError, Skeleton } from '../design/ui';
import { useReviewed } from '../data';
import { pickHelp, useHelp } from '../help';
import { ItemList } from '../ItemList';
import { MapPanel, useMapMode } from '../MapPanel';
import { PlaceFilter } from '../PlaceFilter';
import { ReviewedStatus } from '../ReviewedStatus';
import type { Near } from '../PublicApp';
import { HELP_HOURS, HELP_TYPES, type HelpType } from '../../types/centerHelp';
import { ECUADOR_PROVINCES } from '../../types/sitedeck';

const OPTIONS: { id: HelpType | ''; label: string; title: string; none: string }[] = [
  { id: '', label: 'Todo', title: 'Lugares a donde puedes ir', none: '' },
  ...HELP_TYPES.map((t) => ({
    id: t.id,
    label: t.label,
    title: t.id === 'techo' ? 'Dónde dormir' : `Dónde hay ${t.words}`,
    none: t.id === 'techo' ? ' donde dormir' : ` con ${t.words}`,
  })),
];

/** Lugares para ir a recibir ayuda. Los que solo reciben donaciones están en «Quiero donar». */
export default function DondeHayAyuda({ near }: { near: Near }) {
  const { items, failed, retry } = useHelp();
  const reviewed = useReviewed();
  const mode = useMapMode();
  const [type, setType] = useState<HelpType | ''>('');
  const [province, setProvince] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const find = (want: HelpType | '') => (items ? pickHelp(items, want ? [want] : [], province, near.at) : null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const found = useMemo(() => find(type), [items, type, province, near.at]);
  const option = OPTIONS.find((o) => o.id === type)!;
  const hasPoints = !!found?.some((i) => i.point);
  // Sin ningún punto en todo el país, un mapa vacío solo quita sitio
  const beside = mode === 'side' && !!items?.some((i) => i.point);
  const shelters = (!type || type === 'techo') && !!reviewed.data;

  const map = (
    <MapPanel mode={mode} items={found ?? []} fit={near.at ? 5 : undefined} province={province} from={near.at} selected={selected} onSelect={setSelected} label="Mapa: dónde hay ayuda" />
  );

  return (
    <div className={`pub-split${beside ? ' pub-split--map' : ''}`}>
      <div className="pub-split__side pub-stack pub-stack--loose">
        <div className="pub-stack">
          <h1 className="pub-h1" tabIndex={-1}>Dónde hay ayuda</h1>
          <p>Lugares donde puedes ir a recibirla. Esto no avisa al ECU 911: si hay peligro, llama.</p>
        </div>
        <fieldset className="pub-field">
          <legend className="pub-label pub-layers__legend">Qué necesitas</legend>
          <div className="pub-layers">
            {OPTIONS.map((o) => (
              <label className="pub-layer" key={o.id}>
                <input
                  type="radio"
                  name="help"
                  className="pub-sr"
                  checked={type === o.id}
                  onChange={() => {
                    setType(o.id);
                    setSelected(null);
                  }}
                />
                {o.label}
                {items && <span className="pub-layer__count">{find(o.id)!.length}</span>}
              </label>
            ))}
          </div>
        </fieldset>
        <PlaceFilter
          tight
          near={near}
          provinces={ECUADOR_PROVINCES}
          province={province}
          onProvince={(p) => {
            setProvince(p);
            setSelected(null);
          }}
        />
      </div>

      {/* En el teléfono el botón del mapa va antes de la lista; en pantalla grande, el orden del teclado es lista y luego mapa. */}
      {mode === 'tap' && map}

      <div className="pub-stack pub-stack--loose">
        <section className="pub-stack" aria-labelledby="ayuda-lista">
          <h2 className="pub-h2" id="ayuda-lista" aria-live="polite">
            {option.title}{province ? ` en ${province}` : near.at && hasPoints ? ' cerca de ti' : ''}
          </h2>
          {!!found?.length && (
            <p className="pub-item__meta pub-prose">
              No sabemos si queda espacio o si alcanza para todos. Antes de salir, mira las <a href="#vias">vías cerradas</a>.
            </p>
          )}
          {near.at && hasPoints && <p className="pub-item__meta">Distancia en línea recta. Por carretera puede ser más.</p>}
          {near.at && !hasPoints && !!found?.length && <p className="pub-item__meta">No podemos ordenarlos por cercanía. Elige tu provincia.</p>}
          {failed && <LoadError what="todos los lugares" onRetry={retry} />}
          {shelters && <ReviewedStatus {...reviewed} available what="albergues" />}
          {!found && !failed && <Skeleton rows={3} />}
          {!!found?.length && (
            <ItemList key={type + province} items={found} from={near.at} page={10} selected={selected} onSelect={setSelected} follow={beside} />
          )}
          {found?.length === 0 && !failed && (
            <p>
              {shelters && reviewed.fromCache ? 'La copia disponible no tiene lugares confirmados' : 'Todavía no tenemos lugares confirmados'}{option.none}{province ? ` en ${province}` : ''}.
            </p>
          )}
          {found && (
            <div className="pub-stack">
              <p>{found.length ? '¿No encuentras lo que necesitas? ' : ''}Dinos qué te falta y dónde estás. Lo lee una persona del equipo.</p>
              <div><ButtonLink href="#ayuda">Pedir ayuda</ButtonLink></div>
            </div>
          )}
        </section>

        <section className="pub-stack" aria-labelledby="ayuda-como">
          <h2 className="pub-h2" id="ayuda-como">Cómo funciona esta lista</h2>
          <ul className="pub-notes">
            <li><strong>No los publica cualquiera.</strong> Lo hace el encargado de un centro ya aprobado, o el equipo.</li>
            <li><strong>Hay que confirmarlos cada día.</strong> Si pasan {HELP_HOURS} horas sin que nadie lo haga, el lugar deja de salir.</li>
            <li><strong>Los albergues son aparte.</strong> Vienen de lo que publican instituciones y medios. Mira de cuándo es el dato.</li>
            <li><strong>Aquí se recibe ayuda.</strong> Para llevarla, ve a <a href="#donar">Quiero donar</a>.</li>
          </ul>
        </section>
        <section className="pub-stack" aria-labelledby="ayuda-agregar">
          <h2 className="pub-h2" id="ayuda-agregar">¿Tu centro entrega ayuda?</h2>
          <ol className="pub-notes">
            <li><strong>Regístralo</strong> con su dirección y su punto en el mapa.</li>
            <li><strong>El equipo lo comprueba</strong> y lo aprueba.</li>
            <li><strong>Cuando te asignen el centro,</strong> entra al panel y llena «Qué entrega a la gente». Sale aquí al momento, en la lista y en el mapa.</li>
          </ol>
          <div><ButtonLink variant="quiet" href="#solicitudes">Registrar mi centro</ButtonLink></div>
        </section>
      </div>

      {beside && map}
    </div>
  );
}
