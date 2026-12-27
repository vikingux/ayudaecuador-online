import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { buildProvinceAreas, createInamhiSource, currentNotices, parseCap, readCantons, type CapAlert, type CantonGeometry } from '../server/inamhiAlerts.ts';
import { cap, cuadro, FEED, red, rss, url } from './fixtures/inamhi.mjs';
import { jsonFetch, startTestServer } from './helpers.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const cantones = readCantons(path.join(ROOT, 'public/geo/cantones.geojson'));
const ANTES = Date.parse('2099-01-02T00:00:00Z');
const leer = (...avisos: object[]) => avisos.map((a, i) => parseCap(cap(a), url(i))!) as CapAlert[];
type Point = [number, number];
type BBox = [number, number, number, number];
const syntheticRing = (...points: Point[]) => points;
const syntheticAlert = (polygons: Point[][]): CapAlert => ({
  id: 'synthetic-geometry', url: 'synthetic:geometry', type: 'Alert', references: [],
  sent: '2099-01-01T00:00:00.000Z', severity: 'Severe', starts: '2099-01-01T00:00:00.000Z',
  expires: '2099-01-03T00:00:00.000Z', headline: 'Synthetic geometry', description: 'Synthetic geometry',
  instruction: 'Synthetic geometry', areas: [{ name: 'Synthetic', polygons }],
 });

it('reutiliza la caché aunque convivan alertas históricas vencidas', () => {
  const active = leer({ id: 'cache-active', expires: '2099-01-03T00:00:00.000Z' })[0];
  const expired = leer({ id: 'cache-expired', expires: '2099-01-01T00:00:00.000Z' })[0];
  const now = Date.parse('2099-01-02T00:00:00.000Z');
  const first = currentNotices([expired, active], cantones, now);
  const second = currentNotices([expired, active], cantones, now);
  assert.notStrictEqual(second, first, 'currentNotices no mantiene caché global');
});

it('reutiliza la caché aunque una cancelación antigua acompañe a un aviso vigente', () => {
  const active = leer({ id: 'cache-cancel-active', expires: '2099-01-03T00:00:00.000Z' })[0];
  const cancelled = leer({ id: 'cache-cancel-old', type: 'Cancel', refs: ['cache-cancel-old'], expires: '2099-01-01T00:00:00.000Z' })[0];
  const now = Date.parse('2099-01-02T00:00:00.000Z');
  const first = currentNotices([cancelled, active], cantones, now);
  const second = currentNotices([cancelled, active], cantones, now);
  assert.notStrictEqual(second, first, 'currentNotices no mantiene caché global');
});

it('recalcula si el reloj retrocede después de observar una alerta vencida', () => {
  const alert = leer({ id: 'cache-clock', expires: '2099-01-03T00:00:00.000Z' })[0];
  const afterExpiry = Date.parse('2099-01-04T00:00:00.000Z');
  const beforeExpiry = Date.parse('2099-01-02T00:00:00.000Z');
  assert.deepEqual(currentNotices([alert], cantones, afterExpiry), []);
  assert.equal(currentNotices([alert], cantones, beforeExpiry).length, 1);
});

it('conserva y cachea el resultado válido cuando una alerta mezcla un anillo inválido', async () => {
  const malformed = cap({ id: 'mixed-invalid' }).replace(
    '</cap:polygon>',
    '</cap:polygon><cap:polygon>-1,-80 -1,-79 -1,-80</cap:polygon>',
  );
  const pedidos: string[] = [];
  const archivos = { [FEED]: rss([url(1)]), [url(1)]: malformed };
  const load = createInamhiSource({ fetch: red(archivos, pedidos), now: () => ANTES, cantons: () => cantones });
  const first = await load();
  const second = await load();
  assert.deepEqual(first.notices[0]?.provinces, ['Manabí']);
  assert.strictEqual(second.notices, first.notices, 'la fuente conserva el parcial válido hasta invalidar');
  assert.deepEqual(pedidos, [FEED, url(1)]);
});

it('descubre una alerta nueva después del intervalo de actualización aunque la caché siga vigente', async () => {
  let ahora = ANTES;
  const segunda = url(2);
  const archivos: Record<string, string> = { [FEED]: rss([url(1)]), [url(1)]: cap({ id: 'primera' }) };
  const pedidos: string[] = [];
  const load = createInamhiSource({ fetch: red(archivos, pedidos), now: () => ahora, cantons: () => cantones });
  await load();
  archivos[segunda] = cap({ id: 'segunda', area: 'Sierra', polygon: cuadro(-0.5, -78.8) });
  archivos[FEED] = rss([url(1), segunda]);
  ahora += 11 * 60_000;
  await load();
  await new Promise((resolve) => setImmediate(resolve));
  const refreshed = await load();
  assert.ok(pedidos.includes(segunda));
  assert.ok(refreshed.notices.some((notice) => notice.zones.some((zone) => zone.name === 'Sierra')));
});

it('mantiene Galápagos con un contorno CAP que repite puntos consecutivos', () => {
  const galapagos = cantones.find((canton) => canton.province === 'Galápagos');
  assert.ok(galapagos);
  const outer = galapagos.polygons[0].outer;
  const capRing = outer.map(([lng, lat]) => [lat, lng] as Point);
  capRing.splice(1, 0, capRing[0]);
  const alert: CapAlert = {
    id: 'galapagos-repeated', url: 'synthetic:galapagos', type: 'Alert', references: [],
    sent: '2099-01-01T00:00:00.000Z', severity: 'Severe', starts: '2099-01-01T00:00:00.000Z',
    expires: '2099-01-03T00:00:00.000Z', headline: 'Galápagos', description: 'synthetic', instruction: 'synthetic',
    areas: [{ name: 'Galápagos', polygons: [capRing] }],
  };
  assert.deepEqual(currentNotices([alert], cantones, ANTES)[0]?.provinces, ['Galápagos']);
});
const syntheticGeometry = (...polygons: Array<{ outer: Point[]; holes?: Point[][] }>): CantonGeometry => {
  const converted = polygons.map(({ outer, holes = [] }) => {
    const toGeo = (ring: Point[]) => ring.map(([lat, lng]) => [lng, lat] as Point);
    const geoOuter = toGeo(outer);
    const bbox = geoOuter.reduce((box: BBox, [lng, lat]) => [
      Math.min(box[0], lng), Math.min(box[1], lat), Math.max(box[2], lng), Math.max(box[3], lat),
    ], [Infinity, Infinity, -Infinity, -Infinity] as BBox) as BBox;
    return {
      outer: geoOuter,
      holes: holes.map(toGeo),
      bbox,
    };
  });
  const bbox = converted.reduce((box: BBox, polygon) => [
    Math.min(box[0], polygon.bbox[0]), Math.min(box[1], polygon.bbox[1]),
    Math.max(box[2], polygon.bbox[2]), Math.max(box[3], polygon.bbox[3]),
  ], [Infinity, Infinity, -Infinity, -Infinity] as BBox) as BBox;
  return {
    province: 'Manabí',
    polygons: converted,
    bbox,
  };
};
const syntheticProvinces = (polygons: Point[][], canton: CantonGeometry) => currentNotices(
  [syntheticAlert(polygons)], [canton], ANTES,
)[0]?.provinces ?? [];

describe('lectura de una alerta CAP', () => {
  it('toma la zona, las fechas y el texto, sin correos', () => {
    const [a] = leer({});
    assert.equal(a.expires, '2099-01-03T21:00:00.000Z');
    assert.equal(a.description, '• Lluvias fuertes & viento.');
    assert.equal(a.areas[0].polygons[0].length, 5);
    assert.doesNotMatch(JSON.stringify(a), /@/);
  });

  it('descarta pruebas, severidades desconocidas, fechas ilegibles y zonas fuera del país', () => {
    for (const malo of [{ status: 'Test' }, { status: 'Exercise' }, { severity: 'Unknown' }, { expires: 'mañana' }, { polygon: cuadro(40, -3) }, { polygon: '-1,-80 x,y -1,-79 -1,-80' }, { polygon: '' }]) {
      assert.equal(parseCap(cap(malo), url(1)), null, JSON.stringify(malo));
    }
  });
});

describe('avisos vigentes', () => {
  it('junta las alertas de un mismo aviso y deja la severidad mayor de cada zona', () => {
    const avisos = currentNotices(leer({ id: 'a', severity: 'Severe' }, { id: 'b', severity: 'Extreme' }, { id: 'c', severity: 'Moderate', area: 'Sierra', polygon: cuadro(-0.5, -78.8) }), cantones, ANTES);
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0].title, 'Lluvias y tormentas');
    assert.equal(avisos[0].severity, 'Extreme');
    assert.deepEqual(avisos[0].zones.map((z) => [z.name, z.severity]), [['Sierra', 'Moderate'], ['Litoral', 'Extreme']]);
  });

  it('las provincias salen de la zona, no del texto', () => {
    const [aviso] = currentNotices(leer({ text: 'Lluvias en Loja y Carchi.' }), cantones, ANTES);
    assert.deepEqual(aviso.provinces, ['Manabí']);
  });

  it('se quita al vencer, al cancelarse y al ser reemplazado', () => {
    assert.equal(currentNotices(leer({}), cantones, Date.parse('2099-01-03T21:00:00Z')).length, 0);
    const refs = 'alguien@example.com,a,2099-01-01T10:00:00-05:00';
    assert.equal(currentNotices(leer({ id: 'a' }, { id: 'b', type: 'Cancel', refs }), cantones, ANTES).length, 0);
    const [nuevo, ...otros] = currentNotices(leer({ id: 'a' }, { id: 'b', type: 'Update', refs, severity: 'Moderate' }), cantones, ANTES);
    assert.equal(otros.length, 0);
    assert.equal(nuevo.severity, 'Moderate');
  });
});

describe('intersección geométrica de zonas sintéticas', () => {
  it('incluye una provincia cuando la alerta solo intersecta una parte del polígono', () => {
    const alerta = [syntheticRing([0, 0], [0, 2], [2, 2], [2, 0], [0, 0])];
    assert.deepEqual(syntheticProvinces(alerta, syntheticGeometry({ outer: syntheticRing([0, 0], [0, 10], [10, 10], [10, 0], [0, 0]) })), ['Manabí']);
  });

  it('incluye un polígono completamente contenido en la alerta', () => {
    const alerta = [syntheticRing([0, 0], [0, 10], [10, 10], [10, 0], [0, 0])];
    assert.deepEqual(syntheticProvinces(alerta, syntheticGeometry({ outer: syntheticRing([0, 0], [0, 10], [10, 10], [10, 0], [0, 0]) })), ['Manabí']);
  });

  it('considera todas las componentes de un multipolígono', () => {
    const alerta = [
      syntheticRing([0, 0], [0, 1], [1, 1], [1, 0], [0, 0]),
      syntheticRing([8, 8], [8, 10], [10, 10], [10, 8], [8, 8]),
    ];
    assert.deepEqual(syntheticProvinces(alerta, syntheticGeometry(
      { outer: syntheticRing([0, 0], [0, 2], [2, 2], [2, 0], [0, 0]) },
      { outer: syntheticRing([8, 8], [8, 10], [10, 10], [10, 8], [8, 8]) },
    )), ['Manabí']);
  });

  it('detecta una intersección con una geometría cóncava', () => {
    const alerta = [syntheticRing(
      [0, 0], [0, 10], [4, 10], [4, 4], [10, 4], [10, 0], [0, 0],
    )];
    assert.deepEqual(syntheticProvinces(alerta, syntheticGeometry({
      outer: syntheticRing([0, 0], [0, 10], [4, 10], [4, 4], [10, 4], [10, 0], [0, 0]),
    })), ['Manabí']);
  });

  it('no trata un hueco interior como área de alerta', () => {
    const exterior = syntheticRing([0, 0], [0, 10], [10, 10], [10, 0], [0, 0]);
    const hueco = syntheticRing([3, 3], [3, 7], [7, 7], [7, 3], [3, 3]);
    assert.deepEqual(syntheticProvinces([hueco], syntheticGeometry({
      outer: syntheticRing([0, 0], [0, 10], [10, 10], [10, 0], [0, 0]),
      holes: [syntheticRing([3, 3], [3, 7], [7, 7], [7, 3], [3, 3])],
    })), []);
  });

  it('excluye el contacto exclusivo de borde', () => {
    const alerta = [syntheticRing([0, 2], [0, 4], [2, 4], [2, 2], [0, 2])];
    assert.deepEqual(syntheticProvinces(alerta, syntheticGeometry({
      outer: syntheticRing([0, 0], [0, 2], [2, 2], [2, 0], [0, 0]),
    })), []);
  });

  it('aplica los umbrales por provincia y por zona sin convertir unidades', () => {
    const provincia = syntheticGeometry({ outer: syntheticRing([0, 0], [0, 100], [100, 100], [100, 0], [0, 0]) });
    const franja = syntheticRing([0, 0], [0, 0.5], [100, 0.5], [100, 0], [0, 0]);
    const remota = syntheticRing([0, 200], [0, 1200], [1000, 1200], [1000, 200], [0, 200]);
    assert.deepEqual(syntheticProvinces([franja, remota], provincia), []);
    const unoPorCiento = syntheticRing([0, 0], [0, 2], [100, 2], [100, 0], [0, 0]);
    assert.deepEqual(syntheticProvinces([unoPorCiento, remota], provincia), ['Manabí']);
    const diezPorCiento = syntheticRing([0, 0], [0, 20], [20, 20], [20, 0], [0, 0]);
    assert.deepEqual(syntheticProvinces([diezPorCiento], provincia), ['Manabí']);
  });
});

describe('descarte por caja antes del cruce exacto', () => {
  const areas = buildProvinceAreas(cantones);
  const conCaja = (bbox: BBox) => new Map([...areas].map(([province, area]) => [province, { ...area, bbox }]));

  it('da las mismas provincias que cruzar todas las zonas con todas', () => {
    // Una cuadrícula sobre el continente y Galápagos, con zonas chicas y grandes
    const avisos = [[-4.8, -81], [-3, -79.5], [-1.2, -80.6], [-0.3, -78.5], [0.6, -79.8], [-2, -77], [-1, -91.5], [-5.5, -88]]
      .flatMap(([lat, lng], i) => [0.3, 1.5].map((lado) => ({ id: `${i}-${lado}`, text: `${i}-${lado}`, polygon: cuadro(lat, lng, lado) })));
    const alertas = leer(...avisos);
    const todo = currentNotices(alertas, cantones, ANTES, conCaja([-Infinity, -Infinity, Infinity, Infinity]));
    assert.equal(todo.length, avisos.length);
    assert.ok(new Set(todo.flatMap((a) => a.provinces)).size >= 10);
    assert.deepEqual(currentNotices(alertas, cantones, ANTES, areas), todo);
  });

  it('no cruza una provincia cuya caja queda lejos de la zona', () => {
    assert.deepEqual(currentNotices(leer({}), cantones, ANTES, conCaja([10, 10, 11, 11]))[0].provinces, []);
  });
});

describe('lectura del canal', { timeout: 60000 }, () => {
  it('cachea por instancia sin recalcular alertas históricas o cancelaciones antiguas', async () => {
    let ahora = ANTES;
    const archivos = { [FEED]: rss([url(1), url(2), url(3)]),
      [url(1)]: cap({ id: 'vigente', expires: '2099-01-03T00:00:00Z' }),
      [url(2)]: cap({ id: 'vencida', expires: '2099-01-01T00:00:00Z' }),
      [url(3)]: cap({ id: 'cancelada', type: 'Cancel', refs: 'alguien@example.com,vencida,2099-01-01T00:00:00Z', expires: '2099-01-01T00:00:00Z' }) };
    const load = createInamhiSource({ fetch: red(archivos), now: () => ahora, cantons: () => cantones });
    const first = await load();
    const second = await load();
    assert.strictEqual(second.notices, first.notices);
    ahora = Date.parse('2099-01-04T00:00:00Z');
    assert.notStrictEqual((await load()).notices, second.notices);
  });

  it('pide cada archivo una vez, espera 10 minutos y no sigue enlaces a otro lugar', async () => {
    let ahora = ANTES;
    const pedidos: string[] = [];
    const archivos = { [FEED]: rss([url(1), 'https://example.com/2026.xml', `${url(1)}?x=1`]), [url(1)]: cap() };
    const load = createInamhiSource({ fetch: red(archivos, pedidos), now: () => ahora });
    const [a, b] = await Promise.all([load(), load()]);
    assert.equal(a.notices.length, 1);
    assert.deepEqual(b, a);
    ahora += 9 * 60_000;
    await load();
    assert.deepEqual(pedidos, [FEED, url(1)]);
    ahora += 2 * 60_000;
    await load();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(pedidos, [FEED, url(1), FEED]);
  });

  it('si el canal falla conserva lo último, y aun así lo quita al vencer', async () => {
    let ahora = ANTES;
    const archivos: Record<string, string> = { [FEED]: rss([url(1)]), [url(1)]: cap() };
    const load = createInamhiSource({ fetch: red(archivos), now: () => ahora });
    const leido = (await load()).checked_at;
    delete archivos[FEED];
    ahora += 11 * 60_000;
    await load();
    await new Promise((r) => setTimeout(r, 20));
    const despues = await load();
    assert.equal(despues.notices.length, 1);
    assert.equal(despues.checked_at, leido);
    ahora = Date.parse('2099-01-04T00:00:00Z');
    assert.equal((await load()).notices.length, 0);
  });

  it('sin conexión desde el inicio responde vacío, y una respuesta enorme no se lee', async () => {
    for (const archivos of [{}, { [FEED]: `<rss>${'x'.repeat(600 * 1024)}` }]) {
      const vacio = await createInamhiSource({ fetch: red(archivos), now: () => ANTES })();
      assert.deepEqual([vacio.checked_at, vacio.notices], [null, []]);
    }
  });

  it('la ruta pública entrega el aviso con su zona', async () => {
    const server = await startTestServer({
      INAMHI_DE_PRUEBA: '1',
      NODE_OPTIONS: `--import ${pathToFileURL(path.join(ROOT, 'tests/fixtures/inamhi.mjs')).href}`,
    });
    try {
      const { res, body } = await jsonFetch(`${server.baseUrl}/api/public/inamhi`);
      assert.equal(res.status, 200);
      const [aviso] = body.notices as any[];
      assert.equal(aviso.zones[0].name, 'Litoral');
      assert.deepEqual(aviso.provinces, ['Manabí']);
      assert.doesNotMatch(JSON.stringify(body), /@/);
    } finally {
      await server.stop();
    }
  });
});

it('benchmarka la ruta real de la fuente y su caché por instancia', async () => {
  const alerts: CapAlert[] = Array.from({ length: 40 }, (_, index) => {
    const lat = -4 + (index % 8) * 0.8;
    const lng = -81 + Math.floor(index / 8) * 0.8;
    return {
      id: `benchmark-${index}`, url: `https://cap-sources.s3.amazonaws.com/ec-inamhi-es/2099-02-${String(index + 1).padStart(2, '0')}.xml`, type: 'Alert', references: [],
      sent: '2099-01-01T00:00:00.000Z', severity: 'Severe', starts: '2099-01-01T00:00:00.000Z',
      expires: '2099-01-03T00:00:00.000Z', headline: `Benchmark ${index}`, description: 'Synthetic benchmark',
      instruction: 'Synthetic benchmark', areas: [{ name: `Benchmark ${index}`, polygons: [[
        [lat, lng], [lat, lng + 0.6], [lat + 0.6, lng + 0.6], [lat + 0.6, lng], [lat, lng],
      ]] }],
    };
  });
  const links = alerts.map((alert) => alert.url);
  const archivos = Object.fromEntries(links.map((link, index) => [link, cap({ id: `benchmark-${index}`, polygon: cuadro(-4 + (index % 8) * 0.8, -81 + Math.floor(index / 8) * 0.8, 0.6) })]));
  const pedidos: string[] = [];
  archivos[FEED] = rss(links);
  const now = Date.parse('2099-01-02T00:00:00.000Z');
  const load = createInamhiSource({ fetch: red(archivos, pedidos), now: () => now, cantons: () => cantones });
  const coldStarted = performance.now();
  const cold = await load();
  const coldMs = performance.now() - coldStarted;
  const repeatedStarted = performance.now();
  for (let i = 0; i < 100; i++) await load();
  const repeatedMs = performance.now() - repeatedStarted;
  assert.ok(cold.notices.length > 0);
  assert.strictEqual((await load()).notices, cold.notices);
  assert.equal(pedidos.length, 41);
  const effectiveKeyChars = links.reduce((sum, link, index) => sum + link.length + `|benchmark-${index}|Alert|2099-01-01T15:00:00.000Z|2099-01-03T21:00:00.000Z|`.length, 0);
  console.log(JSON.stringify({ cantons: cantones.length, alerts: links.length, cold_ms: Number(coldMs.toFixed(2)), repeated_100_ms: Number(repeatedMs.toFixed(2)), repeated_average_ms: Number((repeatedMs / 100).toFixed(3)), feed_requests: pedidos.length, effective_key_chars: effectiveKeyChars }));
});
