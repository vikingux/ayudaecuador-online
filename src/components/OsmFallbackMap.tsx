import { useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { PreviewCenter } from '../types/sitedeck';
import { openNeeds } from './centerWords';
import { INFRA_CATEGORY_LABELS, type InfrastructureReport } from './InfrastructureReportsPanel';
import { directionsUrl, roadStaleNotice } from '../lib/situation';
import { centerPinPalette, centerZoom, type CenterPinPalette } from '../lib/osmFallback';
import { activeProvince, BOUNDARIES_ATTRIBUTION, boundaryStyle, provinceFile, readBoundariesOn, saveBoundariesOn } from '../lib/territoryLayer';

const localStore = () => (typeof window === 'undefined' ? null : window.localStorage);

export interface OsmFallbackMapProps {
  centers: PreviewCenter[];
  infrastructureReports?: InfrastructureReport[];
  selectedCenter: PreviewCenter | null;
  onSelectCenter: (center: PreviewCenter) => void;
  onOpenDrawer: (center: PreviewCenter) => void;
  onOpenInfraReport?: (report: InfrastructureReport) => void;
  /** Provincia elegida en el filtro: sus límites se dibujan. Vacío: ninguna. */
  province?: string;
}

const INITIAL_CENTER: [number, number] = [-1.45, -78.6];
const INITIAL_ZOOM = 6;

/** Todos los centros. Galápagos está a 1.000 km: solo se encuadra si no hay nada en el continente. */
function fitCenters(map: L.Map, centers: PreviewCenter[]): void {
  const placed = centers.filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude));
  const continental = placed.filter((c) => c.longitude > -85);
  const bounds = L.latLngBounds((continental.length ? continental : placed).map((c): [number, number] => [c.latitude, c.longitude]));
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 10, animate: false });
}

function makeCircleIcon(palette: CenterPinPalette, selected = false): L.DivIcon {
  const size = selected ? 40 : 24;
  const el = document.createElement('span');
  el.textContent = palette.glyph;
  // Un lector de pantalla lee el nombre del lugar (title), no el signo.
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = [
    'display:flex',
    'align-items:center',
    'justify-content:center',
    `width:${size}px`,
    `height:${size}px`,
    'border-radius:9999px',
    `background:${selected ? '#ffc91f' : palette.background}`,
    `border:${selected ? '4px solid #0e1726' : `2px solid ${palette.borderColor}`}`,
    `color:${selected ? '#0e1726' : palette.glyphColor}`,
    'font-weight:700',
    `font-size:${selected ? 20 : 12}px`,
    'line-height:1',
    'box-shadow:0 2px 6px rgba(28,25,23,0.35)',
  ].join(';');
  return L.divIcon({
    className: 'ayudaec-osm-pin',
    html: el,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

function makeNeedsChip(center: PreviewCenter): HTMLElement | null {
  const need = openNeeds(center)[0];
  if (!need) return null;
  const chip = document.createElement('div');
  chip.style.cssText =
    'margin:6px 0 0;padding:5px 7px;border-radius:4px;border:1px solid #e7e5e4;background:#fafaf9;font-size:11px;line-height:1.35;color:#1c1917;';
  const urgency = document.createElement('strong');
  urgency.textContent = `${need.urgency}:`;
  urgency.style.color = need.urgency === 'critica' ? '#b91c1c' : '#92400e';
  chip.append(urgency, document.createTextNode(` ${need.item_name} (${need.quantity_needed})`));
  return chip;
}

function makeActionButton(
  label: string,
  background: string,
  onClick: () => void
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.style.cssText = `padding:4px 9px;border:0;border-radius:4px;background:${background};color:#ffffff;font-size:11px;font-weight:600;cursor:pointer;`;
  button.addEventListener('click', onClick);
  return button;
}

function buildCenterPopup(
  center: PreviewCenter,
  onOpenDrawer: (center: PreviewCenter) => void
): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'max-width:260px;margin:0;color:#1c1917;line-height:1.35;';

  const meta = document.createElement('div');
  meta.textContent = `${center.province} · ${center.canton} · ${center.operational_status}`;
  meta.style.cssText = 'font-size:11px;font-weight:500;color:#78716c;';

  const title = document.createElement('div');
  title.textContent = center.name;
  title.style.cssText = 'margin:2px 0 0;font-size:14px;font-weight:700;color:#0c0a09;line-height:1.25;';

  const address = document.createElement('div');
  address.textContent = center.address_line;
  address.style.cssText = 'margin:2px 0 0;font-size:11px;color:#57534e;';

  root.append(meta, title, address);

  const chip = makeNeedsChip(center);
  if (chip) root.append(chip);

  const directions = document.createElement('a');
  directions.textContent = 'Cómo llegar';
  directions.href = directionsUrl(center.latitude, center.longitude);
  directions.target = '_blank';
  directions.rel = 'noreferrer';
  directions.style.cssText = 'padding:4px 9px;border-radius:4px;background:#0a4a9e;color:#ffffff;font-size:11px;font-weight:600;text-decoration:none;';

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;';
  actions.append(
    makeActionButton('Abrir ficha', '#0e1726', () => onOpenDrawer(center)),
    directions
  );
  root.append(actions);
  return root;
}

function buildInfraPopup(
  report: InfrastructureReport,
  onOpenInfraReport?: (report: InfrastructureReport) => void
): HTMLElement {
  const root = document.createElement('div');
  root.style.cssText = 'max-width:260px;margin:0;color:#1c1917;line-height:1.35;';

  const meta = document.createElement('div');
  meta.textContent = `${report.folio} · ${INFRA_CATEGORY_LABELS[report.category]}`;
  meta.style.cssText = 'font-size:11px;font-weight:500;color:#92400e;';

  const title = document.createElement('div');
  title.textContent = report.title;
  title.style.cssText = 'margin:2px 0 0;font-size:14px;font-weight:700;color:#0c0a09;line-height:1.25;';

  const subtitle = document.createElement('div');
  subtitle.textContent = `${report.canton}, ${report.province} · ${report.status}`;
  subtitle.style.cssText = 'margin:2px 0 0;font-size:11px;color:#57534e;';

  const description = document.createElement('div');
  description.textContent = report.description;
  description.style.cssText = 'margin:4px 0 0;font-size:11px;color:#44403c;';

  root.append(meta, title, subtitle);
  const staleText = roadStaleNotice(report);
  if (staleText) {
    const stale = document.createElement('div');
    stale.textContent = staleText;
    stale.style.cssText = 'margin:2px 0 0;font-size:11px;font-weight:600;color:#92400e;';
    root.append(stale);
  }
  root.append(description);
  if (onOpenInfraReport) {
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:6px;margin-top:8px;';
    actions.append(
      makeActionButton('Abrir ficha completa', '#0e1726', () => onOpenInfraReport(report))
    );
    root.append(actions);
  }
  return root;
}

export default function OsmFallbackMap({
  centers,
  infrastructureReports = [],
  selectedCenter,
  onSelectCenter,
  onOpenDrawer,
  onOpenInfraReport,
  province = '',
}: OsmFallbackMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const rendererRef = useRef<L.Canvas | null>(null);
  /** Una capa por provincia ya pedida: si se vuelve a ella, no se baja otra vez. */
  const provinceLayersRef = useRef<Map<string, L.GeoJSON>>(new Map());
  const provinceRef = useRef(province);
  const boundariesOnRef = useRef(true);
  const centersLayerRef = useRef<L.LayerGroup | null>(null);
  const infraLayerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const callbacksRef = useRef({ onSelectCenter, onOpenDrawer, onOpenInfraReport });
  const selectedSlugRef = useRef<string | null>(null);
  const highlightedSlugRef = useRef<string | null>(null);
  const lastSelectionSlugRef = useRef<string | null>(null);

  useEffect(() => {
    callbacksRef.current = { onSelectCenter, onOpenDrawer, onOpenInfraReport };
  }, [onSelectCenter, onOpenDrawer, onOpenInfraReport]);

  const [boundariesOn, setBoundariesOn] = useState(() => readBoundariesOn(localStore()));
  const [mapReady, setMapReady] = useState(false);
  const selectedSlug = selectedCenter?.slug ?? null;
  selectedSlugRef.current = selectedSlug;

  boundariesOnRef.current = boundariesOn;
  provinceRef.current = province;

  /**
   * Dibuja los cantones y las parroquias de una sola provincia: la elegida o la que se mira de cerca.
   * Su archivo se baja la primera vez que hace falta; si no llega, el mapa sigue igual.
   */
  const updateBoundaries = (map: L.Map) => {
    const center = map.getCenter();
    const dpa = boundariesOnRef.current ? activeProvince(provinceRef.current, map.getZoom(), center) : null;
    for (const [code, layer] of provinceLayersRef.current) if (code !== dpa) layer.remove();
    if (!rendererRef.current) return;
    // Sin provincia que dibujar, se quita también el lienzo; vuelve solo con la próxima capa.
    if (!dpa) {
      rendererRef.current.remove();
      return;
    }
    let layer = provinceLayersRef.current.get(dpa);
    if (!layer) {
      const made = L.geoJSON(undefined, {
        pane: 'limites',
        renderer: rendererRef.current,
        interactive: false,
        style: (feature) => boundaryStyle(feature?.properties?.nivel),
        attribution: BOUNDARIES_ATTRIBUTION,
      } as L.GeoJSONOptions);
      provinceLayersRef.current.set(dpa, made);
      fetch(provinceFile(dpa))
        .then((res) => {
          if (!res.ok) throw new Error(`${res.status}`);
          return res.json();
        })
        .then((data) => made.addData(data))
        .catch(() => {
          made.remove();
          if (provinceLayersRef.current.get(dpa) === made) provinceLayersRef.current.delete(dpa);
        });
      layer = made;
    }
    layer.addTo(map);
  };

  // Crea el mapa una sola vez.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      minZoom: 5,
      maxZoom: 19,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(map);

    // Los límites van en su propia capa, debajo de los centros y sin recibir clics.
    const boundariesPane = map.createPane('limites');
    boundariesPane.style.zIndex = '350';
    boundariesPane.style.pointerEvents = 'none';
    rendererRef.current = L.canvas({ pane: 'limites', padding: 0.5 });
    map.on('zoomend moveend', () => updateBoundaries(map));

    centersLayerRef.current = L.layerGroup().addTo(map);
    infraLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setMapReady(true);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => map.invalidateSize());
      resizeObserver.observe(container);
    }
    const frame = window.requestAnimationFrame(() => map.invalidateSize());

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      rendererRef.current = null;
      provinceLayersRef.current.clear();
      setMapReady(false);
      centersLayerRef.current = null;
      infraLayerRef.current = null;
      markersRef.current.clear();
    };
  }, []);

  // Límites: cambian con el interruptor y con la provincia elegida.
  useEffect(() => {
    if (mapRef.current) updateBoundaries(mapRef.current);
  }, [boundariesOn, province, mapReady]);

  const toggleBoundaries = () => {
    setBoundariesOn((on) => {
      saveBoundariesOn(localStore(), !on);
      return !on;
    });
  };

  // Centros verificados.
  useEffect(() => {
    const map = mapRef.current;
    const layer = centersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    markersRef.current.clear();

    for (const center of centers) {
      if (!Number.isFinite(center.latitude) || !Number.isFinite(center.longitude)) continue;
      const palette = centerPinPalette(center);
      const isSelected = selectedSlugRef.current === center.slug;
      const marker = L.marker([center.latitude, center.longitude], {
        icon: makeCircleIcon(palette, isSelected),
        title: `${center.name} (${center.canton}, ${center.province})`,
        keyboard: true,
        riseOnHover: true,
      });
      marker.bindPopup(
        () =>
          buildCenterPopup(
            center,
            (value) => callbacksRef.current.onOpenDrawer(value)
          ),
        { maxWidth: 280, minWidth: 220, autoPan: true }
      );
      marker.on('click', () => callbacksRef.current.onSelectCenter(center));
      marker.addTo(layer);
      markersRef.current.set(center.slug, marker);
    }

    if (!selectedSlugRef.current) fitCenters(map, centers);
  }, [centers]);

  // Vías y alertas de infraestructura.
  useEffect(() => {
    const layer = infraLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const report of infrastructureReports) {
      if (!Number.isFinite(report.latitude) || !Number.isFinite(report.longitude)) continue;
      const palette: CenterPinPalette = {
        background: report.urgency === 'critica' ? '#7c2d12' : '#4338ca',
        borderColor: '#f4f1ea',
        glyphColor: '#ffffff',
        glyph: 'I',
      };
      const marker = L.marker([report.latitude, report.longitude], {
        icon: makeCircleIcon(palette),
        title: `${report.folio}: ${report.title}`,
        keyboard: true,
        riseOnHover: true,
      });
      marker.bindPopup(
        () =>
          buildInfraPopup(report, (value) => callbacksRef.current.onOpenInfraReport?.(value)),
        { maxWidth: 280, minWidth: 220, autoPan: true }
      );
      marker.addTo(layer);
    }
  }, [infrastructureReports]);

  // Al seleccionar una tarjeta o un centro, mueve el mapa y destaca su pin.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const previousSlug = highlightedSlugRef.current;
    if (previousSlug && previousSlug !== selectedSlug) {
      const previousCenter = centers.find((item) => item.slug === previousSlug);
      const previousMarker = markersRef.current.get(previousSlug);
      if (previousCenter && previousMarker) {
        previousMarker.setIcon(makeCircleIcon(centerPinPalette(previousCenter), false));
        previousMarker.setZIndexOffset(0);
        previousMarker.unbindTooltip();
      }
      highlightedSlugRef.current = null;
    }

    if (!selectedSlug) {
      if (lastSelectionSlugRef.current) fitCenters(map, centers);
      lastSelectionSlugRef.current = null;
      return;
    }
    const center = centers.find((item) => item.slug === selectedSlug);
    const marker = markersRef.current.get(selectedSlug);
    if (!center || !marker) return;

    marker.setIcon(makeCircleIcon(centerPinPalette(center), true));
    marker.setZIndexOffset(1000);
    marker.unbindTooltip();
    const label = document.createElement('strong');
    label.textContent = center.name;
    marker.bindTooltip(label, { permanent: true, direction: 'bottom', offset: [0, 22] });
    highlightedSlugRef.current = selectedSlug;

    // Si solo llegan datos nuevos, no se mueve el mapa: quizá la persona ya lo acomodó.
    if (lastSelectionSlugRef.current === selectedSlug) return;
    lastSelectionSlugRef.current = selectedSlug;
    map.setView([center.latitude, center.longitude], centerZoom(center), { animate: false });
  }, [selectedSlug, centers]);

  return (
    <div className="space-y-2.5">
      <div className="relative h-[460px] lg:h-[580px] w-full rounded-xl overflow-hidden border border-stone-200 bg-stone-100">
        <div
          ref={containerRef}
          className="absolute inset-0"
          role="application"
          aria-label="Mapa de centros verificados con OpenStreetMap"
        />

        <button
          type="button"
          onClick={toggleBoundaries}
          aria-pressed={boundariesOn}
          className="absolute top-3 right-3 z-[1000] inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)]/95 px-3 py-2 text-[12px] font-semibold text-[var(--ink-primary)] shadow-sm backdrop-blur"
        >
          <span
            aria-hidden="true"
            className={`h-3.5 w-3.5 rounded-sm border-2 border-stone-600 ${boundariesOn ? 'bg-stone-600' : 'bg-transparent'}`}
          />
          Límites de cantones y parroquias
        </button>

        <div className="pointer-events-none absolute bottom-7 left-3 right-3 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div className="pointer-events-auto bg-[var(--surface-panel)]/95 backdrop-blur border border-[var(--border-hairline)] rounded-lg px-3 py-2 shadow-sm flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-700" aria-hidden="true" />
              <span>Crítico activo</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0a4a9e]" aria-hidden="true" />
              <span>Activo</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#7a4b00]" aria-hidden="true" />
              <span>Saturado</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-700" aria-hidden="true" />
              <span>Infraestructura ({infrastructureReports.length})</span>
            </span>
            <span className="text-[var(--ink-muted)]">·</span>
            <span className="text-[var(--ink-muted)]">Complementaria al ECU 911</span>
          </div>
        </div>
      </div>
    </div>
  );
}
