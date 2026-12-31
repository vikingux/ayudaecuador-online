import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { QuickReport } from '../src/types/quickReports.ts';
import { TEST_ADMIN_TOKEN, TEST_CURATOR_TOKEN, curatorTokenHeader, jsonFetch, startTestServer, type StartedServer, testJpeg } from './helpers.ts';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const admin = { headers: curatorTokenHeader(TEST_ADMIN_TOKEN) };

describe('reportes rápidos privados', { timeout: 60000 }, () => {
  let server: StartedServer;
  let dir: string;
  let url: string;
  const post = (body: unknown) =>
    jsonFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const start = async () => {
    server = await startTestServer({ UPLOADS_DIR: dir });
    url = `${server.baseUrl}/api/v1/quick-reports`;
  };
  const help = {
    kind: 'ayuda', topic: 'agua_comida', phone: '0990000000', province: 'Manabí',
    place: 'Junto a la iglesia', details: 'Dato privado XYZ', photos: [PNG], idempotency_key: 'k-1',
  };

  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-'));
    await start();
  });
  after(async () => {
    await server?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('guarda, no duplica, no filtra y sobrevive a un reinicio', async () => {
    const [a, b] = await Promise.all([post(help), post(help)]);
    assert.equal(a.body.id, b.body.id);
    const id = a.body.id as string;

    assert.equal((await jsonFetch(url)).res.status, 401);
    assert.equal((await fetch(`${url}/${id}/photos/0`)).status, 401);
    assert.equal((await jsonFetch(url, { headers: curatorTokenHeader('falso') })).res.status, 401);
    const publicIntake = await (await fetch(`${server.baseUrl}/api/v1/intake?include_discarded=true`)).text();
    assert.equal(publicIntake.includes('Dato privado XYZ'), false);
    assert.equal((await fetch(`${url}/${id}/publish`, { method: 'POST', ...admin })).status, 422);

    await server.stop();
    await start();
    const retry = await post(help);
    assert.equal(retry.res.status, 200);
    assert.deepEqual(retry.body, { id, photos_saved: 1 });
    const listed = await jsonFetch(url, admin);
    assert.equal(listed.body.count, 1);
    const photo = await fetch(`${url}/${id}/photos/0`, admin);
    assert.equal(photo.headers.get('content-type'), 'image/png');
  });

  it('acepta fotos grandes, rechaza archivos falsos y borra todo', async () => {
    const jpeg = testJpeg(1_000_000);
    const report = { kind: 'reporte', topic: 'via_cerrada', latitude: -1, longitude: -80 };
    const big = await post({ ...report, photos: Array(3).fill(`data:image/jpeg;base64,${jpeg.toString('base64')}`) });
    assert.equal(big.res.status, 201);
    const fake = await post({ ...report, photos: [`data:image/png;base64,${Buffer.from('<script>').toString('base64')}`] });
    assert.equal(fake.res.status, 422);
    const item = `${url}/${big.body.id}`;
    const coordinator = { headers: curatorTokenHeader(TEST_CURATOR_TOKEN) };
    const patch = (body: unknown) => jsonFetch(item, { method: 'PATCH', ...coordinator, body: JSON.stringify(body) });
    assert.equal((await fetch(item, { method: 'DELETE', ...admin })).status, 409, 'primero se archiva');
    assert.equal((await patch({ archived: 'sí' })).res.status, 422);
    await Promise.all([patch({ status: 'en_atencion' }), patch({ archived: true }), patch({ archived: true })]);
    const { report: kept } = (await patch({ archived: true })).body as any;
    assert.ok(kept.archived_at);
    assert.equal(kept.status, 'en_atencion');
    // Las peticiones simultáneas pueden llegar en cualquier orden. Cada cambio se registra una sola vez.
    assert.deepEqual(kept.history.map((h: { action: string }) => h.action).sort(), ['archivado', 'en_atencion']);
    assert.equal(kept.photos.length, 3);
    assert.equal((await fetch(item, { method: 'DELETE', ...coordinator })).status, 403);
    const [erased] = await Promise.all([fetch(item, { method: 'DELETE', ...admin }), patch({ status: 'resuelto' })]);
    assert.equal(erased.status, 204);
    assert.equal((await fs.readdir(path.join(dir, 'reports'))).length, 1, 'un cambio simultáneo no revive lo borrado');
    assert.equal((await fs.readdir(path.join(dir, 'photos'))).length, 1);
  });

  it('anota cuándo se escribió si esperó sin señal, y descarta horas imposibles', async () => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const late = ago(3);
    // Un teléfono puede guardarlo meses antes de tener señal.
    const months = ago(200 * 24);
    for (const [n, written_at] of [late, months, '2099-01-01T00:00:00Z', 'x'].entries()) {
      assert.equal((await post({ ...help, photos: [], idempotency_key: `tarde-${n}`, written_at })).res.status, 201);
    }
    const saved = ((await jsonFetch(url, admin)).body as any).reports.filter((r: any) => r.idempotency_key?.startsWith('tarde-'));
    assert.deepEqual(saved.map((r: any) => r.written_at).filter(Boolean).sort(), [months, late]);
  });

  it('un teléfono que reenvía tarde no revive un pedido que la persona pidió borrar', async () => {
    const again = { ...help, idempotency_key: 'k-borrado', details: 'Pedido que se borra' };
    const { body } = await post(again);
    const item = `${url}/${body.id}`;
    await jsonFetch(item, { method: 'PATCH', ...admin, body: JSON.stringify({ archived: true }) });
    assert.equal((await fetch(item, { method: 'DELETE', ...admin })).status, 204);
    const check = async () => {
      const late = await post(again);
      assert.equal(late.res.status, 200);
      assert.deepEqual(late.body, { id: body.id }, 'recibe su código y deja de reintentar');
      const { reports } = (await jsonFetch(url, admin)).body as any;
      assert.equal(reports.some((r: any) => r.idempotency_key === 'k-borrado'), false);
    };
    await check();
    await server.stop();
    await start();
    await check();
    const [mark, ...others] = await fs.readdir(path.join(dir, 'erased'));
    assert.deepEqual(others, []);
    assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(path.join(dir, 'erased', mark), 'utf8'))).sort(), ['id', 'idempotency_key'], 'no queda nada de la persona');
  });

  it('pide ubicación y teléfono con mensajes claros', async () => {
    assert.equal((await post({ ...help, idempotency_key: 'k-2', phone: '' })).res.status, 422);
    assert.equal((await post({ ...help, idempotency_key: 'k-3', province: '', place: '' })).res.status, 422);
  });

  it('la campana cuenta solo pedidos de ayuda sin atender y no muestra datos', async () => {
    assert.equal((await jsonFetch(`${url}/summary`)).res.status, 401);
    const summary = async () => (await jsonFetch(`${url}/summary`, admin)).body as { waiting: number; latest: string };
    const before = await summary();
    const { body } = await post({ ...help, photos: [], idempotency_key: 'k-campana' });
    await post({ kind: 'reporte', topic: 'via_cerrada', details: 'Vía cerrada', province: 'Manabí', place: 'Entrada al pueblo', idempotency_key: 'k-campana-2' });
    const now = await summary();
    assert.deepEqual(Object.keys(now).sort(), ['latest', 'waiting']);
    assert.equal(now.waiting, before.waiting + 1);
    assert.ok(now.latest > before.latest);
    const patch = (set: unknown) => jsonFetch(`${url}/${body.id}`, { method: 'PATCH', headers: { ...admin.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(set) });
    assert.equal((await patch({ status: 'en_atencion' })).res.status, 200);
    assert.equal((await summary()).waiting, before.waiting);
    assert.equal((await jsonFetch(`${url}/${body.id}`, { method: 'PATCH', headers: { ...admin.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }) })).res.status, 200);
  });

  it('conserva el aviso aceptado sin conexión aunque cambie antes de la entrega o del reintento', async () => {
    const written_at = new Date(Date.now() - 86_400_000).toISOString();
    const pedido = {
      ...help, photos: [], idempotency_key: 'aviso-anterior', written_at,
      lopdp_consent_accepted: true, lopdp_consent_version: 'lopdp-ec-2026.2',
    };
    const first = await post(pedido);
    assert.equal(first.res.status, 201);
    assert.equal('consent' in first.body, false);
    const stored = async () => {
      const { body } = await jsonFetch(url, admin);
      return (body.reports as QuickReport[]).find((report) => report.id === first.body.id);
    };
    const original = await stored();
    assert.equal(original?.consent?.version, 'lopdp-ec-2026.2');
    assert.equal(original?.written_at, written_at);
    assert.ok(Date.parse(original.consent.accepted_at) > Date.parse(written_at));
    const retry = await post({ ...pedido, lopdp_consent_version: 'lopdp-ec-2026.5' });
    assert.equal(retry.res.status, 200);
    assert.equal(retry.body.id, first.body.id);
    assert.deepEqual((await stored())?.consent, original.consent);
  });

  it('entrega reportes antiguos sin atribuirles otro aviso ni inventar una aceptación', async () => {
    const reporte = {
      kind: 'reporte', topic: 'via_cerrada', details: 'Vía cerrada', province: 'Manabí', place: 'Entrada al pueblo',
      written_at: new Date().toISOString(), lopdp_consent_accepted: true,
    };
    const cases = [
      [{}, 'desconocida'],
      [{ lopdp_consent_version: 'lopdp-ec-2026.4' }, 'desconocida'],
      [{ lopdp_consent_version: ['lopdp-ec-2026.2'] }, 'desconocida'],
      [{ lopdp_consent_version: 'lopdp-ec-2026.3' }, 'lopdp-ec-2026.3'],
      [{ lopdp_consent_accepted: false, lopdp_consent_version: 'lopdp-ec-2026.2' }, undefined],
    ] as const;
    for (const [fields, version] of cases) {
      const { res, body } = await post({ ...reporte, ...fields });
      assert.equal(res.status, 201);
      const reports = (await jsonFetch(url, admin)).body.reports as QuickReport[];
      const saved = reports.find((report) => report.id === body.id);
      assert.ok(saved);
      if (version) assert.equal(saved.consent?.version, version);
      else assert.equal(saved.consent, undefined);
    }
  });
});
