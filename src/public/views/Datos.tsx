import { ArrowRight, Clock, Download } from 'lucide-react';
import { formatWhen, useLayers } from '../data';
import { byProvince, isStale, KINDS, newestOf, toCsv, type Records } from '../dataExport';
import { Button, ButtonLink, LoadError, Notice, OutLink, Skeleton } from '../design/ui';
import { ReviewedStatus } from '../ReviewedStatus';
import { useOnlineStatus } from '../../components/PWAInstallButton';

const LINK = { centros: 'mapa', vias: 'vias', albergues: 'albergues', alertas: 'alertas', necesidades: 'necesidades' } as const;
const DAY = 24 * 3_600_000;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function save(records: Records) {
  const url = URL.createObjectURL(new Blob([toCsv(records)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  // Hora de Ecuador en el nombre, para no confundir dos descargas.
  link.download = `ayudaecuador-datos-${new Date().toLocaleString('sv-SE', { timeZone: 'America/Guayaquil' }).slice(0, 16).replace(/[ :]/g, '-')}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Overview({ records, fromCache }: { records: Records; fromCache: boolean }) {
  const all = KINDS.flatMap((k) => records[k.id]);
  // Los centros traen la fecha de su lista oficial: no dicen qué tan reciente es la situación.
  const newest = newestOf(KINDS.filter((k) => k.id !== 'centros').flatMap((k) => records[k.id]));
  const old = all.filter((i) => isStale(i)).length;
  return (
    <>
      <section aria-labelledby="datos-ahora">
        <h2 className="pub-h2" id="datos-ahora">Qué tenemos</h2>
        <div className="pub-stack">
          {newest && Date.now() - Date.parse(newest) > DAY && (
            <Notice tone="warn" icon={Clock} title="Estos datos no son de hoy">
              <p>Lo más nuevo es del {formatWhen(newest)}. No los uses como situación actual sin confirmar con la fuente.</p>
            </Notice>
          )}
          <ul className="pub-news">
            {KINDS.map(({ id, label, one, many }) => {
              const items = records[id];
              const last = newestOf(items);
              return (
                <li key={id}>
                  <a className="pub-news__row" href={`#${LINK[id]}`}>
                    <h3 className="pub-news__name">{label}</h3>
                    <p>{items.length ? count(items.length, one, many) : 'Sin registros'}</p>
                    {last && <p className="pub-item__meta">Último dato: {formatWhen(last)}</p>}
                    <ArrowRight size={24} strokeWidth={2.5} aria-hidden="true" />
                  </a>
                </li>
              );
            })}
          </ul>
          {old > 0 && <p className="pub-item__meta">{old} de {all.length} registros ya pueden haber cambiado, por el tiempo que ha pasado.</p>}
        </div>
      </section>

      <section aria-labelledby="datos-descargar">
        <h2 className="pub-h2" id="datos-descargar">Descargar</h2>
        <div className="pub-stack">
          <p className="pub-prose">{fromCache ? 'La descarga requiere datos en vivo. La copia guardada no incluye todos los campos. Conéctate y espera a que se actualice la lista.' : 'Una hoja con todos los registros, cada uno con su fecha y su fuente. Abre en Excel y en Google Sheets.'}</p>
          <div><Button icon={Download} disabled={fromCache} onClick={() => { if (!fromCache) save(records); }}>Descargar todo (CSV)</Button></div>
        </div>
      </section>

      <section aria-labelledby="datos-provincia">
        <h2 className="pub-h2" id="datos-provincia">Por provincia</h2>
        <div className="pub-stack">
          <p className="pub-prose">Cuántos registros tenemos, no qué tan grave está. Una provincia con pocos puede tener problemas que no conocemos. Una alerta que cubre varias provincias cuenta en cada una.</p>
          <ul className="pub-list">
            {byProvince(records).map(({ province, counts }) => (
              <li className="pub-item pub-datos__row" key={province}>
                <h3 className="pub-news__name">{province}</h3>
                <p className="pub-soft">
                  {KINDS.filter((k) => counts[k.id]).map((k) => count(counts[k.id]!, k.one, k.many)).join(', ')}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}

/** Los mismos datos del mapa, para quien necesita citarlos, descargarlos o conectarlos. */
export default function Datos() {
  const layers = useLayers();
  const online = useOnlineStatus();
  const reviewed = layers.albergues;
  const broken = KINDS.filter((k) => k.id !== 'albergues' && k.id !== 'necesidades' && layers[k.id].failed);
  const ready = KINDS.every((k) => layers[k.id].items);
  const reviewedUnavailable = reviewed.items === null && (!online || reviewed.failed);
  return (
    <div className="pub-about">
      <div className="pub-stack">
        <h1 className="pub-h1" tabIndex={-1}>Datos de la emergencia</h1>
        <p className="pub-about__lead">Para medios, instituciones, organizaciones y cualquier persona que quiera revisarlos o usarlos.</p>
      </div>

      <ReviewedStatus {...reviewed} available={reviewed.items !== null} what="albergues y necesidades" />

      {broken.length > 0
        ? <LoadError what="los datos" onRetry={() => broken.forEach((k) => layers[k.id].retry())} />
        : ready
          ? <Overview records={Object.fromEntries(KINDS.map((k) => [k.id, layers[k.id].items!])) as Records} fromCache={KINDS.some((k) => layers[k.id].fromCache)} />
          : !reviewedUnavailable && <Skeleton rows={5} />}

      <section aria-labelledby="datos-citar">
        <h2 className="pub-h2" id="datos-citar">Antes de publicarlos</h2>
        <div className="pub-stack pub-prose">
          <p>No somos una fuente oficial. Reunimos lo que publican instituciones y medios, y el equipo lo revisa. Abre la fuente de cada registro y confirma antes de publicar.</p>
          <p>Al citar, pon la fuente original y la fecha del dato. Por ejemplo: «Según [la fuente], al [fecha y hora]. Recopilado por ayudaecuador.online».</p>
          <p>Aquí no hay datos de quienes piden ayuda. Esos pedidos son privados.</p>
        </div>
      </section>

      <section aria-labelledby="datos-conectar">
        <h2 className="pub-h2" id="datos-conectar">Conectar otro sistema</h2>
        <div className="pub-stack">
          <p className="pub-prose">Para equipos técnicos. No hace falta una clave. En el <a href="#api">panel</a> están todas las direcciones.</p>
          <ul className="pub-stack">
            <li><OutLink href="/api/v1/feeds/emergencies.rss">Avisos de emergencias (RSS)</OutLink></li>
            <li><OutLink href="/api/v1/public/centers.geojson">Centros oficiales en mapa (GeoJSON)</OutLink></li>
            <li><OutLink href="/api/v1/atlas/ontology">Tipos de datos y cómo se relacionan (JSON)</OutLink></li>
            <li><OutLink href="/api/v1/openapi.json">Documentación de la API (OpenAPI)</OutLink></li>
          </ul>
        </div>
      </section>

      <section aria-labelledby="datos-escribir">
        <h2 className="pub-h2" id="datos-escribir">¿Viste un error o tienes datos?</h2>
        <div className="pub-stack">
          <p className="pub-prose">Si eres de una institución, un medio o una organización y quieres corregir o compartir información, escríbenos.</p>
          <div><ButtonLink variant="quiet" href="mailto:info@ayudaecuador.online">info@ayudaecuador.online</ButtonLink></div>
        </div>
      </section>
    </div>
  );
}
