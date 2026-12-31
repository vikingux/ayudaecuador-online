import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { QuickReport } from '../src/types/quickReports.ts';
import { TEST_ADMIN_TOKEN, TEST_CURATOR_TOKEN, curatorTokenHeader, jsonFetch, sha256Hex, startTestServer, type StartedServer } from './helpers.ts';

const secret = '0123456789abcdef0123456789abcdef';
const hash = sha256Hex(secret);
const otherSecret = 'abcdef0123456789abcdef0123456789';
const generic = { error: 'No pudimos consultar ese pedido con esos datos.' };
const help = {
  kind: 'ayuda', topic: 'agua_comida', phone: '0990000000', province: 'Manabí',
  place: 'Junto a la iglesia', details: 'Detalle privado de seguimiento', photos: [],
};
const admin = { headers: curatorTokenHeader(TEST_ADMIN_TOKEN) };
const coordinator = { headers: curatorTokenHeader(TEST_CURATOR_TOKEN) };

function noSecrets(body: unknown) {
  const text = JSON.stringify(body);
  for (const value of [secret, otherSecret, hash, 'tracking_hash', 'tracking_key']) assert.equal(text.includes(value), false);
}

function noStore(res: Response) {
  assert.match(res.headers.get('cache-control') ?? '', /no-store/);
}

describe('seguimiento privado de pedidos de ayuda', { timeout: 60000 }, () => {
  let server: StartedServer;
  let dir: string;
  let url: string;
  let output: string;
  const start = async () => {
    server = await startTestServer({ UPLOADS_DIR: dir, LOPDP_HMAC_KEY: '' });
    url = `${server.baseUrl}/api/v1/quick-reports`;
    server.child.stdout?.on('data', (chunk) => { output += chunk.toString(); });
    server.child.stderr?.on('data', (chunk) => { output += chunk.toString(); });
  };
  const post = (body: unknown) => jsonFetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const lookup = (id: unknown, key: unknown = secret) => jsonFetch(`${url}/status`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, tracking_key: key }),
  });
  const reply = (id: string, updated_at: unknown, extra: object = {}) => jsonFetch(`${url}/status/receipt`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, tracking_key: secret, updated_at, answer: 'recibio_parte', missing: ['alimentos'], ...extra }),
  });
  const patch = (id: string, body: unknown) => jsonFetch(`${url}/${id}`, {
    method: 'PATCH', ...coordinator, body: JSON.stringify(body),
  });
  const rejected = async (id: unknown, key: unknown = secret) => {
    const result = await lookup(id, key);
    assert.equal(result.res.status, 404);
    assert.deepEqual(result.body, generic);
    noStore(result.res);
    return result;
  };

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-tracking-'));
    output = '';
    await start();
  });
  afterEach(async () => {
    await server?.stop();
    await fs.rm(dir, { recursive: true, force: true });
    noSecrets(output);
  });

  it('confirma el verificador persistido, tolera reintentos y devuelve solo estado y fecha', async () => {
    const draft = { ...help, tracking_hash: hash, idempotency_key: 'seguimiento-concurrente' };
    const [a, b] = await Promise.all([post(draft), post(draft)]);
    assert.ok([200, 201].includes(a.res.status));
    assert.ok([200, 201].includes(b.res.status));
    assert.ok([a.res.status, b.res.status].includes(201));
    assert.deepEqual(a.body, b.body);
    const id = a.body.id as string;
    assert.match(id, /^AY-[A-F0-9]{8}$/);
    assert.deepEqual(a.body, { id, photos_saved: 0, tracking_enabled: true });
    assert.deepEqual((await post(draft)).body, a.body);
    assert.deepEqual((await post({ ...draft, tracking_hash: sha256Hex(otherSecret) })).body, { id, photos_saved: 0 });
    assert.deepEqual((await post({ ...help, idempotency_key: draft.idempotency_key })).body, { id, photos_saved: 0 });
    await rejected(id, otherSecret);
    let previous = '';
    for (const status of ['nuevo', 'en_atencion', 'resuelto']) {
      if (status !== 'nuevo') {
        const changed = await patch(id, { status });
        assert.equal(changed.res.status, 200);
        noSecrets(changed.body);
      }
      const live = await lookup(id);
      assert.equal(live.res.status, 200);
      assert.deepEqual(Object.keys(live.body).sort(), ['status', 'updated_at']);
      assert.equal(live.body.status, status);
      assert.equal(new Date(live.body.updated_at as string).toISOString(), live.body.updated_at);
      assert.ok((live.body.updated_at as string) >= previous);
      previous = live.body.updated_at as string;
      noStore(live.res);
      noSecrets(live.body);
    }
    const listed = await jsonFetch(url, admin);
    assert.equal(listed.body.count, 1);
    noSecrets(listed.body);
    assert.equal((await jsonFetch(url)).res.status, 401);
    assert.equal((await patch(id, { archived: true })).res.status, 200);
    await rejected(id);
    assert.deepEqual((await post(draft)).body, { id, photos_saved: 0 });
    assert.equal((await patch(id, { archived: false })).res.status, 200);
    assert.equal((await lookup(id)).res.status, 200);
    assert.deepEqual((await post(draft)).body, a.body);
    await patch(id, { archived: true });
    assert.equal((await fetch(`${url}/${id}`, { method: 'DELETE', ...coordinator })).status, 403);
    assert.equal((await fetch(`${url}/${id}`, { method: 'DELETE', ...admin })).status, 204);
    await rejected(id);
  });

  it('una recepción parcial pide revisión una sola vez y conserva el pedido original hasta la decisión del equipo', async () => {
    const { id } = (await post({ ...help, tracking_hash: hash })).body as { id: string };
    const summary = async () => (await jsonFetch(`${url}/summary`, coordinator)).body;
    const listed = async () => (await jsonFetch(url, coordinator)).body.reports as QuickReport[];
    const before = (await lookup(id)).body;
    assert.equal((await reply(id, before.updated_at)).res.status, 409);
    await patch(id, { status: 'resuelto' });
    assert.equal((await summary()).waiting, 0);
    const { updated_at } = (await lookup(id)).body;
    const [a, b] = await Promise.all([reply(id, updated_at), reply(id, updated_at)]);
    assert.equal(a.res.status, 200);
    assert.equal(b.res.status, 200);
    noStore(a.res);
    noSecrets(a.body);
    assert.deepEqual(a.body, b.body);
    assert.deepEqual(a.body, { status: 'resuelto', updated_at: a.body.updated_at, receipt: 'por_revisar' });
    assert.deepEqual((await lookup(id)).body, a.body);
    const reports = await listed();
    assert.equal(reports.length, 1);
    noSecrets(reports);
    assert.equal(reports[0].id, id);
    assert.deepEqual(reports[0].delivery?.missing, ['alimentos']);
    assert.equal(reports[0].history?.filter(h => h.action === 'recibio_parte').length, 1);
    assert.deepEqual(await summary(), { waiting: 1, latest: a.body.updated_at, review: true });
    assert.equal((await reply(id, updated_at, { answer: 'recibio_todo', missing: [] })).res.status, 409);
    await server.stop();
    await start();
    assert.deepEqual((await reply(id, updated_at)).body, a.body);
    assert.equal((await listed())[0].delivery?.answer, 'recibio_parte');
    await patch(id, { status: 'en_atencion' });
    assert.equal((await summary()).waiting, 0);
    assert.equal((await lookup(id)).body.receipt, undefined);
    await patch(id, { status: 'resuelto' });
    const next = (await lookup(id)).body;
    assert.equal(next.receipt, undefined);
    assert.equal((await reply(id, updated_at)).res.status, 409);
    const done = await reply(id, next.updated_at, { answer: 'recibio_todo', missing: [] });
    assert.equal(done.body.receipt, 'confirmada');
    assert.equal((await summary()).waiting, 0);
    assert.equal((await listed())[0].history?.at(-1)?.action, 'recibio_todo');
  });

  it('no acepta claves ajenas, reportes, datos libres ni respuestas después del archivo o del borrado', async () => {
    const { id } = (await post({ ...help, tracking_hash: hash })).body as { id: string };
    await patch(id, { status: 'resuelto' });
    const { updated_at } = (await lookup(id)).body;
    const report = await post({ ...help, kind: 'reporte', topic: 'via_cerrada', tracking_hash: hash });
    const old = await post(help);
    const denied = async (code: string, extra = {}) => {
      const result = await reply(code, updated_at, extra);
      noStore(result.res);
      assert.equal(result.res.status, 404);
      assert.deepEqual(result.body, generic);
    };
    await denied(id, { tracking_key: otherSecret });
    await denied(id, { tracking_key: '' });
    await denied(report.body.id as string);
    await denied(old.body.id as string);
    await denied('AY-FFFFFFFF');
    for (const extra of [
      { answer: 'resuelto' }, { answer: 'recibio_todo' }, { missing: [help.phone] },
      { missing: 'agua' }, { missing: ['agua', 'agua'] }, { notes: help.details }, { updated_at: 123 },
    ]) assert.equal((await reply(id, updated_at, extra)).res.status, 422);
    assert.equal((await lookup(id)).body.receipt, undefined);
    await patch(id, { archived: true });
    await denied(id);
    assert.equal((await fetch(`${url}/${id}`, { method: 'DELETE', ...admin })).status, 204);
    await denied(id);
  });

  it('si no se guarda, no confirma nada y el reintento puede registrar que aún espera', async () => {
    const { id } = (await post({ ...help, tracking_hash: hash })).body as { id: string };
    await patch(id, { status: 'resuelto' });
    const original = (await lookup(id)).body;
    const file = path.join(dir, 'reports', `${id}.json`);
    const send = () => reply(id, original.updated_at, { answer: 'sigue_esperando', missing: [] });
    await fs.rename(file, file + '.copy');
    await fs.mkdir(file);
    try {
      assert.equal((await send()).res.status, 503);
      assert.deepEqual((await lookup(id)).body, original);
      assert.equal((await jsonFetch(`${url}/summary`, admin)).body.waiting, 0);
    } finally {
      await fs.rmdir(file);
      await fs.rename(file + '.copy', file);
    }
    assert.equal((await send()).body.receipt, 'por_revisar');
    assert.equal((await jsonFetch(`${url}/summary`, admin)).body.waiting, 1);
    await patch(id, { archived: true });
    assert.equal((await jsonFetch(`${url}/summary`, admin)).body.waiting, 0);
  });

  it('mantiene un rechazo idéntico para pedidos antiguos, reportes y entradas inválidas', async () => {
    const legacy = await post({ ...help, idempotency_key: 'antiguo', tracking_key: secret });
    const id = legacy.body.id as string;
    assert.deepEqual(legacy.body, { id, photos_saved: 0 });
    const retrofit = await post({ ...help, idempotency_key: 'antiguo', tracking_hash: hash });
    assert.equal(retrofit.res.status, 200);
    assert.deepEqual(retrofit.body, legacy.body);
    await rejected(id);
    const report = await post({
      ...help, kind: 'reporte', topic: 'via_cerrada', tracking_hash: hash,
    });
    assert.equal(report.res.status, 201);
    assert.equal(report.body.tracking_enabled, undefined);
    await rejected(report.body.id);
    for (const tracking_hash of ['incorrecto', hash.toUpperCase(), 1, null]) {
      const invalid = await post({ ...help, tracking_hash });
      assert.equal(invalid.res.status, 201);
      assert.equal(invalid.body.tracking_enabled, undefined);
      await rejected(invalid.body.id);
    }
    for (const [idValue, keyValue] of [
      ['AY-FFFFFFFF', secret], ['ay-ffffffff', secret], ['AY-FFF', secret], [null, secret],
      [id, secret.toUpperCase()], [id, `${secret} `], [id, ''], [id, 123], [id, null],
    ]) await rejected(idValue, keyValue);
    const stored = await fs.readFile(path.join(dir, 'reports', `${id}.json`), 'utf8');
    assert.equal(stored.includes('tracking_'), false);
    assert.equal(stored.includes(secret), false);
  });

  it('conserva el verificador tras reiniciar sin exponerlo en el panel ni en publicaciones', async () => {
    const draft = { ...help, tracking_hash: hash, idempotency_key: 'persistente' };
    const created = await post(draft);
    const id = created.body.id as string;
    const stored = JSON.parse(await fs.readFile(path.join(dir, 'reports', `${id}.json`), 'utf8'));
    assert.equal(stored.tracking_hash, hash);
    assert.equal(JSON.stringify(stored).includes(secret), false);
    await server.stop();
    await start();
    assert.equal((await lookup(id)).res.status, 200);
    const retry = await post(draft);
    assert.equal(retry.res.status, 200);
    assert.deepEqual(retry.body, created.body);
    noSecrets((await jsonFetch(url, admin)).body);
    assert.equal((await fetch(`${url}/${id}/publish`, { method: 'POST', ...admin })).status, 422);
    const report = await post({ ...help, kind: 'reporte', topic: 'via_cerrada', tracking_hash: hash });
    for (let n = 0; n < 2; n++) {
      const published = await jsonFetch(`${url}/${report.body.id}/publish`, { method: 'POST', ...admin });
      assert.equal(published.res.status, 200);
      noSecrets(published.body);
    }
    const publicFeed = await jsonFetch(`${server.baseUrl}/api/v1/intake?include_discarded=true`);
    noSecrets(publicFeed.body);
    assert.equal(JSON.stringify(publicFeed.body).includes(help.phone), false);
  });

  it('rechaza JSON malformado y cargas grandes sin reflejar su contenido ni cachear errores', async () => {
    for (const body of [`{"tracking_key":"${secret}",`, JSON.stringify({ id: 'AY-FFFFFFFF', tracking_key: secret, extra: 'x'.repeat(2048) }), 'null', '[]']) {
      const result = await jsonFetch(`${url}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      assert.equal(result.res.status, 404);
      assert.deepEqual(result.body, generic);
      noStore(result.res);
      noSecrets(result.body);
    }
    const get = await jsonFetch(`${url}/status`);
    assert.equal(get.res.status, 404);
    assert.deepEqual(get.body, generic);
    noStore(get.res);
    assert.equal((await post({ ...help, tracking_hash: hash })).res.status, 201);
  });

  it('limita consultas por IP sin consumir los envíos de ayuda', async () => {
    const created = await post({ ...help, tracking_hash: hash });
    const id = created.body.id as string;
    for (let n = 0; n < 30; n++) assert.equal((await lookup(id)).res.status, 200);
    const limited = await lookup(id);
    assert.equal(limited.res.status, 429);
    assert.ok(limited.res.headers.get('retry-after'));
    noStore(limited.res);
    noSecrets(limited.body);
    const next = await post({ ...help, idempotency_key: 'pedido-tras-agotar-consultas' });
    assert.equal(next.res.status, 201);
    const freshIp = await jsonFetch(`${url}/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.40' },
      body: JSON.stringify({ id, tracking_key: secret }),
    });
    assert.equal(freshIp.res.status, 200);
  });

  it('no confirma un alta fallida y permite reintentar la lectura del almacenamiento', async () => {
    await fs.writeFile(path.join(dir, 'reports'), 'no es una carpeta');
    const unavailable = await lookup('AY-FFFFFFFF');
    assert.equal(unavailable.res.status, 503);
    noStore(unavailable.res);
    noSecrets(unavailable.body);
    const failed = await post({ ...help, tracking_hash: hash, idempotency_key: 'guardar-falla' });
    assert.equal(failed.res.status, 503);
    assert.equal(failed.body.tracking_enabled, undefined);
    noSecrets(failed.body);
    await fs.rm(path.join(dir, 'reports'));
    await fs.mkdir(path.join(dir, 'reports'));
    const created = await post({ ...help, tracking_hash: hash, idempotency_key: 'guardar-falla' });
    assert.equal(created.res.status, 201);
    assert.equal(created.body.tracking_enabled, true);
    assert.equal((await lookup(created.body.id)).res.status, 200);
    const folder = path.join(dir, 'reports');
    await fs.rename(folder, path.join(dir, 'reports-safe'));
    await fs.writeFile(folder, 'no es una carpeta');
    const retryDraft = { ...help, tracking_hash: hash, idempotency_key: 'escritura-falla' };
    const writeFailed = await post(retryDraft);
    assert.equal(writeFailed.res.status, 503);
    assert.equal(writeFailed.body.tracking_enabled, undefined);
    await fs.rm(folder);
    await fs.rename(path.join(dir, 'reports-safe'), folder);
    const writeRetry = await post(retryDraft);
    assert.equal(writeRetry.res.status, 201);
    assert.equal(writeRetry.body.tracking_enabled, true);
    assert.equal((await lookup(writeRetry.body.id)).res.status, 200);
    const file = path.join(dir, 'reports', `${created.body.id}.json`);
    await fs.rm(file);
    await fs.mkdir(file);
    assert.equal((await patch(created.body.id as string, { status: 'resuelto' })).res.status, 503);
    assert.equal((await lookup(created.body.id)).body.status, 'nuevo', 'un cambio fallido conserva el estado anterior');
  });
});
