import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { sealRequest, type RelayRequest } from '../src/lib/relayPacket.ts';
import { LOPDP_CONSENT_VERSION } from '../src/types/consent.ts';
import type { QuickReport } from '../src/types/quickReports.ts';
import { TEST_ADMIN_TOKEN, curatorTokenHeader, jsonFetch, sha256Hex, startTestServer, type StartedServer } from './helpers.ts';

const coordinator = { headers: curatorTokenHeader() };
const admin = { headers: curatorTokenHeader(TEST_ADMIN_TOKEN) };
const help = {
  kind: 'ayuda', topic: 'agua_comida', phone: '0990000000', province: 'Manabí',
  place: 'Lugar de prueba', details: 'Detalle privado de prueba', photos: [],
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('revisiones de reportes rápidos', { timeout: 60000 }, () => {
  let server: StartedServer;
  let dir: string;
  let url: string;
  const legacyId = 'AY-LEGADO';
  const start = async () => {
    server = await startTestServer({
      UPLOADS_DIR: path.join(dir, 'uploads'), PERSISTENCE_DIR: path.join(dir, 'state'),
      LOPDP_HMAC_KEY: '', LOPDP_HMAC_KEY_ANTERIOR: '',
      RELAY_PRIVATE_KEY: 'llave-inventada-de-relevo-para-pruebas-revision',
    });
    url = `${server.baseUrl}/api/v1/quick-reports`;
  };
  const create = async (extra: object = {}) => {
    const sent = await jsonFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...help, ...extra }),
    });
    assert.equal(sent.res.status, 201);
    assert.deepEqual(Object.keys(sent.body).sort(), ['id', 'photos_saved']);
    return sent.body.id as string;
  };
  const get = async (id: string) => {
    const listed = await jsonFetch(url, coordinator);
    assert.equal(listed.res.status, 200);
    const report = (listed.body.reports as QuickReport[]).find((r) => r.id === id);
    assert.ok(report);
    return report;
  };
  const patch = (id: string, body: unknown) => jsonFetch(`${url}/${id}`, {
    method: 'PATCH', ...coordinator, body: JSON.stringify(body),
  });
  const publish = (id: string, body: unknown = {}) => jsonFetch(`${url}/${id}/publish`, {
    method: 'POST', ...coordinator, body: JSON.stringify(body),
  });
  const remove = (id: string, body: unknown = {}) => jsonFetch(`${url}/${id}`, {
    method: 'DELETE', ...admin, body: JSON.stringify(body),
  });
  const intakeFor = async (id: string) => {
    const listed = await jsonFetch(`${server.baseUrl}/api/v1/intake?include_discarded=true`, coordinator);
    assert.equal(listed.res.status, 200);
    return (listed.body.items as Record<string, unknown>[]).filter((item) => item.idempotency_key === `quick_${id}`);
  };
  const unchangedAfterConflict = async (id: string, body: unknown, action = patch) => {
    const before = await get(id);
    const record = path.join(dir, 'uploads', 'reports', `${id}.json`);
    const bytes = await fs.readFile(record);
    const result = await action(id, body);
    assert.equal(result.res.status, 409);
    assert.deepEqual(Object.keys(result.body), ['error']);
    assert.match(result.body.error as string, /Actualizar/);
    assert.match(result.body.error as string, /estado y el historial/);
    assert.equal(JSON.stringify(result.body).includes(help.phone), false);
    assert.equal(JSON.stringify(result.body).includes(help.details), false);
    assert.deepEqual(await get(id), before, 'el conflicto no cambia estado, fecha, revisión ni historial');
    assert.deepEqual(await fs.readFile(record), bytes, 'el conflicto no escribe el registro');
  };

  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-revisiones-'));
    const legacy: Omit<QuickReport, 'revision'> = {
      ...help, kind: 'ayuda', id: legacyId, idempotency_key: null, photos: [],
      latitude: null, longitude: null, status: 'nuevo', published_code: null,
      created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
    };
    await fs.mkdir(path.join(dir, 'uploads', 'reports'), { recursive: true });
    await fs.writeFile(path.join(dir, 'uploads', 'reports', `${legacyId}.json`), JSON.stringify(legacy));
    await start();
  });
  after(async () => {
    await server?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('asigna la revisión inicial en el servidor y conserva la privacidad y los permisos', async () => {
    const id = await create({ revision: 80 });
    assert.equal((await get(id)).revision, 0);
    const stored = JSON.parse(await fs.readFile(path.join(dir, 'uploads', 'reports', `${id}.json`), 'utf8'));
    assert.equal(stored.revision, 0);
    for (const headers of [{ 'Content-Type': 'application/json' }, curatorTokenHeader('falso')]) {
      const result = await jsonFetch(`${url}/${id}`, {
        method: 'PATCH', headers, body: JSON.stringify({ status: 'resuelto', expected_revision: 0 }),
      });
      assert.equal(result.res.status, 401);
      assert.equal(JSON.stringify(result.body).includes(help.phone), false);
    }
    assert.equal((await jsonFetch(url)).res.status, 401);
    assert.equal((await get(id)).revision, 0);
    assert.equal((await fetch(`${url}/${id}/publish`, { method: 'POST', ...admin })).status, 422);
    assert.equal((await fetch(`${url}/${id}`, { method: 'DELETE', ...admin })).status, 409);
    assert.equal((await get(id)).revision, 0);
  });

  it('guarda una sola de dos decisiones simultáneas basadas en la misma revisión', async () => {
    const id = await create();
    const results = await Promise.all([
      patch(id, { status: 'en_atencion', expected_revision: 0 }),
      patch(id, { status: 'resuelto', expected_revision: 0 }),
    ]);
    assert.deepEqual(results.map((r) => r.res.status).sort(), [200, 409]);
    const winner = results.find((r) => r.res.status === 200)!.body.report as QuickReport;
    assert.equal(winner.revision, 1);
    assert.equal(winner.history?.length, 1);
    assert.equal(winner.history?.[0].action, winner.status);
    assert.deepEqual(await get(id), winner);
    await unchangedAfterConflict(id, { status: winner.status === 'resuelto' ? 'en_atencion' : 'resuelto', expected_revision: 0 });
  });

  it('rechaza una decisión antigua aunque pida el estado que ya quedó guardado', async () => {
    const id = await create();
    const results = await Promise.all([
      patch(id, { status: 'resuelto', expected_revision: 0 }),
      patch(id, { status: 'resuelto', expected_revision: 0 }),
    ]);
    assert.deepEqual(results.map((r) => r.res.status).sort(), [200, 409]);
    await unchangedAfterConflict(id, { status: 'resuelto', expected_revision: 0 });
    const saved = await get(id);
    assert.equal(saved.status, 'resuelto');
    assert.equal(saved.revision, 1);
    assert.deepEqual(saved.history?.map((h) => h.action), ['resuelto']);
  });

  it('protege archivo y recuperación frente a cambios de estado y acciones antiguas', async () => {
    const id = await create();
    const results = await Promise.all([
      patch(id, { status: 'resuelto', expected_revision: 0 }),
      patch(id, { archived: true, expected_revision: 0 }),
    ]);
    assert.deepEqual(results.map((r) => r.res.status).sort(), [200, 409]);
    let current = await get(id);
    assert.equal(current.revision, 1);
    assert.equal(current.history?.length, 1);
    if (!current.archived_at) {
      assert.equal((await patch(id, { archived: true, expected_revision: current.revision })).res.status, 200);
      current = await get(id);
    }
    await unchangedAfterConflict(id, { archived: false, expected_revision: current.revision - 1 });
    assert.equal((await fetch(`${url}/${id}`, { method: 'DELETE', ...coordinator })).status, 403);
    const recovered = await patch(id, { archived: false, expected_revision: current.revision });
    assert.equal(recovered.res.status, 200);
    const saved = recovered.body.report as QuickReport;
    assert.equal(saved.archived_at, null);
    assert.equal(saved.revision, current.revision + 1);
    assert.equal(saved.history?.at(-1)?.action, 'recuperado');
    await unchangedAfterConflict(id, { archived: true, expected_revision: current.revision });
  });

  it('no avanza la revisión ni el historial en acciones vigentes sin cambios', async () => {
    const id = await create();
    const initial = await get(id);
    for (const body of [{ status: 'nuevo' }, { archived: false }]) {
      const result = await patch(id, { ...body, expected_revision: 0 });
      assert.equal(result.res.status, 200);
      assert.deepEqual(result.body.report, initial);
    }
    const changed = await patch(id, { status: 'en_atencion', expected_revision: 0, revision: 50 });
    assert.equal(changed.res.status, 200);
    assert.equal((changed.body.report as QuickReport).revision, 1);
    const repeated = await patch(id, { status: 'en_atencion', expected_revision: 1 });
    assert.equal(repeated.res.status, 200);
    assert.deepEqual(repeated.body.report, changed.body.report);
    await unchangedAfterConflict(id, { archived: false, expected_revision: 0 });
  });

  it('rechaza revisiones inválidas sin modificar el reporte', async () => {
    const id = await create();
    const initial = await get(id);
    for (const expected_revision of [-1, 0.5, '0', null, true, {}, [], Number.MAX_SAFE_INTEGER + 1]) {
      assert.equal((await patch(id, { status: 'resuelto', expected_revision })).res.status, 422);
      assert.equal((await publish(id, { expected_revision })).res.status, 422);
      assert.equal((await remove(id, { expected_revision })).res.status, 422);
      assert.deepEqual(await get(id), initial);
    }
    assert.equal((await patch(id, { status: 'desconocido', expected_revision: 0 })).res.status, 422);
    assert.deepEqual(await get(id), initial);
  });

  it('carga registros antiguos como revisión cero y cuenta los cambios de clientes anteriores', async () => {
    assert.equal((await get(legacyId)).revision, 0);
    const changed = await patch(legacyId, { status: 'en_atencion', expected_revision: 0 });
    assert.equal(changed.res.status, 200);
    assert.equal((changed.body.report as QuickReport).revision, 1);
    const legacyWriter = await patch(legacyId, { archived: true });
    assert.equal(legacyWriter.res.status, 200);
    const saved = legacyWriter.body.report as QuickReport;
    assert.equal(saved.revision, 2);
    assert.deepEqual(saved.history?.map((h) => h.action), ['en_atencion', 'archivado']);
    const repeated = await patch(legacyId, { archived: true });
    assert.equal(repeated.res.status, 200);
    assert.deepEqual(repeated.body.report, saved);
    await server.stop();
    await start();
    assert.deepEqual(await get(legacyId), saved, 'la revisión sobrevive al reinicio');
    await unchangedAfterConflict(legacyId, { status: 'resuelto', expected_revision: 0 });
  });

  it('publicar avanza la revisión una vez y deja obsoletas las decisiones anteriores', async () => {
    const id = await create({ kind: 'reporte', topic: 'via_cerrada' });
    const published = await jsonFetch(`${url}/${id}/publish`, { method: 'POST', ...coordinator });
    assert.equal(published.res.status, 200);
    const saved = published.body.report as QuickReport;
    assert.ok(saved.published_code);
    assert.equal(saved.revision, 1);
    assert.deepEqual(saved.history?.map((h) => h.action), ['a_revision']);
    await unchangedAfterConflict(id, { status: 'en_atencion', expected_revision: 0 });
    const repeated = await jsonFetch(`${url}/${id}/publish`, { method: 'POST', ...coordinator });
    assert.equal(repeated.res.status, 200);
    assert.deepEqual(repeated.body.report, saved);
    const changed = await patch(id, { status: 'en_atencion', expected_revision: 1 });
    assert.equal(changed.res.status, 200);
    assert.equal((changed.body.report as QuickReport).revision, 2);
  });

  it('una publicación antigua no escribe el reporte ni crea un elemento editorial', async () => {
    const id = await create({ kind: 'reporte', topic: 'via_cerrada' });
    assert.equal((await patch(id, { status: 'en_atencion', expected_revision: 0 })).res.status, 200);
    assert.deepEqual(await intakeFor(id), []);
    await unchangedAfterConflict(id, { expected_revision: 0 }, publish);
    assert.deepEqual(await intakeFor(id), []);

    const result = await publish(id, { expected_revision: 1 });
    assert.equal(result.res.status, 200);
    const saved = result.body.report as QuickReport;
    assert.equal(saved.revision, 2);
    assert.ok(saved.published_code);
    assert.deepEqual(saved.history?.map((h) => h.action), ['en_atencion', 'a_revision']);
    const editorial = await intakeFor(id);
    assert.equal(editorial.length, 1);
    assert.equal(editorial[0].code, saved.published_code);
    assert.equal(editorial[0].revision, undefined);
    assert.equal(JSON.stringify(editorial).includes(help.phone), false);
    await unchangedAfterConflict(id, { expected_revision: 1 }, publish);
    assert.deepEqual((await publish(id, { expected_revision: 2 })).body.report, saved);
    assert.deepEqual((await publish(id)).body.report, saved);
    assert.equal((await intakeFor(id)).length, 1);
  });

  it('serializa la publicación con otra decisión de la misma revisión', async () => {
    const id = await create({ kind: 'reporte', topic: 'via_cerrada' });
    const results = await Promise.all([
      patch(id, { status: 'resuelto', expected_revision: 0 }),
      publish(id, { expected_revision: 0 }),
    ]);
    assert.deepEqual(results.map((r) => r.res.status).sort(), [200, 409]);
    const saved = await get(id);
    assert.equal(saved.revision, 1);
    assert.equal(saved.history?.length, 1);
    assert.equal((await intakeFor(id)).length, saved.published_code ? 1 : 0);
  });

  it('un borrado antiguo conserva el registro, sus fotos y la posibilidad de reenviarlo', async () => {
    const idempotency_key = 'borrar-con-revision';
    const id = await create({ idempotency_key, photos: [PNG] });
    assert.equal((await patch(id, { archived: true, expected_revision: 0 })).res.status, 200);
    assert.equal((await patch(id, { status: 'resuelto', expected_revision: 1 })).res.status, 200);
    const current = await get(id);
    const photoFile = path.join(dir, 'uploads', current.photos[0].key);
    const photo = await fs.readFile(photoFile);
    const erasedFile = path.join(dir, 'uploads', 'erased', `${id}.json`);
    await unchangedAfterConflict(id, { expected_revision: 1 }, remove);
    assert.deepEqual(await fs.readFile(photoFile), photo);
    await assert.rejects(fs.access(erasedFile), { code: 'ENOENT' });
    const retry = await jsonFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...help, idempotency_key, photos: [PNG] }),
    });
    assert.deepEqual(retry.body, { id, photos_saved: 1 });
    const forbidden = await jsonFetch(`${url}/${id}`, {
      method: 'DELETE', ...coordinator, body: JSON.stringify({ expected_revision: current.revision }),
    });
    assert.equal(forbidden.res.status, 403);
    assert.equal((await remove(id, { expected_revision: current.revision })).res.status, 204);
    await assert.rejects(fs.access(photoFile), { code: 'ENOENT' });
    await assert.rejects(fs.access(path.join(dir, 'uploads', 'reports', `${id}.json`)), { code: 'ENOENT' });
    assert.deepEqual(JSON.parse(await fs.readFile(erasedFile, 'utf8')), { id, idempotency_key });
    assert.equal((await publish(id, { expected_revision: current.revision })).res.status, 404);
    assert.equal((await remove(id, { expected_revision: current.revision })).res.status, 404);
    assert.equal((await patch(id, { status: 'nuevo', expected_revision: current.revision })).res.status, 404);
    assert.deepEqual(await intakeFor(id), []);
  });

  it('el seguimiento público no expone revisiones, historial ni la huella de su clave', async () => {
    const tracking_key = '0123456789abcdef'.repeat(2);
    const tracking_hash = sha256Hex(tracking_key);
    const sent = await jsonFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...help, tracking_hash, revision: 50 }),
    });
    assert.equal(sent.res.status, 201);
    const id = sent.body.id as string;
    assert.deepEqual(sent.body, { id, photos_saved: 0, tracking_enabled: true });
    assert.equal((await get(id)).revision, 0);
    const changed = await patch(id, { status: 'en_atencion', expected_revision: 0 });
    assert.equal(changed.res.status, 200);
    assert.equal(JSON.stringify(changed.body).includes('tracking_hash'), false);
    assert.equal(JSON.stringify(await get(id)).includes(tracking_hash), false);
    await unchangedAfterConflict(id, { status: 'resuelto', expected_revision: 0 });
    const lookup = await jsonFetch(`${url}/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, tracking_key }),
    });
    assert.equal(lookup.res.status, 200);
    assert.deepEqual(lookup.body, { status: 'en_atencion', updated_at: (await get(id)).updated_at });
    const summary = await jsonFetch(`${url}/summary`, coordinator);
    assert.deepEqual(Object.keys(summary.body).sort(), ['latest', 'waiting']);
    assert.equal((await publish(id, { expected_revision: 1 })).res.status, 422);
    assert.deepEqual(await intakeFor(id), []);
    const publicFeed = await jsonFetch(`${server.baseUrl}/api/v1/intake?include_discarded=true`);
    for (const secret of [help.phone, tracking_hash, tracking_key]) {
      assert.equal(JSON.stringify(publicFeed.body).includes(secret), false);
    }
    for (const action of [patch, publish, remove]) {
      const route = action === publish ? `${url}/${id}/publish` : `${url}/${id}`;
      const method = action === patch ? 'PATCH' : action === publish ? 'POST' : 'DELETE';
      const denied = await jsonFetch(route, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'resuelto', expected_revision: 1 }),
      });
      assert.equal(denied.res.status, 401);
      assert.equal(JSON.stringify(denied.body).includes(help.phone), false);
    }
  });

  it('completar un relevo invalida las decisiones que mostraban el pedido incompleto', async () => {
    const draft: RelayRequest = {
      ...help, idempotency_key: 'revision-relevo', latitude: null, longitude: null,
      written_at: new Date().toISOString(), lopdp_consent_accepted: true, lopdp_consent_version: LOPDP_CONSENT_VERSION,
      details: 'Necesitamos agua para varias familias. '.repeat(25).slice(0, 1000).trim(), photos: [PNG],
    };
    const key = (await jsonFetch(`${server.baseUrl}/api/v1/relevo`)).body.key as string;
    const sealed = await sealRequest(key, draft);
    assert.equal(sealed.cut, true);
    const delivered = await jsonFetch(`${server.baseUrl}/api/v1/relevo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ packet: sealed.packet }),
    });
    assert.equal(delivered.res.status, 200);
    const listed = await jsonFetch(url, coordinator);
    const initial = (listed.body.reports as QuickReport[]).find((r) => r.idempotency_key === draft.idempotency_key)!;
    assert.ok(initial.relayed);
    assert.equal(initial.revision, 0);
    const original = () => jsonFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'ayuda', ...draft }),
    });
    assert.equal((await original()).res.status, 200);
    const completed = await get(initial.id);
    assert.equal(completed.revision, 1);
    assert.equal(completed.relayed, undefined);
    assert.equal(completed.photos.length, 1);
    assert.equal(completed.details, draft.details);
    assert.deepEqual(completed.history?.map((h) => h.action), ['completado']);
    await unchangedAfterConflict(initial.id, { status: 'resuelto', expected_revision: 0 });
    assert.equal((await original()).res.status, 200);
    assert.deepEqual(await get(initial.id), completed);
  });
});
