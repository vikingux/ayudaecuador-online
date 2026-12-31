import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import {
  clearTracking, createTracking, formatTrackingKey, hasSavedTracking, lookupTracking,
  normalizeTrackingKey, replyToDelivery, saveTracking, type TrackingState,
} from '../src/public/tracking.ts';

const ID = 'AY-1234ABCD';
const KEY = '0123456789abcdef0123456789abcdef';
const OTHER_KEY = 'fedcba9876543210fedcba9876543210';
const NOW = Date.parse('2026-12-23T12:00:00Z');
const state = (checkedAt = NOW): TrackingState => ({ status: 'en_atencion', updated_at: '2026-12-23T11:00:00.000Z', checkedAt });

function setup(t: TestContext) {
  let now = NOW;
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  };
  for (const [name, value] of [['localStorage', storage], ['crypto', webcrypto]] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  clearTracking();
  t.mock.method(Date, 'now', () => now);
  const respond = (fn: typeof fetch) => t.mock.method(globalThis, 'fetch', fn);
  const request = respond(async () => { throw new TypeError('Sin conexión'); });
  return { entries, storage, request, respond, time: (value: number) => { now = value; } };
}

test('para responder exige una confirmación del servidor y nunca usa ni guarda una respuesta en la copia local', async t => {
  const env = setup(t);
  const resolved = { ...state(), status: 'resuelto' as const };
  const reply = { updated_at: resolved.updated_at, answer: 'recibio_parte' as const, missing: ['agua' as const] };
  assert.ok(await saveTracking(ID, KEY, resolved));
  assert.equal((await replyToDelivery(ID, KEY, reply)).kind, 'unavailable');
  assert.equal((await lookupTracking(ID, KEY)).kind, 'saved');
  env.respond(async () => Response.json(resolved));
  assert.equal((await replyToDelivery(ID, KEY, reply)).kind, 'unavailable');
  const confirmed = { status: 'resuelto', updated_at: '2026-12-23T11:05:00.000Z', receipt: 'por_revisar' };
  env.respond(async (url, options) => {
    assert.equal(url, '/api/v1/quick-reports/status/receipt');
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.cache, 'no-store');
    assert.equal(options?.redirect, 'manual');
    assert.equal(options?.method, 'POST');
    assert.deepEqual(JSON.parse(String(options?.body)), { id: ID, tracking_key: KEY, ...reply });
    return Response.json(confirmed);
  });
  const result = await replyToDelivery(ID, KEY, reply);
  assert.equal(result.kind, 'live');
  if (result.kind !== 'live') return;
  assert.equal(result.state.receipt, 'por_revisar');
  assert.equal(hasSavedTracking(), false);
  assert.ok(await saveTracking(ID, KEY, result.state));
  env.respond(async () => { throw new TypeError('Sin señal'); });
  assert.deepEqual(await lookupTracking(ID, KEY), {
    kind: 'saved', state: { status: 'resuelto', updated_at: confirmed.updated_at, checkedAt: NOW },
  });
  env.respond(async () => new Response(null, { status: 409 }));
  assert.equal((await replyToDelivery(ID, KEY, reply)).kind, 'changed');
  assert.equal(hasSavedTracking(), false);
});

test('crea un secreto aleatorio de 16 bytes y el hash de sus caracteres canónicos', async t => {
  setup(t);
  const first = await createTracking();
  const second = await createTracking();
  assert.ok(first && second);
  assert.match(first.key, /^[a-f0-9]{32}$/);
  assert.match(first.hash, /^[a-f0-9]{64}$/);
  assert.equal(first.hash, createHash('sha256').update(first.key, 'utf8').digest('hex'));
  assert.notEqual(first.key, second.key);
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
  assert.equal(await createTracking(), null);
});

test('normaliza espacios, guiones y mayúsculas sin aceptar caracteres ajenos', () => {
  assert.equal(normalizeTrackingKey(' 0123-4567 89AB-CDEF\n0123-4567-89AB-CDEF '), KEY);
  assert.equal(formatTrackingKey(KEY), '0123-4567-89ab-cdef-0123-4567-89ab-cdef');
  assert.equal(formatTrackingKey(''), '');
  assert.equal(normalizeTrackingKey('a_z'), 'a_z');
});

test('rechaza campos malformados antes de enviar o intentar abrir la copia', async t => {
  const env = setup(t);
  for (const [id, key] of [[ID, ''], [ID, KEY + '0'], ['DON-1234ABCD', KEY], ['AY-1234567G', KEY], [ID, KEY.replace('0', '_')]]) {
    assert.deepEqual(await lookupTracking(id, key), { kind: 'invalid' });
    assert.equal(await saveTracking(id, key, state()), false);
  }
  assert.equal(env.request.mock.callCount(), 0);
  assert.equal(env.entries.size, 0);
});

test('consulta por POST sin cookies, caché, redirecciones ni secretos en URL y no guarda por defecto', async t => {
  const env = setup(t);
  env.respond(async (url, options) => {
    assert.equal(url, '/api/v1/quick-reports/status');
    assert.equal(options?.method, 'POST');
    assert.equal(options?.mode, 'same-origin');
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.cache, 'no-store');
    assert.equal(options?.redirect, 'manual');
    assert.equal(new Headers(options?.headers).get('Content-Type'), 'application/json');
    assert.deepEqual(JSON.parse(String(options?.body)), { id: ID, tracking_key: KEY });
    assert.ok(options?.signal);
    return Response.json({ ...state(), private_field: 'no exponer', checkedAt: -1 });
  });
  assert.deepEqual(await lookupTracking(' ay-1234abcd ', formatTrackingKey(KEY).toUpperCase()), { kind: 'live', state: state() });
  assert.equal(env.entries.size, 0);
});

test('la acción de guardar cifra una única copia sin código, secreto ni estado en claro', async t => {
  const env = setup(t);
  assert.equal(await saveTracking(ID.toLowerCase(), formatTrackingKey(KEY), state()), true);
  assert.equal(env.entries.size, 1);
  assert.equal(hasSavedTracking(), true);
  const raw = [...env.entries.values()][0];
  for (const text of [ID, KEY, 'en_atencion', state().updated_at]) assert.equal(raw.includes(text), false);
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'saved', state: state() });
  assert.deepEqual(await lookupTracking(ID, OTHER_KEY), { kind: 'unavailable' });
  assert.deepEqual(await lookupTracking('AY-ABCDEF12', KEY), { kind: 'unavailable' });
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'saved', state: state() });
});

test('volver a guardar reemplaza la única copia y usa un IV nuevo', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  const before = [...env.entries.values()][0];
  await saveTracking(ID, KEY, state());
  assert.notEqual([...env.entries.values()][0], before);
  await saveTracking('AY-ABCDEF12', OTHER_KEY, state());
  assert.equal(env.entries.size, 1);
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
  assert.deepEqual(await lookupTracking('AY-ABCDEF12', OTHER_KEY), { kind: 'saved', state: state() });
  clearTracking();
  assert.equal(hasSavedTracking(), false);
  assert.deepEqual(await lookupTracking('AY-ABCDEF12', OTHER_KEY), { kind: 'unavailable' });
});

test('solo un fallo de red permite mostrar la copia y un rechazo definitivo la elimina', async t => {
  const env = setup(t);
  for (const code of [400, 401, 403, 404, 422]) {
    assert.equal(await saveTracking(ID, KEY, state()), true);
    env.respond(async () => new Response(null, { status: code }));
    assert.deepEqual(await lookupTracking(ID, KEY), { kind: code === 404 ? 'missing' : 'unavailable' });
    assert.equal(hasSavedTracking(), false);
    env.respond(async () => { throw new TypeError('Sin señal'); });
    assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
  }
});

test('el rechazo de otro par no elimina la copia correcta', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  env.respond(async () => new Response(null, { status: 404 }));
  assert.deepEqual(await lookupTracking(ID, OTHER_KEY), { kind: 'missing' });
  assert.equal(hasSavedTracking(), true);
  env.respond(async () => { throw new TypeError('Sin señal'); });
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'saved', state: state() });
});

test('un rechazo impide reutilizar la copia aunque el navegador falle al borrarla', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  t.mock.method(env.storage, 'removeItem', () => { throw new Error('Bloqueado'); });
  env.respond(async () => new Response(null, { status: 404 }));
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'missing' });
  assert.equal(hasSavedTracking(), false);
  env.respond(async () => { throw new TypeError('Sin señal'); });
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
  assert.equal(await saveTracking(ID, KEY, state()), true);
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'saved', state: state() });
});

test('el límite, los errores del servidor y respuestas inválidas no se disfrazan de copia sin conexión', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  const cases: Array<[() => Response, string]> = [
    [() => Response.redirect('https://example.invalid/login', 302), 'unavailable'],
    [() => Response.redirect('https://example.invalid/login', 307), 'unavailable'],
    [() => new Response(null, { status: 408 }), 'unavailable'],
    [() => new Response(null, { status: 429 }), 'limited'],
    [() => new Response(null, { status: 503 }), 'unavailable'],
    [() => new Response('<html>'), 'unavailable'],
    [() => Response.json(null), 'unavailable'],
    [() => Response.json({ status: 'oculto', updated_at: state().updated_at }), 'unavailable'],
    [() => Response.json({ status: 'nuevo', updated_at: '2026-02-30T11:00:00Z' }), 'unavailable'],
    [() => Response.json({ status: 'nuevo', updated_at: '2026-12-23' }), 'unavailable'],
    [() => Response.json({ status: 'nuevo', updated_at: 123 }), 'unavailable'],
  ];
  for (const [respond, kind] of cases) {
    env.respond(async () => respond());
    assert.deepEqual(await lookupTracking(ID, KEY), { kind });
    assert.equal(hasSavedTracking(), true);
  }
});

test('un estado confirmado más nuevo descarta la copia anterior y requiere guardar de nuevo', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state(NOW - 1000));
  env.respond(async () => Response.json({ status: 'resuelto', updated_at: '2026-12-23T12:00:00Z' }));
  const result = await lookupTracking(ID, KEY);
  assert.deepEqual(result, { kind: 'live', state: { status: 'resuelto', updated_at: '2026-12-23T12:00:00Z', checkedAt: NOW } });
  assert.equal(hasSavedTracking(), false);
  env.respond(async () => { throw new TypeError('Sin señal'); });
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
});

test('la copia conserva la fecha original aunque una consulta confirme el mismo estado', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state(NOW - 1000));
  env.respond(async () => Response.json(state()));
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'live', state: state() });
  env.respond(async () => { throw new TypeError('Sin señal'); });
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'saved', state: state(NOW - 1000) });
});

test('no guarda fechas futuras, vencidas ni estados incompletos y caduca exactamente a las 24 horas', async t => {
  const env = setup(t);
  for (const value of [state(NOW + 1), state(NOW - 86_400_000), state(NaN), { ...state(), updated_at: 'ayer' }, { ...state(), status: 'rechazado' }]) {
    assert.equal(await saveTracking(ID, KEY, value as TrackingState), false);
  }
  await saveTracking(ID, KEY, state());
  env.time(NOW + 86_399_999);
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'saved', state: state() });
  env.time(NOW + 86_400_000);
  assert.equal(hasSavedTracking(), false);
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
  env.time(NOW);
  await saveTracking(ID, KEY, state());
  env.time(NOW - 1);
  assert.equal(hasSavedTracking(), false);
});

test('autentica fecha, IV y contenido cifrado antes de mostrar la copia', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  const [storageKey, raw] = [...env.entries][0];
  for (const field of ['at', 'iv', 'encrypted']) {
    const copy = JSON.parse(raw);
    copy[field] = field === 'at' ? copy.at - 1 : (copy[field][0] === '0' ? '1' : '0') + copy[field].slice(1);
    env.entries.set(storageKey, JSON.stringify(copy));
    assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
  }
  for (const value of ['{', 'null', '{}', JSON.stringify({ version: 1, at: NOW, iv: [], encrypted: '00' })]) {
    env.entries.set(storageKey, value);
    assert.equal(hasSavedTracking(), false);
  }
});

test('informa fallos de acceso, cuota o WebCrypto sin impedir consultas en línea', async t => {
  const env = setup(t);
  t.mock.method(env.storage, 'setItem', () => { throw new Error('Sin espacio'); });
  assert.equal(await saveTracking(ID, KEY, state()), false);
  t.mock.method(env.storage, 'getItem', () => { throw new Error('Bloqueado'); });
  t.mock.method(env.storage, 'removeItem', () => { throw new Error('Bloqueado'); });
  assert.equal(hasSavedTracking(), false);
  assert.equal(clearTracking(), false);
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
  assert.equal(await saveTracking(ID, KEY, state()), false);
  env.respond(async () => Response.json(state()));
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'live', state: state() });
});

test('cancelar no muestra la copia y una consulta atascada vence sin perderla', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  const cancelled = new AbortController();
  cancelled.abort();
  assert.deepEqual(await lookupTracking(ID, KEY, cancelled.signal), { kind: 'unavailable' });
  assert.equal(env.request.mock.callCount(), 0);
  env.respond(async (_url, options) => new Promise<Response>((_resolve, reject) => {
    options?.signal?.addEventListener('abort', () => reject(new DOMException('Cancelado', 'AbortError')), { once: true });
  }));
  const controller = new AbortController();
  const pending = lookupTracking(ID, KEY, controller.signal);
  controller.abort();
  assert.deepEqual(await pending, { kind: 'unavailable' });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const timedOut = lookupTracking(ID, KEY);
  t.mock.timers.tick(15_000);
  assert.deepEqual(await timedOut, { kind: 'saved', state: state() });
  assert.equal(hasSavedTracking(), true);
});

test('olvidar durante una escritura impide que reaparezca la copia al terminar el cifrado', async t => {
  const env = setup(t);
  const pending = saveTracking(ID, KEY, state());
  clearTracking();
  assert.equal(await pending, false);
  assert.equal(env.entries.size, 0);
});

test('avisa si no pudo borrar y permite reintentar el borrado', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  const blocked = t.mock.method(env.storage, 'removeItem', () => { throw new Error('Bloqueado'); });
  assert.equal(clearTracking(), false);
  assert.equal(env.entries.size, 1);
  blocked.mock.restore();
  assert.equal(clearTracking(), true);
  assert.equal(env.entries.size, 0);
});

test('no envía la clave desde una página sin conexión segura', async t => {
  const env = setup(t);
  Object.defineProperty(globalThis, 'isSecureContext', { configurable: true, value: false });
  t.after(() => { Reflect.deleteProperty(globalThis, 'isSecureContext'); });
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'unavailable' });
  assert.equal(env.request.mock.callCount(), 0);
});

test('si se pierde la conexión durante la descarga, la copia sigue disponible', async t => {
  const env = setup(t);
  await saveTracking(ID, KEY, state());
  env.respond(async () => new Response(new ReadableStream({
    start(controller) { controller.error(new TypeError('Descarga interrumpida')); },
  })));
  assert.deepEqual(await lookupTracking(ID, KEY), { kind: 'saved', state: state() });
});
