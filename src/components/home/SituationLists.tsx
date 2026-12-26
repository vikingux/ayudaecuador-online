import { useState, type ReactNode } from 'react';
import { ChevronDown, ExternalLink, MapPin, Navigation, RefreshCw } from 'lucide-react';
import { SkeletonLine } from '../shell/ListSkeleton';
import type { FeedStatus } from '../../hooks/useSituation';
import {
  directionsUrl,
  formatUpdatedAt,
  isOpenNow,
  latestUpdate,
  STALE_AFTER_HOURS,
  staleNotice,
  type SituationAlert,
  type SituationRoad,
} from '../../lib/situation';
import { Button, ButtonLink } from '../../public/design/ui';
import type { EmergencyAlertLevel, PreviewCenter } from '../../types/sitedeck';

const LEVEL_LABEL: Record<EmergencyAlertLevel, string> = {
  roja: 'Alerta roja',
  naranja: 'Alerta naranja',
  amarilla: 'Alerta amarilla',
  blanca: 'Alerta blanca',
  informativa: 'Informativa',
};

const TONE = {
  red: 'bg-[var(--alert-red-soft)] text-[var(--alert-red)]',
  orange: 'bg-[var(--alert-orange-soft)] text-[var(--alert-orange)]',
  neutral: 'bg-[var(--surface-subtle)] text-[var(--ink-secondary)]',
};

function levelTone(level: EmergencyAlertLevel): string {
  if (level === 'roja') return TONE.red;
  if (level === 'naranja' || level === 'amarilla') return TONE.orange;
  return TONE.neutral;
}

function Tag({ tone, children }: { tone: string; children: ReactNode }) {
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-sm font-bold ${tone}`}>{children}</span>;
}

/** Cuántos registros se ven antes de «Mostrar todas» en la vista de todo el país. */
const NATIONAL_PREVIEW = 3;

function SourceLine({
  label,
  url,
  linkText,
  updatedAt,
}: {
  label?: string | null;
  url: string | null;
  /** Solo cuando se conoce quién publicó el enlace; si no, el enlace dice «Ver fuente». */
  linkText?: string | null;
  updatedAt: string;
}) {
  const stale = staleNotice(updatedAt);
  return (
    <p className="flex min-h-11 flex-wrap items-center gap-x-3 text-sm text-[var(--ink-muted)]">
      <time dateTime={updatedAt} className={stale ? 'font-semibold text-[var(--alert-orange)]' : undefined}>
        {stale ?? formatUpdatedAt(updatedAt)}
      </time>
      {label && <span>{label}</span>}
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="pub-link"
        >
          {linkText ?? 'Ver fuente'}
          <ExternalLink className="size-4" aria-hidden="true" />
          <span className="sr-only"> (abre en otra pestaña)</span>
        </a>
      )}
    </p>
  );
}

/** Fila en espera con el mismo orden y alto de línea que una fila real. */
function RowSkeleton({ tag }: { tag: boolean }) {
  return (
    <li aria-hidden="true" className="space-y-1.5 py-4">
      {tag && <span className="block h-5 w-24 animate-pulse rounded-md bg-[var(--border-hairline)]" />}
      <div className="text-base leading-snug">
        <SkeletonLine width="w-11/12" />
        <SkeletonLine className="sm:hidden" width="w-1/3" />
      </div>
      <div className="max-w-prose text-pretty">
        <SkeletonLine />
        <SkeletonLine width="w-2/3" />
      </div>
      {!tag && <SkeletonLine className="text-sm" width="w-28" />}
      <div className="flex min-h-11 items-center text-sm">
        <SkeletonLine className="w-full" width="w-44" />
      </div>
    </li>
  );
}

function FeedSection<T extends { id: string; updatedAt: string }>({
  id,
  title,
  noun,
  tagged = false,
  status,
  savedAt,
  items,
  province,
  emptyText,
  staleAdvice,
  onRetry,
  action,
  renderItem,
}: {
  id: string;
  title: string;
  /** Para el aviso de carga: «Cargando alertas». */
  noun: string;
  /** Las filas llevan etiqueta de nivel sobre el título. */
  tagged?: boolean;
  status: FeedStatus;
  savedAt: string | null;
  items: T[];
  province: string;
  emptyText: string;
  /** Qué hacer cuando hay datos sin confirmar. */
  staleAdvice: string;
  onRetry: () => void;
  action?: ReactNode;
  renderItem: (item: T) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const collapsible = !province && items.length > NATIONAL_PREVIEW;
  const visible = collapsible && !expanded ? items.slice(0, NATIONAL_PREVIEW) : items;
  const latest = latestUpdate(items);
  const waiting = status === 'loading' && items.length === 0;
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      aria-busy={waiting}
      className="scroll-mt-20 outline-none"
    >
      <div className="pub-provincia__head">
        <h2 id={`${id}-title`} className="pub-h2">
          {title}
          {waiting && <SkeletonLine className="ml-2 inline-flex align-bottom" width="w-4" />}
          {items.length > 0 && (
            <span className="ml-2 font-medium tabular-nums text-[var(--ink-muted)]">{items.length}</span>
          )}
        </h2>
        {(latest || waiting) && (
          <p className="flex items-center gap-1 text-sm text-[var(--ink-muted)]">
            Último dato:
            {latest ? <span>{formatUpdatedAt(latest)}</span> : <SkeletonLine width="w-16" />}
          </p>
        )}
      </div>

      {savedAt && status === 'ready' && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] py-3 text-[var(--ink-primary)]">
          <p>
            Datos guardados: {formatUpdatedAt(savedAt)}. <span className="text-[var(--ink-secondary)]">La situación pudo cambiar.</span>
          </p>
          <Button variant="quiet" icon={RefreshCw} onClick={onRetry}>Actualizar</Button>
        </div>
      )}

      {status === 'error' && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 py-4 text-[var(--ink-secondary)]">
          <p>
            {items.length > 0
              ? 'No pudimos actualizar. Ves los últimos datos cargados.'
              : 'No pudimos cargar esta información. Revisa tu conexión.'}
          </p>
          <Button variant="quiet" icon={RefreshCw} onClick={onRetry}>Reintentar</Button>
        </div>
      )}

      {visible.some((item) => staleNotice(item.updatedAt)) && (
        <p className="border-b border-[var(--border-hairline)] py-3 text-[var(--ink-primary)]">
          Hay datos con más de {STALE_AFTER_HOURS} horas sin confirmar. {staleAdvice}
        </p>
      )}

      {waiting && (
        <>
          <p role="status" className="sr-only">Cargando {noun}</p>
          <ul className="divide-y divide-[var(--border-hairline)]">
            {[0, 1, 2].map((row) => (
              <RowSkeleton key={row} tag={tagged} />
            ))}
          </ul>
        </>
      )}

      {status === 'ready' && items.length === 0 && (
        <p className="py-5 text-[var(--ink-secondary)]">{emptyText}</p>
      )}

      {items.length > 0 && (
        <ul id={`${id}-lista`} className="divide-y divide-[var(--border-hairline)]">
          {visible.map((item) => (
            <li key={item.id} className="space-y-1.5 py-4">
              {renderItem(item)}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-3">
        {waiting && !province && (
          <span aria-hidden="true" className="block h-11 w-44 animate-pulse rounded-lg bg-[var(--border-hairline)]" />
        )}
        {collapsible && (
          <Button
            variant="quiet"
            aria-expanded={expanded}
            aria-controls={`${id}-lista`}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? 'Mostrar menos' : `Mostrar todas (${items.length})`}
            <ChevronDown size={22} className={expanded ? 'rotate-180' : ''} aria-hidden="true" />
          </Button>
        )}
        {action}
      </div>
    </section>
  );
}

interface FeedProps<T> {
  items: T[];
  status: FeedStatus;
  savedAt: string | null;
  province: string;
  onRetry: () => void;
  action?: ReactNode;
}

export function AlertList({ items, status, savedAt, province, onRetry, action }: FeedProps<SituationAlert>) {
  return (
    <FeedSection
      id="alertas"
      title="Alertas activas"
      noun="alertas"
      tagged
      savedAt={savedAt}
      status={status}
      items={items}
      province={province}
      onRetry={onRetry}
      action={action}
      staleAdvice="Una alerta sin confirmar puede seguir vigente: sigue las indicaciones de las autoridades."
      emptyText={`No hay alertas registradas aquí para ${province || 'Ecuador'}. Eso no descarta un riesgo: sigue las indicaciones de las autoridades.`}
      renderItem={(alert) => (
        <>
          {(alert.level || !alert.verified) && (
            <div className="flex flex-wrap items-center gap-2">
              {alert.level && <Tag tone={levelTone(alert.level)}>{LEVEL_LABEL[alert.level]}</Tag>}
              {!alert.verified && (
                <span className="text-sm text-[var(--ink-muted)]">{alert.level ? 'En monitoreo' : 'Por confirmar'}</span>
              )}
            </div>
          )}
          <h3 className="pub-item__title">{alert.title}</h3>
          {alert.summary && (
            <p className="max-w-prose text-pretty text-[var(--ink-secondary)]">{alert.summary}</p>
          )}
          <SourceLine
            label={alert.sourceUrl ? null : (alert.sourceLabel ?? alert.issuer)}
            linkText={alert.sourceLabel}
            url={alert.sourceUrl}
            updatedAt={alert.updatedAt}
          />
        </>
      )}
    />
  );
}

export function RoadList({ items, status, savedAt, province, onRetry, action }: FeedProps<SituationRoad>) {
  return (
    <FeedSection
      id="vias"
      title="Vías y puentes afectados"
      noun="vías afectadas"
      savedAt={savedAt}
      status={status}
      items={items}
      province={province}
      onRetry={onRetry}
      action={action}
      staleAdvice="No significa que la vía esté abierta: confirma su estado antes de viajar."
      emptyText={`No hay cierres registrados aquí para ${province || 'Ecuador'}. Confirma el estado de la vía antes de viajar.`}
      renderItem={(road) => (
        <>
          {road.stateLabel && (
            <div><Tag tone={road.stateLabel === 'Cerrada' ? TONE.red : TONE.orange}>{road.stateLabel}</Tag></div>
          )}
          <h3 className="pub-item__title">{road.title}</h3>
          <p className="max-w-prose text-pretty text-[var(--ink-secondary)]">{road.detail}</p>
          {road.alternateRoute && (
            <p className="flex max-w-prose items-start gap-2 text-[var(--ink-primary)]">
              <Navigation className="mt-1.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <span>
                <strong className="font-semibold">Ruta alterna:</strong> {road.alternateRoute}
              </span>
            </p>
          )}
          <p className="flex flex-wrap gap-x-3 text-sm text-[var(--ink-muted)]">
            {!province && <span>{road.province}</span>}
            {road.status === 'reportado'
              ? <span>Reportado, por confirmar</span>
              : !road.stateLabel && <span>En evaluación</span>}
          </p>
          <SourceLine url={road.sourceUrl} updatedAt={road.updatedAt} />
        </>
      )}
    />
  );
}

export interface ListedPoint {
  center: PreviewCenter;
  distanceKm: number | null;
}

export function PointList({ points, onOpen }: { points: ListedPoint[]; onOpen: (slug: string) => void }) {
  return (
    <ul className="grid gap-x-8 md:grid-cols-2 xl:grid-cols-3">
      {points.map(({ center, distanceKm }) => {
        const open = isOpenNow(center.operating_hours);
        return (
          <li
            key={center.slug}
            className="flex flex-col gap-3 border-b border-[var(--border-hairline)] py-5"
          >
            <div className="flex-1 space-y-1.5">
              <h3 className="pub-item__title">{center.name}</h3>
              <p className="flex items-start gap-2 text-[var(--ink-secondary)]">
                <MapPin className="mt-1.5 size-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
                <span>
                  {center.canton}, {center.address_line}
                </span>
              </p>
              <p className="flex flex-wrap gap-x-3 text-sm text-[var(--ink-muted)]">
                {open !== null && (
                  <span className={open ? 'font-semibold text-[var(--accent-ink)]' : 'font-semibold text-[var(--ink-secondary)]'}>
                    {open ? 'En horario de atención' : 'Fuera de horario'}
                  </span>
                )}
                <span>{center.operating_hours}</span>
                {distanceKm !== null && (
                  <span>
                    A {distanceKm < 10 ? distanceKm.toFixed(1).replace('.', ',') : Math.round(distanceKm)} km en línea recta
                  </span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <ButtonLink
                variant="quiet"
                icon={Navigation}
                href={directionsUrl(center.latitude, center.longitude)}
                target="_blank"
                rel="noreferrer"
                aria-label={`Cómo llegar a ${center.name} (abre Google Maps)`}
              >
                Cómo llegar
              </ButtonLink>
              <button type="button" className="pub-link" aria-label={`Ver ficha de ${center.name}`} onClick={() => onOpen(center.slug)}>
                Ver ficha
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
