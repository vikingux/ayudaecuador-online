import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, CircleSlash, Navigation, TriangleAlert } from 'lucide-react';
import { distanceKm, formatAge, formatDay, formatKm, formatWhen, isOld, type Item, type Point } from './data';
import { shelterKind, shelterName } from './shelterLook';
import { helpWords } from '../types/centerHelp';
import { Button, ButtonLink, OutLink } from './design/ui';

function Detail({ item: i, actionsEnabled, warnOld, children }: { item: Item; actionsEnabled: boolean; warnOld: boolean; children?: ReactNode }) {
  const dated = warnOld || i.dated;
  return (
    <div className="pub-item__detail">
      {i.dated && i.city && <p>{i.sub}</p>}
      {i.text && <p>{i.text}</p>}
      {i.facts.map(([label, value]) => <p key={label}><strong>{label}:</strong> {value}</p>)}
      {i.at && (
        <p className="pub-item__meta">
          Dato de {formatAge(i.at)}{!dated && <> ({formatWhen(i.at).toLowerCase()})</>}.{!warnOld && isOld(i) && ' Puede haber cambiado.'}
        </p>
      )}
      <div className="pub-item__actions">
        {actionsEnabled && children}
        {i.action && actionsEnabled && (
          <ButtonLink variant="quiet" compact icon={Navigation} href={i.action.href} target="_blank" rel="noreferrer">
            {i.action.label}<span className="pub-sr">: {i.title}, {i.sub}</span>
          </ButtonLink>
        )}
        {i.source && actionsEnabled && <OutLink href={i.source} about={i.title}>Ver la fuente</OutLink>}
      </div>
    </div>
  );
}

function Summary({ item: i, from, chevron, warnOld }: { item: Item; from: Point | null; chevron?: ReactNode; warnOld: boolean }) {
  const Icon = i.state?.tone === 'danger' ? CircleSlash : TriangleAlert;
  return (
    <>
      <span className="pub-item__text">
        <span className="pub-item__title">{i.title}</span>
        {i.state && (
          <span className={`pub-state pub-state--${i.state.tone}`}>
            <Icon size={20} strokeWidth={2.5} aria-hidden="true" /> {i.state.label}
          </span>
        )}
        {i.gives && <span className="pub-item__gives">{helpWords(i.gives)}</span>}
        <span className="pub-item__meta">{i.sub}</span>
        {warnOld && i.at && <span className="pub-item__meta"><time dateTime={i.at}>{formatWhen(i.at)}</time></span>}
        {warnOld && isOld(i) && (
          <span className="pub-state pub-state--warn">
            <TriangleAlert size={20} aria-hidden="true" /> Este dato puede haber cambiado.
          </span>
        )}
      </span>
      {from && i.point && <span className="pub-item__aside">{formatKm(distanceKm(from, i.point))}</span>}
      {chevron}
    </>
  );
}

/** Un albergue en tres renglones cortos: qué edificio es, dónde queda y de cuándo es el dato. Lo demás sale al tocarlo. */
function ShelterSummary({ item: i, from, chevron, brief }: { item: Item; from: Point | null; chevron?: ReactNode; brief: boolean }) {
  const { icon: Kind, label } = shelterKind(i.title);
  const more = i.gives?.filter((type) => type !== 'techo') ?? [];
  const old = isOld(i);
  return (
    <>
      <span className="pub-kind"><Kind size={28} strokeWidth={2} role="img" aria-label={label} /></span>
      <span className="pub-item__text">
        <span className="pub-item__title">{shelterName(i.title)}</span>
        <span className="pub-item__meta">Albergue. {brief && i.city ? i.city : i.sub}</span>
        {!!more.length && <span className="pub-item__meta">{helpWords(more)}</span>}
        {i.unconfirmed
          ? <span className="pub-item__meta pub-item__meta--old">Por confirmar. Pregunta antes de ir</span>
          : i.at ? <time dateTime={i.at} className={`pub-item__meta${old ? ' pub-item__meta--old' : ''}`}>{old ? 'Sin confirmar desde el' : 'Abierto al'} {formatDay(i.at)}</time>
          : i.state && <span className="pub-item__meta pub-item__meta--old">{i.state.label}</span>}
      </span>
      {from && i.point && <span className="pub-item__aside">{formatKm(distanceKm(from, i.point))}</span>}
      {chevron}
    </>
  );
}

/**
 * Lista única de la app. Con `onSelect` cada fila se abre al tocarla y se sincroniza con el mapa;
 * sin él, las filas van abiertas (para listas cortas como Donar).
 */
export function ItemList({
  items, from = null, page, selected, onSelect, follow, warnOld = false, actionsEnabled = true, extraAction,
}: {
  items: Item[];
  from?: Point | null;
  page: number;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  /** Llevar la vista a la fila elegida (cuando el mapa está al lado). */
  follow?: boolean;
  warnOld?: boolean;
  actionsEnabled?: boolean;
  extraAction?: (item: Item) => ReactNode;
}) {
  const [limit, setLimit] = useState(page);
  const at = selected ? items.findIndex((i) => i.id === selected) : -1;
  const shown = items.slice(0, Math.max(limit, at + 1));

  // Al elegir un punto del mapa, su fila aparece aunque estuviera más abajo.
  useEffect(() => {
    if (selected && follow) document.getElementById(`item-${selected}`)?.scrollIntoView({ block: 'nearest' });
  }, [selected, follow]);

  return (
    <>
      <ul className="pub-list">
        {shown.map((i) => {
          const hasDetail = !!(i.text || i.facts.length || (actionsEnabled && (i.action || i.source)) || (!warnOld && !i.dated && i.at));
          const Row = i.dated ? ShelterSummary : Summary;
          const open = hasDetail && (!onSelect || i.id === selected);
          return (
            <li className={`pub-item${i.id === selected ? ' pub-item--on' : ''}`} key={i.id} id={`item-${i.id}`}>
              {onSelect && hasDetail ? (
                <h3 className="pub-item__h">
                  <button type="button" className="pub-item__head" aria-expanded={open} onClick={() => onSelect(open ? null : i.id)}>
                    <Row item={i} from={from} warnOld={warnOld} brief chevron={<ChevronDown className="pub-item__chevron" size={24} aria-hidden="true" />} />
                  </button>
                </h3>
              ) : (
                <h3 className="pub-item__h pub-item__head"><Row item={i} from={from} warnOld={warnOld} brief={hasDetail} /></h3>
              )}
              {open && <Detail item={i} actionsEnabled={actionsEnabled} warnOld={warnOld}>{extraAction?.(i)}</Detail>}
            </li>
          );
        })}
      </ul>
      {shown.length < items.length && (
        <div>
          <Button variant="quiet" onClick={() => setLimit(shown.length + (items.length - shown.length <= page * 2 ? items.length : page * 2))}>
            Ver más ({items.length - shown.length})
          </Button>
        </div>
      )}
    </>
  );
}
