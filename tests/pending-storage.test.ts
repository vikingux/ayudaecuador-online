import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { removePending, savePending, sendPending } from '../src/public/pending';
import {
  changePending, deletePending, insertPending, openPending,
  pendingSnapshot, readPendingRecord, sealPending, type StoredPending,
} from '../src/public/pendingStorage';
import { memoryDatabase } from './memory-database';

const idb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
const xhrDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest');
const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const fixed = Date.parse('2026-12-23T12:00:00Z');
const saved_at = new Date(fixed).toISOString();
const payload = (key: string) => ({
  kind: 'ayuda', idempotency_key: key, written_at: saved_at,
  phone: '0991234567', details: 'Necesito medicina', photos: ['data:image/jpeg;base64,privada'],
});
const DAY = 86_400_000;
const after = (ms: number) => mock.timers.setTime(fixed + ms);
const legacy = (key: string): StoredPending => ({ key, kind: 'ayuda', saved_at, payload: payload(key) });

beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: fixed });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
});
afterEach(() => {
  mock.timers.reset();
  if (idb) Object.defineProperty(globalThis, 'indexedDB', idb);
  else Reflect.deleteProperty(globalThis, 'indexedDB');
  if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor);
  else Reflect.deleteProperty(globalThis, 'window');
  if (xhrDescriptor) Object.defineProperty(globalThis, 'XMLHttpRequest', xhrDescriptor);
  else Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
  if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  if (cryptoDescriptor) Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
  else Reflect.deleteProperty(globalThis, 'crypto');
});

function network(reply: (xhr: any) => void = (xhr) => xhr.respond(200, { id: 'AE-123', photos_saved: 1 })) {
  const requests: Record<string, unknown>[] = [];
  Object.defineProperty(globalThis, 'XMLHttpRequest', {
    configurable: true,
    value: class {
      upload = {};
      onload?: () => void;
      status = 0;
      responseText = '';
      open() {}
      setRequestHeader() {}
      send(body: string) { requests.push(JSON.parse(body)); queueMicrotask(() => reply(this)); }
      respond(status: number, body: unknown) { this.status = status; this.responseText = JSON.stringify(body); this.onload?.(); }
    },
  });
  return requests;
}

test('cifra todo el contenido con una clave no exportable por registro y valida su identidad', async () => {
  const item = legacy('privado');
  const first = await sealPending(payload(item.key), item);
  const second = await sealPending(payload(item.key), item);
  assert.equal(first.secretKey.extractable, false);
  assert.notDeepEqual(first.iv, second.iv);
  assert.notDeepEqual(first.ciphertext, second.ciphertext);
  assert.deepEqual(await openPending(structuredClone(first), item), payload(item.key));
  assert.equal(new TextDecoder().decode(first.ciphertext).includes('0991234567'), false);
  await assert.rejects(crypto.subtle.exportKey('raw', first.secretKey), { name: 'InvalidAccessException' });
  await assert.rejects(openPending(first, { ...item, key: 'otro' }), { name: 'DataError' });
  await assert.rejects(openPending(first, { ...item, kind: 'reporte' }), { name: 'DataError' });
  await assert.rejects(openPending(first, { ...item, saved_at: '2026-12-22T12:00:00Z' }), { name: 'DataError' });
});

test('guardar cifra sin pedir otro permiso y nunca sobrescribe una clave existente', async () => {
  const db = memoryDatabase();
  await insertPending('ayuda', 'nuevo', payload('nuevo'));
  const stored = db.rows()[0];
  assert.equal(stored.payload, undefined);
  assert.ok(stored.sealed);
  await assert.rejects(insertPending('ayuda', 'nuevo', { ...payload('nuevo'), details: 'cambio' }), { name: 'ConstraintError' });
  assert.equal((await readPendingRecord('nuevo')).payload.details, 'Necesito medicina');
});

test('guardar pide al navegador conservar la copia, y sin espacio avisa a quien llama', async () => {
  const db = memoryDatabase();
  let asked = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { persist: async () => { asked++; throw new Error('no se puede'); } } } });
  await savePending('ayuda', 'uno', payload('uno'));
  assert.equal(asked, 1);
  db.faults.full = true;
  await assert.rejects(savePending('ayuda', 'dos', payload('dos')), { name: 'QuotaExceededError' });
  assert.deepEqual(db.rows().map((item) => item.key), ['uno']);
});

test('lo pendiente de la versión anterior se cifra y se envía solo, con su clave y su hora originales', async () => {
  const receipt: StoredPending = { key: 'recibo', kind: 'ayuda', saved_at, payload: null, sent: { id: 'AE-1', no_photos: true } };
  const db = memoryDatabase([legacy('uno'), legacy('dos'), receipt]);
  after(3 * DAY);
  const snapshot = await pendingSnapshot();
  assert.equal(snapshot.storageError, false);
  assert.deepEqual(snapshot.items.map(({ key, saved_at: at, sent }) => ({ key, at, sent })), [
    { key: 'uno', at: saved_at, sent: undefined }, { key: 'dos', at: saved_at, sent: undefined }, { key: 'recibo', at: saved_at, sent: receipt.sent },
  ]);
  assert.equal(JSON.stringify(snapshot.items).includes('Necesito medicina'), false);
  assert.equal(JSON.stringify(db.rows()).includes('Necesito medicina'), false);
  const requests = network();
  await sendPending();
  assert.deepEqual(requests.map((body) => [body.idempotency_key, body.written_at]), [['uno', saved_at], ['dos', saved_at]]);
  for (const item of db.rows().filter(({ key }) => key !== 'recibo')) {
    assert.equal(item.sent?.id, 'AE-123');
    assert.equal(item.sealed, undefined);
    assert.equal(item.payload, undefined);
  }
});

test('lo que falta enviar no vence, y el código queda hasta que la persona lo borra', async () => {
  const db = memoryDatabase([legacy('vieja'), { key: 'recibo', kind: 'ayuda', saved_at, sent: { id: 'AE-1', no_photos: false } }]);
  await insertPending('ayuda', 'nueva', payload('nueva'));
  for (const days of [1, 2, 30, 400]) {
    after(days * DAY);
    const { items } = await pendingSnapshot();
    for (const key of ['vieja', 'nueva']) {
      assert.deepEqual(items.find((item) => item.key === key), { key, kind: 'ayuda', saved_at }, `${days} días`);
      assert.deepEqual((await readPendingRecord(key)).payload, payload(key));
    }
  }
  network();
  await sendPending();
  after(800 * DAY);
  assert.deepEqual((await pendingSnapshot()).items.map((item) => item.sent?.id).sort(), ['AE-1', 'AE-123', 'AE-123']);
  for (const key of ['vieja', 'nueva', 'recibo']) await removePending(key);
  assert.deepEqual(db.rows(), []);
});

test('un reloj cinco días atrasado que se corrige no borra el código antes de que la persona lo vea', async () => {
  const db = memoryDatabase();
  after(-5 * DAY);
  await savePending('ayuda', 'reloj', payload('reloj'));
  network();
  await sendPending();
  after(0);
  assert.equal((await pendingSnapshot()).items[0]?.sent?.id, 'AE-123');
  assert.equal(db.rows().length, 1);
});

test('de un envío que ya llegó solo queda el código', async () => {
  const sent = { id: 'AE-1', no_photos: false };
  const metadata = { kind: 'ayuda' as const, saved_at, sent };
  const db = memoryDatabase([
    { ...metadata, key: 'claro', payload: payload('claro') },
    { ...metadata, key: 'cifrado', sealed: await sealPending(payload('cifrado'), { key: 'cifrado', kind: 'ayuda', saved_at }) },
  ]);
  await pendingSnapshot();
  assert.deepEqual(db.rows().map(({ token: _token, ...row }) => row), [{ ...metadata, key: 'claro' }, { ...metadata, key: 'cifrado' }]);
});

test('si se cancela durante el cifrado no reaparece el envío', async () => {
  const db = memoryDatabase();
  const save = insertPending('ayuda', 'cifrando', payload('cifrando'));
  await deletePending('cifrando');
  await assert.rejects(save, { name: 'AbortError' });
  assert.deepEqual(db.rows(), []);
});

test('borrado concurrente impide restaurar un registro o pisar su reemplazo con un resultado antiguo', async () => {
  const db = memoryDatabase();
  await insertPending('ayuda', 'cancela', payload('cancela'));
  const { item } = await readPendingRecord('cancela');
  await deletePending('cancela');
  assert.equal(await changePending(item, { ...item, sent: { id: 'AE-123', no_photos: false } }), false);
  assert.deepEqual(db.rows(), []);
  await insertPending('ayuda', 'cancela', { ...payload('cancela'), details: 'reemplazo' });
  assert.equal(await changePending(item, { ...item, error: 'viejo' }), false);
  assert.equal((await readPendingRecord('cancela')).payload.details, 'reemplazo');
});

test('una migración que termina después de borrar no vuelve a crear el registro', async () => {
  const db = memoryDatabase([legacy('migracion')]);
  const migrating = pendingSnapshot();
  await deletePending('migracion');
  await migrating;
  assert.deepEqual(db.rows(), []);
});

test('una copia que no abre se avisa, no se borra sola y se envía si vuelve a abrir', async () => {
  const db = memoryDatabase();
  await insertPending('ayuda', 'roto', payload('roto'));
  await insertPending('ayuda', 'sano', payload('sano'));
  const { item } = await readPendingRecord('roto');
  const good = item.sealed!;
  await changePending(item, { ...item, sealed: { ...good, ciphertext: new ArrayBuffer(0) } });
  const requests = network();
  await sendPending();
  assert.deepEqual(requests.map((body) => body.idempotency_key), ['sano']);
  await assert.rejects(readPendingRecord('roto'), { name: 'DataError' });
  after(30 * DAY);
  const broken = (await pendingSnapshot()).items.find(({ key }) => key === 'roto');
  assert.equal(broken?.unreadable, true);
  const row = db.rows().find(({ key }) => key === 'roto')!;
  assert.ok(row.sealed);
  await changePending(row, { ...row, sealed: good });
  await sendPending();
  assert.deepEqual(requests.map((body) => body.idempotency_key), ['sano', 'roto']);
  const sent = (await pendingSnapshot()).items.find(({ key }) => key === 'roto');
  assert.equal(sent?.sent?.id, 'AE-123');
  assert.equal(sent?.unreadable, undefined);
  await deletePending('roto');
  assert.deepEqual((await pendingSnapshot()).items.map(({ key }) => key), ['sano']);
});

test('almacenamiento bloqueado falla pronto y cierra una apertura que llegue tarde', async () => {
  let closed = false;
  const request: any = {};
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: { open() { queueMicrotask(() => request.onblocked()); return request; } },
  });
  await assert.rejects(pendingSnapshot(), { name: 'InvalidStateError' });
  request.result = { close() { closed = true; } };
  request.onsuccess();
  assert.equal(closed, true);
});

test('si no se puede cifrar lo de la versión anterior, se conserva como estaba y se envía igual', async () => {
  for (const fault of ['sin cifrado', 'sin espacio'] as const) {
    const db = memoryDatabase([legacy('uno'), legacy('dos')]);
    if (fault === 'sin cifrado') Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    else db.faults.full = true;
    const snapshot = await pendingSnapshot();
    assert.equal(snapshot.storageError, false, fault);
    assert.deepEqual(snapshot.items, ['uno', 'dos'].map((key) => ({ key, kind: 'ayuda', saved_at })), fault);
    assert.deepEqual(db.rows(), [legacy('uno'), legacy('dos')], fault);
    if (fault === 'sin espacio') {
      // El servidor lo recibe aunque el teléfono no pueda anotarlo: el siguiente intento usa la misma clave.
      const requests = network();
      await assert.rejects(sendPending(), { name: 'QuotaExceededError' });
      assert.deepEqual(requests.map((body) => body.idempotency_key), ['uno', 'dos']);
      db.faults.full = false;
    } else {
      network((xhr) => xhr.respond(503, { error: 'ocupado' }));
      await sendPending();
      Object.defineProperty(globalThis, 'crypto', cryptoDescriptor!);
    }
    await pendingSnapshot();
    assert.ok(db.rows().every((item) => item.sealed && !item.payload), 'se cifra en cuanto se puede');
    assert.deepEqual((await readPendingRecord('uno')).payload, payload('uno'));
  }
});

test('uno que falla no detiene el envío de los demás', async () => {
  const db = memoryDatabase([legacy('uno'), legacy('dos'), legacy('tres')]);
  await pendingSnapshot();
  let count = 0;
  const requests = network((xhr) => {
    // El primero llega, pero su código no se puede guardar.
    db.faults.full = ++count === 1;
    xhr.respond(200, { id: `AE-${count}`, photos_saved: 1 });
  });
  await assert.rejects(sendPending(), { name: 'QuotaExceededError' });
  assert.deepEqual(requests.map((body) => body.idempotency_key), ['uno', 'dos', 'tres']);
  assert.deepEqual(db.rows().map((item) => item.sent?.id), [undefined, 'AE-2', 'AE-3']);
});

test('borrarlo mientras se abre la copia impide que salga', async () => {
  memoryDatabase();
  await insertPending('ayuda', 'arrepentido', payload('arrepentido'));
  const requests = network();
  const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  mock.method(crypto.subtle, 'decrypt', async (...args: Parameters<typeof decrypt>) => {
    await deletePending('arrepentido');
    return decrypt(...args);
  });
  try { await sendPending(); } finally { mock.restoreAll(); }
  assert.deepEqual(requests, []);
});

test('reintentar conserva la clave y la hora original', async () => {
  const db = memoryDatabase();
  const written_at = new Date(fixed - 2 * 60 * 60 * 1000).toISOString();
  await savePending('ayuda', 'reintento', { ...payload('reintento'), written_at });
  assert.equal(db.rows()[0].saved_at, saved_at);
  assert.equal((await readPendingRecord('reintento')).payload.written_at, written_at);
  let attempt = 0;
  const requests = network((xhr) => {
    if (++attempt === 1) xhr.respond(503, { error: 'eco privado del servidor' });
    else xhr.respond(200, { id: 'AE-123', photos_saved: 0 });
  });
  await sendPending();
  assert.equal((await pendingSnapshot()).items[0].error, undefined);
  after(20 * DAY);
  await sendPending();
  assert.deepEqual(requests.map((body) => [body.idempotency_key, body.written_at]), [
    ['reintento', written_at], ['reintento', written_at],
  ]);
  assert.deepEqual((await pendingSnapshot()).items[0].sent, { id: 'AE-123', no_photos: true });
});

test('un rechazo conserva el contenido para corregir y solo persiste un aviso neutro', async () => {
  const db = memoryDatabase();
  await savePending('ayuda', 'rechazado', payload('rechazado'));
  network((xhr) => xhr.respond(400, { error: 'No es válido el teléfono 0991234567' }));
  await sendPending();
  const item = (await pendingSnapshot()).items[0];
  assert.equal(item.error, 'No se pudo enviar. Revisa los datos antes de volver a intentarlo.');
  assert.equal(db.rows()[0].error?.includes('0991234567'), false);
  assert.equal((await readPendingRecord('rechazado')).payload.phone, '0991234567');
});

test('un rechazo por el peso de las fotos lo dice, sin repetir el texto del servidor', async () => {
  const db = memoryDatabase();
  await savePending('ayuda', 'pesado', payload('pesado'));
  network((xhr) => xhr.respond(413, { error: 'eco privado del servidor' }));
  await sendPending();
  assert.equal((await pendingSnapshot()).items[0].error, 'Las fotos pesan demasiado.');
  assert.equal(JSON.stringify(db.rows()).includes('eco privado'), false);
  assert.deepEqual((await readPendingRecord('pesado')).payload, payload('pesado'));
});

test('cancelar mientras hay una petición en curso no restaura el registro al llegar la respuesta', async () => {
  const db = memoryDatabase();
  await savePending('ayuda', 'en-curso', payload('en-curso'));
  let respond: () => void;
  let started: () => void;
  const sent = new Promise<void>((resolve) => { started = resolve; });
  network((xhr) => { respond = () => xhr.respond(200, { id: 'AE-123' }); started(); });
  const sending = sendPending();
  await sent;
  await removePending('en-curso');
  respond!();
  await sending;
  assert.deepEqual(db.rows(), []);
});

test('la confirmación que llega días después guarda el código, salvo que la persona ya lo borró', async () => {
  for (const borrar of [false, true]) {
    const db = memoryDatabase();
    after(0);
    await savePending('ayuda', 'en-vuelo', payload('en-vuelo'));
    after(3 * DAY);
    let respond!: () => void;
    let started!: () => void;
    const sent = new Promise<void>((resolve) => { started = resolve; });
    const requests = network((xhr) => { respond = () => xhr.respond(200, { id: 'AE-123', photos_saved: 1 }); started(); });
    const sending = sendPending();
    await sent;
    after(5 * DAY);
    assert.deepEqual((await pendingSnapshot()).items, [{ key: 'en-vuelo', kind: 'ayuda', saved_at }]);
    if (borrar) await removePending('en-vuelo');
    respond();
    await sending;
    assert.equal(requests.length, 1);
    if (borrar) assert.deepEqual(db.rows(), []);
    else {
      assert.equal(db.rows()[0].sent?.id, 'AE-123');
      assert.equal(db.rows()[0].sealed, undefined);
    }
  }
});
