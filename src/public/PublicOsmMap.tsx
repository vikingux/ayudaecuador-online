import { useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '../data/roadStretches';
import { loadBoundaries, loadZone, placeAt, polygonsOf, PROVINCES, readBoundaries, type Boundaries, type Painted } from './boundaries';
import { SEVERITY, type Point } from './data';
import { loadRoute } from './routes';
import { COUNTRY, group, groupTitle, LINE, mean, STREET_ZOOM, stretchOf, toFrame, type PublicMapProps } from './mapShared';

/** Desde aquí se dibujan las parroquias: más lejos, sus líneas taparían el mapa. */
const PARISH_ZOOM = 10;
/** Negro al 50 %: contrasta con el agua, que es azul, sin tapar los puntos. */
const LIMIT = '#000000';
/** Ámbar con borde café: no se confunde con el agua, los parques ni el rojo de las vías cerradas. */
const ZONE = { fill: '#f5a300', edge: '#7a4b00' };
/** Más oscuro cuanto más grave. La ficha del mapa dice qué lugar tiene cada severidad: el color no va solo. */
const LEVEL = { Minor: '#ffe08a', Moderate: '#ffcf4d', Severe: '#f08c00', Extreme: '#b3261e' };
/** Gris azulado y ancho: se lee como carretera, no como el tramo cortado, que va en rojo o café encima. */
const ROAD = '#5b6b7a';
const LIMITS_CREDIT = 'Límites aproximados: <a href="https://www.datosabiertos.gob.ec/dataset/organizacion-territorial-parroquial" target="_blank" rel="noreferrer">Ministerio de Gobierno</a> (CC BY)';

/** Más que el margen que se deja alrededor de los puntos al encuadrar, sumado de los dos lados. */
const MIN_SIZE = 96;

const SIGN = { center: '+', closed: '×', trouble: '!' };

function frame(map: L.Map, points: Point[]) {
  if (points.length) map.fitBounds(points.map((p) => [p.lat, p.lng] as LatLng), { padding: [48, 48], maxZoom: STREET_ZOOM, animate: false });
}

function pin(className: string, text: string, size: number): L.DivIcon {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  // Un lector de pantalla lee el nombre del lugar (title), no el signo.
  el.setAttribute('aria-hidden', 'true');
  return L.divIcon({ className: '', html: el, iconSize: [size, size] });
}

/** Mapa de OpenStreetMap: sin clave ni costo. */
export default function PublicOsmMap({ points, from, fit, province, zone, area, route, selected, onSelect, wheelZoom }: PublicMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [zoom, setZoom] = useState(7);
  const [painted, setPainted] = useState<Painted | 'failed' | null>(null);
  const [limits, setLimits] = useState<Boundaries | null>(null);
  const [road, setRoad] = useState<LatLng[][] | null>(null);

  useEffect(() => {
    const made = L.map(box.current!, { center: COUNTRY, zoom: 7, minZoom: 5, maxZoom: 19, zoomSnap: 0.5, scrollWheelZoom: wheelZoom });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(made);
    // Las líneas de las vías repiten lo que ya dicen los puntos y la lista.
    made.getPane('overlayPane')!.setAttribute('aria-hidden', 'true');
    // Los límites van debajo de las vías y los puntos, y no estorban al tocarlos.
    const under = made.createPane('limites');
    under.style.zIndex = '350';
    under.style.pointerEvents = 'none';
    under.setAttribute('aria-hidden', 'true');
    const tint = made.createPane('zona');
    tint.style.zIndex = '340';
    tint.style.pointerEvents = 'none';
    tint.setAttribute('aria-hidden', 'true');
    // La troncal va encima de los límites y debajo de los tramos y los puntos.
    const roads = made.createPane('rutas');
    roads.style.zIndex = '360';
    roads.style.pointerEvents = 'none';
    roads.setAttribute('aria-hidden', 'true');
    made.on('zoomend', () => setZoom(made.getZoom()));
    // Sin tamaño, Leaflet encuadra en una calle cualquiera y el mapa queda en gris: se espera a que lo tenga.
    const resize = new ResizeObserver(() => {
      made.invalidateSize({ animate: false });
      const { x, y } = made.getSize();
      if (Math.min(x, y) > MIN_SIZE) setMap(made);
    });
    resize.observe(box.current!);
    return () => {
      resize.disconnect();
      made.remove();
      setMap(null);
    };
  }, [wheelZoom]);

  const framed = toFrame(points, fit);
  const key = framed.map((p) => p.id).join();
  useEffect(() => {
    if (!map) return;
    const chosen = province && PROVINCES[province];
    if (chosen) {
      const [west, south, east, north] = chosen.box;
      map.fitBounds([[south, west], [north, east]], { padding: [16, 16], animate: false });
    } else if (framed.length) frame(map, framed);
    else map.setView(COUNTRY, 7, { animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, province]);

  useEffect(() => {
    setLimits(null);
    if (!province || !PROVINCES[province]) return;
    let alive = true;
    // Los límites son un extra: sin ellos el mapa sirve igual
    loadBoundaries(province).then((b) => alive && setLimits(b), () => {});
    return () => { alive = false; };
  }, [province]);

  useEffect(() => {
    setPainted(null);
    if (!zone) return;
    let alive = true;
    loadZone(zone).then((z) => alive && setPainted(z), () => alive && setPainted('failed'));
    return () => { alive = false; };
  }, [zone]);

  const routeKey = route ? `${route.province}|${route.ref}` : '';
  useEffect(() => {
    setRoad(null);
    if (!route) return;
    let alive = true;
    // La troncal es un extra: sin ella la vía sigue en la lista y en el mapa
    loadRoute(route).then((r) => alive && setRoad(r), () => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  useEffect(() => {
    if (!map || !road) return;
    const layer = L.polyline(road, { pane: 'rutas', interactive: false, color: ROAD, weight: 7, opacity: 0.45 }).addTo(map);
    // Una vía sin punto propio se encuadra con su troncal.
    if (!points.some((p) => p.id === selected)) map.fitBounds(layer.getBounds(), { padding: [24, 24], animate: false });
    return () => { layer.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, road]);

  const areas = painted && painted !== 'failed' ? painted.areas : null;
  useEffect(() => {
    if (!map || !areas?.length) return;
    const layer = L.featureGroup().addTo(map);
    const base = { pane: 'zona', interactive: false };
    for (const { parishes } of areas) {
      const shape = polygonsOf(parishes).map((rings) => rings.map((ring) => ring.map(([lng, lat]) => [lat, lng] as LatLng)));
      L.polygon(shape, { ...base, stroke: false, fillColor: ZONE.fill, fillOpacity: 0.35 }).addTo(layer);
      L.polyline(readBoundaries(parishes).lines.province, { ...base, color: ZONE.edge, weight: 2, opacity: 0.6 }).addTo(layer);
    }
    map.fitBounds(layer.getBounds(), { padding: [24, 24], animate: false });
    map.attributionControl.addAttribution(LIMITS_CREDIT);
    return () => {
      layer.remove();
      map.attributionControl.removeAttribution(LIMITS_CREDIT);
    };
  }, [map, areas]);

  useEffect(() => {
    if (!map || !area?.length) return;
    const layer = L.featureGroup().addTo(map);
    for (const { polygons, severity } of area) {
      L.polygon(polygons.map((ring) => [ring]), { pane: 'zona', interactive: false, color: ZONE.edge, weight: 1.5, opacity: 0.6, fillColor: LEVEL[severity], fillOpacity: severity === 'Extreme' ? 0.65 : 0.4 }).addTo(layer);
    }
    map.fitBounds(layer.getBounds(), { padding: [24, 24], animate: false });
    return () => { layer.remove(); };
  }, [map, area]);

  const near = zoom >= PARISH_ZOOM;
  useEffect(() => {
    if (!map || !limits) return;
    const layer = L.layerGroup().addTo(map);
    const draw = (lines: L.LatLngExpression[][], options: L.PolylineOptions) =>
      L.polyline(lines, { pane: 'limites', interactive: false, ...options }).addTo(layer);
    const { province: edge, canton, parish } = limits.lines;
    if (near) draw(parish, { color: LIMIT, weight: 1.5, opacity: 0.5, dashArray: '2 5' });
    draw(canton, { color: LIMIT, weight: 1.25, opacity: 0.5 });
    draw(edge, { color: '#ffffff', weight: 5, opacity: 0.6 });
    draw(edge, { color: LIMIT, weight: 2, opacity: 0.5 });
    map.attributionControl.addAttribution(LIMITS_CREDIT);
    return () => {
      layer.remove();
      map.attributionControl.removeAttribution(LIMITS_CREDIT);
    };
  }, [map, limits, near]);

  // Tocar el mapa dice en qué cantón y parroquia está ese lugar.
  useEffect(() => {
    if (!map || !limits) return;
    const popup = L.popup({ className: 'pub-map-place', closeButton: false, autoPanPadding: [16, 16] });
    const tell = ({ latlng }: L.LeafletMouseEvent) => {
      const place = placeAt(limits.parishes, latlng);
      if (!place) return void popup.remove();
      const text = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = place.canton;
      text.append(name, document.createElement('br'), place.parish);
      popup.setLatLng(latlng).setContent(text).openOn(map);
    };
    map.on('click', tell);
    return () => {
      map.off('click', tell);
      popup.remove();
    };
  }, [map, limits]);

  useEffect(() => {
    const target = points.find((p) => p.id === selected);
    if (!map || !target) return;
    const stretch = stretchOf(target);
    if (stretch) frame(map, (stretch.focus ?? stretch.path).map(([lat, lng]) => ({ lat, lng })));
    else map.setView(target, Math.max(map.getZoom(), STREET_ZOOM), { animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selected]);

  useEffect(() => {
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    // El tramo real de cada vía; el elegido se dibuja al final, encima de los demás.
    for (const p of [...points].sort((a, b) => Number(a.id === selected) - Number(b.id === selected))) {
      const stretch = stretchOf(p);
      if (!stretch) continue;
      const on = p.id === selected;
      const draw = (path: LatLng[], color: string, weight: number, opacity = 1) =>
        L.polyline(path, { color, weight, opacity }).on('click', () => onSelect(p.id)).addTo(layer);
      const strong = stretch.focus ?? stretch.path;
      if (stretch.focus) draw(stretch.path, LINE[p.kind], on ? 5 : 3, 0.45);
      draw(strong, '#ffffff', on ? 13 : 8);
      draw(strong, LINE[p.kind], on ? 8 : 4);
    }
    for (const members of group(points, zoom, selected)) {
      const [first] = members;
      if (members.length > 1) {
        L.marker(mean(members), { icon: pin(`pub-pin pub-pin--${first.kind} pub-pin--group`, String(members.length), 44), title: groupTitle(members) })
          .on('click', () => frame(map, members))
          .addTo(layer);
        continue;
      }
      const on = first.id === selected;
      // La vía elegida se muestra como tramo, sin un punto que parezca exacto.
      if (on && stretchOf(first)) continue;
      L.marker(first, { icon: pin(`pub-pin pub-pin--${first.kind}${on ? ' pub-pin--on' : ''}`, SIGN[first.kind], on ? 52 : 36), title: first.title, zIndexOffset: on ? 1000 : 0 })
        .on('click', () => onSelect(first.id))
        .addTo(layer);
    }
    if (from) L.marker(from, { icon: pin('pub-pin-me', '', 20), title: 'Tu ubicación', zIndexOffset: 500 }).addTo(layer);
    return () => {
      layer.remove();
    };
  }, [map, points, zoom, selected, from, onSelect]);

  return (
    <div className="pub-map__stack">
      <div ref={box} style={{ flex: 1, minHeight: 0, isolation: 'isolate' }} />
      {painted && (
        <p className="pub-map__card" role="status">
          {painted === 'failed'
            ? 'No pudimos cargar la zona. Revisa tu conexión y vuelve a elegir la alerta.'
            : `En color: ${painted.areas.map((a) => a.name).join(', ')}. ${painted.whole ? `La fuente no nombra cantones, por eso ${painted.areas.length > 1 ? 'van las provincias enteras' : 'va la provincia entera'}. ` : ''}Lo que queda sin color también puede tener riesgo.`}
        </p>
      )}
      {!!area?.length && (
        <div className="pub-map__card" role="status">
          {(Object.keys(SEVERITY) as (keyof typeof SEVERITY)[]).reverse().filter((s) => area.some((a) => a.severity === s)).map((s) => (
            <span key={s}>
              <span className="pub-map__level" style={{ background: LEVEL[s] }} aria-hidden="true" /> <strong>{SEVERITY[s]}:</strong> {[...new Set(area.filter((a) => a.severity === s).map((a) => a.name))].join('; ')}
            </span>
          ))}
          <span className="pub-item__meta">Zonas aproximadas que publicó el INAMHI. Lo que queda sin color también puede tener riesgo.</span>
        </div>
      )}
      {road && route && (
        <p className="pub-map__card" role="status">
          <span><span className="pub-map__road" aria-hidden="true" /> Carretera {route.ref} (OpenStreetMap)</span>
          <span className="pub-item__meta">Dice qué carretera es. El tramo afectado está en la lista.</span>
        </p>
      )}
    </div>
  );
}
