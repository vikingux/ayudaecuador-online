import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { readReviewed, isOld, formatWhen } from '../src/public/data.ts';
import { createReviewedSource, decodeReviewedSnapshot, encodeReviewedSnapshot, REVIEWED_CACHE_KEY, REVIEWED_CACHE_MAX_AGE_MS } from '../src/public/reviewedCache.ts';

const at = '2026-12-23T10:00:00.000Z';
const row = (id = 'refugio', extra: Record<string, unknown> = {}) => ({
  id, title: 'Escuela pública (refugio)', category: 'albergue', operational_status: 'activo',
  curation_state: 'aprobado', city: 'Portoviejo', province: 'Manabí', address_or_ref: 'Escuela central',
  created_at: '2026-12-20T10:00:00.000Z', last_confirmed_at: at, ...extra,
});
const response = (items: unknown[], generated_at = at) => new Response(JSON.stringify({ items, generated_at }), { headers: { 'Content-Type': 'application/json' } });
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(initial: string | null = null, online = true, failedWrites = 0, writeError = new DOMException('Sin espacio', 'QuotaExceededError')) {
  let stored = initial;
  let connected = online;
  const events = new EventTarget();
  const writes: string[] = [];
  const removals: string[] = [];
  const requests: { url: RequestInfo | URL; options?: RequestInit; resolve: (value: Response) => void; reject: (error: Error) => void }[] = [];
  const source = createReviewedSource(readReviewed, {
    storage: () => ({
      getItem: (key) => { assert.equal(key, REVIEWED_CACHE_KEY); return stored; },
      setItem: (key, value) => {
        assert.equal(key, REVIEWED_CACHE_KEY);
        writes.push(value);
        if (writes.length <= failedWrites) throw writeError;
        stored = value;
      },
      removeItem: (key) => { assert.equal(key, REVIEWED_CACHE_KEY); removals.push(key); stored = null; },
    }),
    fetch: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
    online: () => connected, events,
  });
  return {
    source, requests, writes, removals, stored: () => stored,
    externalChange(value: string | null) {
      stored = value;
      events.dispatchEvent(Object.assign(new Event('storage'), { key: REVIEWED_CACHE_KEY, newValue: value }));
    },
    connection(value: boolean) { connected = value; events.dispatchEvent(new Event(value ? 'online' : 'offline')); },
  };
}

describe('copia pública revisada', () => {
  beforeEach((t) => {
    assert.ok('mock' in t);
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-23T10:02:00Z') });
  });

  it('guarda solo albergues y necesidades seleccionados, sin campos sensibles ni otras capas', () => {
    const data = readReviewed({ items: [
      row('refugio', { summary: 'RESUMEN_PRIVADO', private_key: 'CLAVE_PRIVADA', photos: ['FOTO_PRIVADA'], latitude: -1, longitude: -80, help_types: ['techo', 'salud', 'inventado'], sources: [{ url: 'https://fuente.example/privada' }] }),
      row('pedido', { category: 'necesidad', operational_status: 'abierta', items_or_capacity: 'Agua, alimentos', latitude: -2.5151, longitude: -79.5151 }),
      row('voluntarios', { category: 'necesidad', operational_status: 'abierta', title: 'Se necesitan voluntarios' }),
      row('emergencia', { category: 'necesidad', operational_status: 'abierta', title: 'Viviendas inundadas' }),
      row('borrador', { curation_state: 'borrador' }),
      row('cerrado', { operational_status: 'cerrado' }),
      row('via', { category: 'via', operational_status: 'cerrada' }),
    ] });
    const raw = encodeReviewedSnapshot(data, at);
    const snapshot = JSON.parse(raw);
    assert.deepEqual(Object.keys(snapshot).sort(), ['albergues', 'generatedAt', 'necesidades', 'savedAt', 'version']);
    assert.deepEqual(snapshot.albergues.map((i: any) => i.id), ['refugio']);
    assert.deepEqual(snapshot.necesidades.map((i: any) => i.id), ['pedido', 'voluntarios']);
    assert.equal(snapshot.albergues[0].title, 'Escuela pública');
    assert.equal(snapshot.albergues[0].sub, 'Escuela central, Portoviejo, Manabí');
    assert.equal(snapshot.albergues[0].at, at);
    // Lo único que se guarda de un albergue. Todo sale ya en la lista pública y describe el lugar, no a una persona:
    // cuál es (id, title), dónde queda (sub, provinces, point), qué entrega (gives) y de cuándo es el dato (at, freshHours).
    assert.deepEqual(Object.keys(snapshot.albergues[0]).sort(), ['at', 'freshHours', 'gives', 'id', 'point', 'provinces', 'sub', 'title']);
    assert.deepEqual(snapshot.albergues[0].point, { lat: -1, lng: -80 });
    assert.deepEqual(snapshot.albergues[0].gives, ['salud', 'techo']);
    // Una necesidad puede ser de una casa: su punto no se guarda.
    assert.deepEqual(Object.keys(snapshot.necesidades[0]).sort(), ['at', 'donatable', 'freshHours', 'id', 'provinces', 'sub', 'title']);
    assert.equal(snapshot.necesidades[0].donatable, true);
    assert.ok(!snapshot.necesidades[1].donatable);
    for (const forbidden of ['RESUMEN_PRIVADO', 'CLAVE_PRIVADA', 'FOTO_PRIVADA', 'fuente.example', 'summary', 'source', 'action', 'latitude', 'longitude', 'facts', 'text', 'inventado', '5151']) {
      assert.equal(raw.includes(forbidden), false, forbidden);
    }
    const restored = decodeReviewedSnapshot(raw);
    assert.deepEqual(restored.data.albergues[0].point, { lat: -1, lng: -80 });
    assert.equal(restored.data.necesidades[0].point, null);
    assert.equal(restored.data.albergues[0].source, null);
    assert.equal(restored.data.albergues[0].action, undefined);
    assert.deepEqual(restored.data.vias, []);
    assert.equal(restored.savedAt, at);
  });

  it('conserva pedidos explícitos sin artículos detallados y deja los avisos en alertas', () => {
    const need = { category: 'necesidad', operational_status: 'abierta', items_or_capacity: null };
    const data = readReviewed({ items: [
      row('agua', { ...need, title: 'Se necesita agua' }),
      row('aviso', { ...need, title: 'Interrupción de agua potable' }),
    ] });
    const saved = decodeReviewedSnapshot(encodeReviewedSnapshot(data, at));
    assert.deepEqual(saved.data.necesidades.map((i) => i.title), ['Se necesita agua']);
    assert.deepEqual(data.alertas.map((i) => i.id), ['aviso']);
    assert.deepEqual(saved.data.necesidades.filter((i) => i.donatable).map((i) => i.id), ['agua']);
  });

  it('no revive campos extra y descarta filas dañadas al leer almacenamiento', () => {
    const snapshot = JSON.parse(encodeReviewedSnapshot(readReviewed({ items: [row()] }), at));
    Object.assign(snapshot.albergues[0], { point: { lat: -100, lng: -80 }, gives: 'salud', source: 'javascript:alert(1)', action: { href: '/equipo' }, text: 'Privado' });
    snapshot.albergues.push(null, { id: 'roto' }, { ...snapshot.albergues[0], freshHours: -1 });
    const restored = decodeReviewedSnapshot(JSON.stringify(snapshot));
    assert.equal(restored.data.albergues.length, 1);
    assert.equal(restored.data.albergues[0].point, null);
    assert.equal(restored.data.albergues[0].action, undefined);
    assert.equal(restored.data.albergues[0].text, undefined);
    assert.equal(restored.data.albergues[0].gives, undefined);
    for (const raw of ['{', 'null', '{}', JSON.stringify({ ...snapshot, version: 2 }), JSON.stringify({ ...snapshot, savedAt: 'no es fecha' })]) {
      assert.throws(() => decodeReviewedSnapshot(raw));
    }
  });

  it('usa la confirmación y el plazo propio de necesidades y albergues', () => {
    const data = readReviewed({ items: [row(), row('agua', { category: 'necesidad', operational_status: 'abierta', items_or_capacity: 'Agua' }), row('plazo', { ttl_hours: 3 })] });
    assert.equal(data.albergues[0].at, at);
    assert.equal(data.albergues[0].freshHours, 48);
    assert.equal(data.necesidades[0].freshHours, 12);
    assert.equal(data.albergues[1].freshHours, 3);
    assert.equal(isOld({ ...data.necesidades[0], at: new Date(Date.now() - 13 * 3_600_000).toISOString() }), true);
    assert.equal(isOld({ ...data.albergues[0], at: new Date(Date.now() - 13 * 3_600_000).toISOString() }), false);
  });

  it('rechaza copias caducadas o futuras y permite un pequeño desfase del reloj', () => {
    const data = readReviewed({ items: [row()] });
    for (const savedAt of [
      new Date(Date.now() - REVIEWED_CACHE_MAX_AGE_MS).toISOString(),
      new Date(Date.now() - REVIEWED_CACHE_MAX_AGE_MS - 1).toISOString(),
      new Date(Date.now() + 60_001).toISOString(),
    ]) {
      const raw = encodeReviewedSnapshot(data, savedAt);
      assert.throws(() => decodeReviewedSnapshot(raw));
      assert.equal(setup(raw, false).source.getSnapshot().data, null);
    }
    for (const savedAt of [
      new Date(Date.now() - REVIEWED_CACHE_MAX_AGE_MS + 1).toISOString(),
      new Date(Date.now() + 60_000).toISOString(),
    ]) {
      assert.equal(decodeReviewedSnapshot(encodeReviewedSnapshot(data, savedAt)).savedAt, savedAt);
    }
  });

  it('retira la copia a las 72 horas sin cerrar la página y avisa a sus lectores', (t) => {
    const savedAt = new Date(Date.now() - REVIEWED_CACHE_MAX_AGE_MS + 1_000).toISOString();
    const test = setup(encodeReviewedSnapshot(readReviewed({ items: [row()] }), savedAt), false);
    let observed = test.source.getSnapshot();
    const stop = test.source.subscribe(() => { observed = test.source.getSnapshot(); });
    try {
      t.mock.timers.tick(999);
      assert.equal(observed.data?.albergues[0].id, 'refugio');
      t.mock.timers.tick(1);
      assert.equal(observed.data, null);
      assert.equal(observed.savedAt, null);
      assert.equal(observed.fromCache, false);
      assert.equal(observed.failed, true);
    } finally { stop(); }
  });

  it('retira también la copia en memoria sin suscriptores y permite cargar datos nuevos', async (t) => {
    const test = setup(encodeReviewedSnapshot(readReviewed({ items: [row()] }), at), false);
    assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'refugio');
    t.mock.timers.tick(REVIEWED_CACHE_MAX_AGE_MS);
    assert.equal(test.source.getSnapshot().data, null);
    test.connection(true);
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      const generatedAt = new Date().toISOString();
      test.requests[0].resolve(response([row('nuevo')], generatedAt));
      await settle();
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'nuevo');
      assert.equal(test.source.getSnapshot().fromCache, false);
      assert.equal(test.source.getSnapshot().savedAt, generatedAt);
    } finally { stop(); }
  });

  it('la caducidad no cancela una descarga nueva en curso', async (t) => {
    const savedAt = new Date(Date.now() - REVIEWED_CACHE_MAX_AGE_MS + 1_000).toISOString();
    const test = setup(encodeReviewedSnapshot(readReviewed({ items: [row()] }), savedAt));
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      t.mock.timers.tick(1_000);
      assert.equal(test.source.getSnapshot().data, null);
      assert.equal(test.requests[0].options?.signal?.aborted, false);
      test.requests[0].resolve(response([row('nuevo')], new Date().toISOString()));
      await settle();
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'nuevo');
      assert.equal(test.source.getSnapshot().failed, false);
    } finally { stop(); }
  });

  it('muestra descargas correctas aunque el reloj del dispositivo difiera del servidor', async () => {
    for (const generatedAt of [
      new Date(Date.now() + 2 * 3_600_000).toISOString(),
      new Date(Date.now() - REVIEWED_CACHE_MAX_AGE_MS).toISOString(),
    ]) {
      const test = setup();
      const stop = test.source.subscribe(() => {});
      try {
        await settle();
        test.requests[0].resolve(response([row('nuevo')], generatedAt));
        await settle();
        assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'nuevo');
        assert.equal(test.source.getSnapshot().savedAt, new Date().toISOString());
        assert.equal(test.source.getSnapshot().fromCache, false);
        assert.equal(decodeReviewedSnapshot(test.stored()!).data.albergues[0].id, 'nuevo');
      } finally { stop(); }
    }
  });

  it('conserva las filas válidas de una respuesta mixta y rechaza una lista enteramente dañada', () => {
    const malformed = [null, [], { id: 'roto' }, row('fecha', { last_confirmed_at: 'fecha inválida' })];
    const data = readReviewed({ items: [...malformed, row(), row('borrador', { curation_state: 'borrador' })] });
    assert.deepEqual(data.albergues.map((item) => item.id), ['refugio']);
    assert.throws(() => readReviewed({ items: malformed }));
    assert.deepEqual(readReviewed({ items: [row('retirado', { operational_status: 'cerrado' })] }).albergues, []);
    assert.deepEqual(readReviewed({ items: [row('borrador', { curation_state: 'borrador' })] }).albergues, []);
  });

  it('actualiza la copia con las filas válidas de una descarga mixta', async () => {
    const test = setup(encodeReviewedSnapshot(readReviewed({ items: [row('retirado')] }), at));
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      test.requests[0].resolve(response([null, row('roto', { last_confirmed_at: 'inválida' }), row('nuevo')]));
      await settle();
      assert.deepEqual(test.source.getSnapshot().data?.albergues.map((item) => item.id), ['nuevo']);
      assert.deepEqual(decodeReviewedSnapshot(test.stored()!).data.albergues.map((item) => item.id), ['nuevo']);
      assert.equal(test.source.getSnapshot().fromCache, false);
    } finally { stop(); }
  });

  it('muestra inmediatamente la copia sin conexión y refresca al reconectar', async () => {
    const saved = encodeReviewedSnapshot(readReviewed({ items: [row()] }), at);
    const test = setup(saved, false);
    assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'refugio');
    assert.equal(test.source.getSnapshot().fromCache, true);
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      assert.equal(test.requests.length, 0);
      test.connection(true);
      await settle();
      assert.equal(test.requests[0].url, '/api/public/reviewed');
      assert.equal(test.requests[0].options?.credentials, 'omit');
      assert.equal(test.requests[0].options?.cache, 'no-store');
      test.requests[0].resolve(response([row('nuevo')]));
      await settle();
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'nuevo');
      assert.equal(test.source.getSnapshot().fromCache, false);
      assert.equal(test.source.getSnapshot().savedAt, at);
    } finally { stop(); }
  });

  it('comparte la carga, conserva la última copia ante errores y acepta una lista vacía nueva', async () => {
    const test = setup();
    const stopA = test.source.subscribe(() => {});
    const stopB = test.source.subscribe(() => {});
    try {
      await settle();
      assert.equal(test.requests.length, 1);
      test.requests[0].resolve(response([row()]));
      await settle();
      const original = test.stored();
      test.connection(false);
      assert.equal(test.source.getSnapshot().fromCache, true);
      test.connection(true);
      await settle();
      test.requests[1].resolve(new Response('{', { headers: { 'Content-Type': 'application/json' } }));
      await settle();
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'refugio');
      assert.equal(test.source.getSnapshot().fromCache, true);
      assert.equal(test.stored(), original);
      test.source.retry();
      await settle();
      test.requests[2].resolve(response([null]));
      await settle();
      assert.equal(test.stored(), original);
      test.source.retry();
      await settle();
      test.requests[3].resolve(response([]));
      await settle();
      assert.deepEqual(test.source.getSnapshot().data?.albergues, []);
      assert.equal(test.source.getSnapshot().fromCache, false);
      assert.deepEqual(decodeReviewedSnapshot(test.stored()!).data.necesidades, []);
      assert.deepEqual(decodeReviewedSnapshot(test.stored()!).data.albergues, []);
    } finally { stopA(); stopB(); }
  });

  it('libera la copia obsoleta y reintenta una sola vez la misma copia pública cuando falta espacio', async () => {
    const previous = encodeReviewedSnapshot(readReviewed({ items: [row('retirado')] }), at);
    const test = setup(previous, true, 1);
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      test.requests[0].resolve(response([row('nuevo')], '2026-12-23T10:01:00Z'));
      await settle();
      assert.equal(test.writes.length, 2);
      assert.equal(test.writes[0], test.writes[1]);
      assert.deepEqual(test.removals, [REVIEWED_CACHE_KEY]);
      assert.equal(test.source.getSnapshot().storageFailed, false);
      const reopened = setup(test.stored(), false).source.getSnapshot();
      assert.deepEqual(reopened.data?.albergues.map(item => item.id), ['nuevo']);
      assert.equal(reopened.fromCache, true);
    } finally { stop(); }
  });

  it('no recupera albergues retirados al reabrir si ambos intentos se quedan sin espacio', async () => {
    const previous = encodeReviewedSnapshot(readReviewed({ items: [row('retirado')] }), at);
    const test = setup(previous, true, Infinity);
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      test.requests[0].resolve(response([row('nuevo')]));
      await settle();
      assert.equal(test.writes.length, 2);
      assert.equal(test.writes[0], test.writes[1]);
      assert.deepEqual(test.removals, [REVIEWED_CACHE_KEY]);
      assert.equal(test.stored(), null);
      assert.equal(test.source.getSnapshot().storageFailed, true);
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'nuevo');
      assert.equal(test.source.getSnapshot().failed, false);
      assert.equal(setup(test.stored(), false).source.getSnapshot().data, null);
    } finally { stop(); }
  });

  it('no reintenta errores de almacenamiento ajenos a la cuota', async () => {
    const previous = encodeReviewedSnapshot(readReviewed({ items: [row('retirado')] }), at);
    const test = setup(previous, true, 1, new DOMException('Almacenamiento bloqueado', 'SecurityError'));
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      test.requests[0].resolve(response([row('nuevo')]));
      await settle();
      assert.equal(test.writes.length, 1);
      assert.deepEqual(test.removals, [REVIEWED_CACHE_KEY]);
      assert.equal(test.stored(), null);
      assert.equal(test.source.getSnapshot().storageFailed, true);
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'nuevo');
      assert.equal(test.source.getSnapshot().failed, false);
    } finally { stop(); }
  });

  it('una respuesta más antigua no sustituye la copia reciente en memoria cuando falla la cuota', async () => {
    const test = setup(encodeReviewedSnapshot(readReviewed({ items: [row('retirado')] }), at), true, Infinity);
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      test.requests[0].resolve(response([], '2026-12-23T10:01:00Z'));
      await settle();
      test.source.retry();
      await settle();
      test.requests[1].resolve(response([
        row('retirado'),
        row('centro', { category: 'acopio', province: 'Provincia de prueba', city: 'Ciudad de prueba', address_or_ref: 'Parque único' }),
        row('via', { category: 'via', operational_status: 'cerrada_total' }),
        row('aviso', { category: 'necesidad', operational_status: 'abierta', title: 'Viviendas inundadas' }),
      ]));
      await settle();
      const state = test.source.getSnapshot();
      assert.deepEqual(state.data?.albergues, []);
      assert.deepEqual(state.data?.centros.map((item) => item.id), ['centro']);
      assert.deepEqual(state.data?.vias.map((item) => item.id), ['via']);
      assert.deepEqual(state.data?.alertas.map((item) => item.id), ['aviso']);
      assert.equal(state.savedAt, '2026-12-23T10:01:00Z');
      assert.equal(state.storageFailed, true);
      assert.equal(state.refreshing, false);
      assert.equal(test.stored(), null);
      assert.equal(test.writes.length, 2);
      assert.deepEqual(test.removals, [REVIEWED_CACHE_KEY]);
    } finally { stop(); }
  });

  it('no intenta escribir ni eliminar una copia más nueva guardada por otra pestaña', async () => {
    const test = setup(encodeReviewedSnapshot(readReviewed({ items: [row('retirado')] }), at), true, 1);
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      const newer = encodeReviewedSnapshot(readReviewed({ items: [] }), '2026-12-23T10:01:00Z');
      test.externalChange(newer);
      test.requests[0].resolve(response([row('retirado')]));
      await settle();
      assert.equal(test.writes.length, 0);
      assert.deepEqual(test.removals, []);
      assert.equal(test.stored(), newer);
      assert.deepEqual(test.source.getSnapshot().data?.albergues, []);
      assert.equal(test.source.getSnapshot().storageFailed, false);
    } finally { stop(); }
  });

  it('al volver a la vista respeta que otra pestaña haya eliminado la copia', () => {
    const test = setup(encodeReviewedSnapshot(readReviewed({ items: [row('retirado')] }), at), false);
    const leave = test.source.subscribe(() => {});
    assert.equal(test.source.getSnapshot().data?.albergues.length, 1);
    leave();
    test.externalChange(null);
    const stop = test.source.subscribe(() => {});
    try {
      assert.equal(test.source.getSnapshot().data, null);
      assert.equal(test.source.getSnapshot().failed, true);
    } finally { stop(); }
  });

  it('sin señal y sin una copia previa, espera a recuperar la conexión', async () => {
    const test = setup(null, false);
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      assert.equal(test.source.getSnapshot().data, null);
      assert.equal(test.source.getSnapshot().failed, true);
      test.connection(true);
      await settle();
      test.requests[0].resolve(response([]));
      await settle();
      assert.deepEqual(test.source.getSnapshot().data?.albergues, []);
      assert.equal(test.source.getSnapshot().failed, false);
    } finally { stop(); }
  });

  it('una respuesta atrasada de otra pestaña no vuelve a publicar un albergue retirado con el reloj desfasado', async (t) => {
    let stored: string | null = null;
    const env = {
      storage: () => ({
        getItem: () => stored,
        setItem: (_key: string, value: string) => { stored = value; },
        removeItem: () => { stored = null; },
      }),
      online: () => true, events: new EventTarget(),
    };
    let finish: (r: Response) => void;
    const delayed = createReviewedSource(readReviewed, {
      ...env, fetch: () => new Promise<Response>((resolve) => { finish = resolve; }),
    });
    const current = createReviewedSource(readReviewed, {
      ...env, fetch: async () => response([], '2026-12-23T10:04:01Z'),
    });
    const stopA = delayed.subscribe(() => {});
    const stopB = current.subscribe(() => {});
    try {
      await settle();
      t.mock.timers.tick(10);
      finish!(response([row('retirado')], '2026-12-23T10:04:00Z'));
      await settle();
      assert.deepEqual(decodeReviewedSnapshot(stored!).data.albergues, []);
      assert.deepEqual(delayed.getSnapshot().data?.albergues, []);
    } finally { stopA(); stopB(); }
  });

  it('incorpora y descarta la copia de otra pestaña aunque falle la consulta propia', async () => {
    const test = setup();
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      test.externalChange(encodeReviewedSnapshot(readReviewed({ items: [row()] }), at));
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'refugio');
      test.requests[0].reject(new Error('Sin señal'));
      await settle();
      assert.equal(test.source.getSnapshot().failed, false);
      assert.equal(test.source.getSnapshot().fromCache, true);
      test.externalChange(null);
      assert.equal(test.source.getSnapshot().data, null);
      assert.equal(test.source.getSnapshot().failed, true);
    } finally { stop(); }
  });

  it('ignora copias dañadas, caducadas y futuras de otra pestaña sin bloquear la red', async () => {
    const data = readReviewed({ items: [row('retirado')] });
    const test = setup(encodeReviewedSnapshot(data, at));
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      for (const raw of [
        '{',
        encodeReviewedSnapshot(data, new Date(Date.now() - REVIEWED_CACHE_MAX_AGE_MS).toISOString()),
        encodeReviewedSnapshot(data, new Date(Date.now() + 2 * 3_600_000).toISOString()),
      ]) {
        test.externalChange(raw);
        assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'retirado');
        assert.equal(test.source.getSnapshot().savedAt, at);
      }
      test.requests[0].resolve(response([], new Date().toISOString()));
      await settle();
      assert.deepEqual(test.source.getSnapshot().data?.albergues, []);
      assert.equal(test.source.getSnapshot().fromCache, false);
      assert.deepEqual(decodeReviewedSnapshot(test.stored()!).data.albergues, []);
    } finally { stop(); }
  });

  it('no presenta un dato del mismo día de otro año como hoy', () => {
    const old = new Date();
    old.setUTCFullYear(old.getUTCFullYear() - 4);
    assert.doesNotMatch(formatWhen(old.toISOString()), /hoy/i);
  });

  it('un reintento nuevo gana aunque una solicitud anterior termine después', async () => {
    const test = setup();
    const stop = test.source.subscribe(() => {});
    try {
      await settle();
      test.source.retry();
      await settle();
      assert.equal(test.requests[0].options?.signal?.aborted, true);
      test.requests[1].resolve(response([row('nuevo')]));
      await settle();
      test.requests[0].resolve(response([row('viejo')]));
      await settle();
      assert.equal(test.source.getSnapshot().data?.albergues[0].id, 'nuevo');
      assert.equal(decodeReviewedSnapshot(test.stored()!).data.albergues[0].id, 'nuevo');
    } finally { stop(); }
  });

  it('tolera almacenamiento bloqueado y conserva respaldo en memoria después de fallar la red', async () => {
    const events = new EventTarget();
    let fail = false;
    const source = createReviewedSource(readReviewed, {
      storage: () => { throw new Error('Bloqueado'); }, online: () => true, events,
      fetch: async () => { if (fail) throw new Error('Sin red'); return response([row()]); },
    });
    assert.equal(source.getSnapshot().storageFailed, true);
    const stop = source.subscribe(() => {});
    try {
      await settle();
      assert.equal(source.getSnapshot().data?.albergues[0].id, 'refugio');
      assert.equal(source.getSnapshot().storageFailed, true);
      fail = true;
      events.dispatchEvent(new Event('online'));
      await settle();
      assert.equal(source.getSnapshot().fromCache, true);
      assert.equal(source.getSnapshot().failed, false);
      assert.equal(source.getSnapshot().data?.albergues[0].id, 'refugio');
    } finally { stop(); }
    const damaged = setup('{');
    assert.equal(damaged.source.getSnapshot().data, null);
    assert.equal(damaged.source.getSnapshot().storageFailed, true);
  });
});
