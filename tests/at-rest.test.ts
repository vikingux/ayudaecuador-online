import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  TEST_ADMIN_TOKEN, TEST_CURATOR_TOKEN, curatorTokenHeader, jsonFetch, startTestServer, type StartedServer,
} from './helpers.ts';

process.env.LOPDP_HMAC_KEY = 'clave-nueva';
process.env.LOPDP_HMAC_KEY_ANTERIOR = '';
const { createPrivateFiles } = await import('../server/privateFiles.ts');

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const admin = { headers: curatorTokenHeader(TEST_ADMIN_TOKEN) };
const json = { 'Content-Type': 'application/json' };

async function filesIn(dir: string): Promise<{ name: string; body: Buffer }[]> {
  const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true });
  return Promise.all(entries.filter((e) => e.isFile()).map(async (e) => {
    const file = path.join(e.parentPath, e.name);
    return { name: path.relative(dir, file).replaceAll(path.sep, '/'), body: await fs.readFile(file) };
  }));
}

describe('cifrado en disco y solicitudes de derechos', { timeout: 120000 }, () => {
  let server: StartedServer;
  let dir: string;
  const start = async (key: string, previous = '') => {
    await server?.stop();
    server = await startTestServer({ UPLOADS_DIR: dir, LOPDP_HMAC_KEY: key, LOPDP_HMAC_KEY_ANTERIOR: previous });
  };
  const send = (route: string, body: unknown, method = 'POST', headers = {}) =>
    jsonFetch(server.baseUrl + route, { method, headers: { ...json, ...headers }, body: JSON.stringify(body) });
  const help = (n: number) => send('/api/v1/quick-reports', {
    kind: 'ayuda', topic: 'agua_comida', phone: '0990000000', province: 'Manabí', place: 'Junto a la iglesia',
    details: `Secreto ${n}`, photos: [PNG], idempotency_key: `k-${n}`,
  });
  const inbox = async () => (await jsonFetch(`${server.baseUrl}/api/v1/quick-reports`, admin)).body as any;
  const rights = {
    right_type: 'eliminacion', subject_scope: 'help_request', requester_name: 'Ana Prueba',
    requester_email: 'Ana@example.org', details: 'Borren mi pedido, por favor.', lopdp_consent_accepted: true,
  };
  const PUBLIC = '/api/public/lopdp/arco-requests';
  const ADMIN = '/api/admin/lopdp/arco-requests';

  before(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-cifrado-')); });
  after(async () => {
    await server?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('sin clave guarda igual y no promete cifrado', async () => {
    await start('');
    assert.equal((await help(1)).res.status, 201);
    const policy = (await jsonFetch(`${server.baseUrl}/api/public/lopdp/policy`)).body as any;
    assert.match(policy.safeguards.join(), /todavía no está activado/);
  });

  it('con clave cifra pedidos y fotos, y lee los de antes', async () => {
    await start('clave-vieja');
    const id = ((await help(2)).body as any).id;
    const sealed = (await filesIn(dir)).filter((f) => f.name.includes(id));
    assert.equal(sealed.length, 2, 'registro y foto');
    for (const f of sealed) {
      assert.equal(f.body.subarray(0, 4).toString(), 'AYC1', f.name);
      assert.equal(f.body.includes('Secreto'), false);
      assert.equal(f.body.includes('PNG'), false);
    }
    const photo = await fetch(`${server.baseUrl}/api/v1/quick-reports/${id}/photos/0`, admin);
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), Buffer.from(PNG.split(',')[1], 'base64'));
    assert.equal((await inbox()).count, 2);
  });

  it('con otra clave avisa, no borra nada y sigue recibiendo pedidos', async () => {
    await start('clave-equivocada');
    const before = (await filesIn(dir)).length;
    const listed = await inbox();
    assert.deepEqual([listed.count, listed.unreadable], [1, 1]);
    assert.equal((await help(3)).res.status, 201);
    assert.equal((await filesIn(dir)).length, before + 2);
  });

  it('un registro dañado no bloquea a los demás', async () => {
    await fs.writeFile(path.join(dir, 'reports', 'roto.json'), '{"id":');
    await start('clave-nueva', 'clave-vieja, clave-equivocada');
    const listed = await inbox();
    assert.deepEqual([listed.count, listed.unreadable], [3, 1]);
    await fs.rm(path.join(dir, 'reports', 'roto.json'));
  });

  it('cifra lo antiguo sin cambiarlo y no revive lo borrado', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-migra-'));
    try {
      await fs.mkdir(path.join(root, 'reports'));
      for (const n of ['a', 'b']) await fs.writeFile(path.join(root, 'reports', `${n}.json`), `{"id":"${n}"}`);
      const files = createPrivateFiles(root);
      await Promise.all([files.sealExisting(), files.remove('reports/b.json')]);
      assert.deepEqual((await filesIn(root)).map((f) => f.name), ['reports/a.json']);
      assert.equal((await filesIn(root))[0].body.subarray(0, 4).toString(), 'AYC1');
      assert.equal((await files.get('reports/a.json'))?.toString(), '{"id":"a"}');
      assert.equal(await files.sealExisting(), 0, 'la segunda vez no hay nada que hacer');

      await fs.copyFile(path.join(root, 'reports', 'a.json'), path.join(root, 'reports', 'c.json'));
      await assert.rejects(files.get('reports/c.json'), /dañado o fue alterado/);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('la solicitud de derechos se guarda cifrada y solo la ve administración', async () => {
    assert.equal((await send(PUBLIC, { ...rights, lopdp_consent_accepted: false })).res.status, 422);
    const sent = await send(PUBLIC, rights);
    assert.equal(sent.res.status, 201);
    const { folio, due_at } = sent.body as any;
    assert.equal(Math.round((new Date(due_at).getTime() - Date.now()) / 86_400_000), 15);
    const [file] = (await filesIn(dir)).filter((f) => f.name.startsWith('derechos'));
    assert.equal(file.body.includes('example.org'), false);

    await start('clave-nueva', 'clave-vieja, clave-equivocada');
    const list = (headers?: Record<string, string>) => jsonFetch(server.baseUrl + ADMIN, { headers });
    assert.equal((await list()).res.status, 401);
    assert.equal((await list(curatorTokenHeader(TEST_CURATOR_TOKEN))).res.status, 403);
    assert.equal((await send(`${ADMIN}/${folio}`, { status: 'en_tramite' }, 'PATCH')).res.status, 401);
    const { res, body } = await list(admin.headers);
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    assert.deepEqual((body as any).requests.map((r: any) => [r.folio, r.requester_email, r.status]), [[folio, 'ana@example.org', 'nueva']]);

    const change = (payload: unknown, id = folio) => send(`${ADMIN}/${id}`, payload, 'PATCH', admin.headers);
    assert.equal((await change({ status: 'respondida' })).res.status, 422, 'hay que anotar qué se hizo');
    assert.equal((await change({ status: 'inventado' })).res.status, 422);
    assert.equal((await change({ status: 'en_tramite' }, 'ARCO-EC-20260101-00000000')).res.status, 404);
    assert.equal((await change({ status: 'respondida', resolution: 'Se borró el pedido.' })).res.status, 200);
    assert.equal(((await list(admin.headers)).body as any).requests[0].status, 'respondida');
  });

  it('si no se puede guardar, no entrega código', async () => {
    await fs.rm(path.join(dir, 'derechos'), { recursive: true });
    await fs.writeFile(path.join(dir, 'derechos'), 'no es una carpeta');
    const { res, body } = await send(PUBLIC, rights);
    assert.equal(res.status, 503);
    assert.equal((body as any).folio, undefined);
  });
});

it('poner LOPDP_HMAC_KEY no pierde los contactos de voluntarios', { timeout: 60000 }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-vol-'));
  let server: StartedServer | null = null;
  const run = async (key: string, previous = '') => {
    await server?.stop();
    server = await startTestServer({ PERSISTENCE_DIR: dir, LOPDP_HMAC_KEY: key, LOPDP_HMAC_KEY_ANTERIOR: previous });
    const register = await jsonFetch(`${server.baseUrl}/api/v1/volunteers`, {
      method: 'POST', headers: json,
      body: JSON.stringify({
        full_name: `Ana ${key || 'sin clave'}`, province: 'Manabí', canton: 'Manta', skills: ['logistica'], availability: 'inmediata',
        organization: 'Prueba', private_contact: 'ana@example.org', idempotency_key: `v-${key}`,
      }),
    });
    assert.equal(register.res.status, 201, JSON.stringify(register.body));
    await server.stop();
    const saved = (await filesIn(dir)).map((f) => f.body.toString()).join('');
    server = null;
    return { contacts: [...saved.matchAll(/"private_contact":\s*"([^"]*)"/g)].map((m) => m[1]) };
  };
  try {
    assert.equal((await run('')).contacts.length, 1);
    for (const [key, previous] of [['uno', ''], ['dos', 'uno']]) {
      const { contacts } = await run(key, previous);
      assert.ok(contacts.length > 1);
      assert.ok(contacts.every((c) => c.startsWith('enc:v1:')), `quedó un contacto vacío: ${JSON.stringify(contacts)}`);
    }
  } finally {
    await (server as StartedServer | null)?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('al cambiar la clave, lo que se borró para siempre sigue borrado', { timeout: 60000 }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-borrado-'));
  let server: StartedServer | null = null;
  const run = async (key: string, previous = '') => {
    await server?.stop();
    server = await startTestServer({ UPLOADS_DIR: dir, LOPDP_HMAC_KEY: key, LOPDP_HMAC_KEY_ANTERIOR: previous, SEAL_DELAY_MS: '0' });
    return `${server.baseUrl}/api/v1/quick-reports`;
  };
  const help = async (url: string) => (await jsonFetch(url, {
    method: 'POST', headers: json,
    body: JSON.stringify({
      kind: 'ayuda', topic: 'agua_comida', phone: '0990000000', province: 'Manabí', place: 'Junto a la iglesia', photos: [], idempotency_key: 'k-borrado',
    }),
  })).body as any;
  try {
    let url = await run('clave-vieja');
    const { id } = await help(url);
    await jsonFetch(`${url}/${id}`, { method: 'PATCH', ...admin, body: JSON.stringify({ archived: true }) });
    assert.equal((await fetch(`${url}/${id}`, { method: 'DELETE', ...admin })).status, 204);
    const [mark] = await filesIn(path.join(dir, 'erased'));

    // El servidor vuelve a cifrar en segundo plano: se le da tiempo antes de quitar la clave anterior.
    await run('clave-nueva', 'clave-vieja');
    for (let i = 0; i < 50; i++) {
      // Solo la marca: el temporal con que se reemplaza puede irse mientras se lee la carpeta.
      if (!(await fs.readFile(path.join(dir, 'erased', mark.name))).equals(mark.body)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    url = await run('clave-nueva');
    assert.deepEqual(await help(url), { id }, 'un teléfono que reenvía tarde recibe su código');
    assert.equal(((await jsonFetch(url, admin)).body as any).count, 0);
  } finally {
    await (server as StartedServer | null)?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
