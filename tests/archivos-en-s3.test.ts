import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { curatorTokenHeader, jsonFetch, startTestServer, TEST_ADMIN_TOKEN, type StartedServer } from './helpers.ts';

process.env.LOPDP_HMAC_KEY = 'clave-nueva';
process.env.LOPDP_HMAC_KEY_ANTERIOR = 'clave-vieja';
process.env.UPLOADS_MAX_MB = '1';
const { createS3PrivateFiles, s3OptionsFromEnv } = await import('../server/s3Storage.ts');
const { copyToS3 } = await import('../server/copyToS3.ts');
const { pickBackend } = await import('../server/privateFiles.ts');

/** Lo mínimo de S3, en memoria y con páginas de dos para probar que se leen todas. */
const objects = new Map<string, Buffer>();
let failing: (req: http.IncomingMessage) => boolean = () => false;
const fake = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const url = new URL(req.url ?? '', 'http://s3');
  const key = decodeURIComponent(url.pathname.replace(/^\/privados\/?/, ''));
  const error = (status: number, code: string) => res.writeHead(status, { 'Content-Type': 'application/xml' })
    .end(req.method === 'HEAD' ? undefined : `<Error><Code>${code}</Code><Message>${code}</Message></Error>`);
  if (failing(req)) return error(403, 'AccessDenied');
  if (req.method === 'PUT') { objects.set(key, Buffer.concat(chunks)); return res.end(); }
  if (req.method === 'DELETE') { objects.delete(key); return res.writeHead(204).end(); }
  if (!key) {
    const names = [...objects.keys()].filter((k) => k.startsWith(url.searchParams.get('prefix') ?? '')).sort();
    const from = Number(url.searchParams.get('continuation-token') ?? 0);
    const items = names.slice(from, from + 2).map((k) => `<Contents><Key>${k}</Key><Size>${objects.get(k)!.length}</Size></Contents>`);
    const more = from + 2 < names.length;
    return res.writeHead(200, { 'Content-Type': 'application/xml' }).end(
      `<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ''}${items.join('')}</ListBucketResult>`);
  }
  const body = objects.get(key);
  if (!body) return error(404, 'NoSuchKey');
  return res.writeHead(200, { 'Content-Length': body.length }).end(req.method === 'HEAD' ? undefined : body);
});

let env: Record<string, string>;
const isListing = (req: http.IncomingMessage) => req.url!.includes('list-type');
const create = () => createS3PrivateFiles(s3OptionsFromEnv(env));

before(async () => {
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  env = {
    PRIVATE_FILES_BACKEND: 's3',
    PRIVATE_FILES_S3_BUCKET: 'privados',
    PRIVATE_FILES_S3_ENDPOINT: `http://127.0.0.1:${(fake.address() as AddressInfo).port}`,
    PRIVATE_FILES_S3_ACCESS_KEY: 'prueba',
    PRIVATE_FILES_S3_SECRET_KEY: 'prueba',
    PRIVATE_FILES_S3_PREFIX: 'portal/',
  };
});
after(() => { fake.closeAllConnections(); fake.close(); });
beforeEach(() => { objects.clear(); failing = () => false; });

/** Cifra como lo haría un servidor con otra clave vigente. */
function sealWith(raw: string, name: string, plain: string): Buffer {
  const secret = Buffer.from(crypto.hkdfSync('sha256', raw, '', 'ayudaecuador:archivos:v1', 32));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret, iv).setAAD(Buffer.from(name));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from('AYC1'), crypto.createHash('sha256').update(secret).digest().subarray(0, 8), iv, cipher.getAuthTag(), body]);
}

describe('archivos privados en S3', { timeout: 60000 }, () => {
  it('guarda cifrado dentro de su carpeta, lee, lista todas las páginas y borra', async () => {
    const files = create();
    objects.set('otra-app/reports/ajeno.json', Buffer.from('{}'));
    for (const n of [1, 2, 3, 4, 5]) await files.put(`reports/${n}.json`, Buffer.from(`Secreto ${n}`));
    await files.put('reports/sub/nieto.json', Buffer.from('x'));
    assert.deepEqual(await files.list('reports'), [1, 2, 3, 4, 5].map((n) => `reports/${n}.json`));
    const raw = objects.get('portal/reports/1.json')!;
    assert.equal(raw.subarray(0, 4).toString(), 'AYC1');
    assert.equal(raw.includes('Secreto'), false);
    assert.equal((await files.get('reports/1.json'))?.toString(), 'Secreto 1');
    await files.remove('reports/1.json');
    assert.equal(await files.get('reports/1.json'), null);
    assert.deepEqual(await files.list('wall'), []);
    assert.ok(objects.has('otra-app/reports/ajeno.json'));
  });

  it('no acepta nombres que salgan de su carpeta', async () => {
    const files = create();
    await assert.rejects(files.put('../otra-app/x', Buffer.from('x')), /inválida/);
    await assert.rejects(files.get('reports/../../x'), /inválida/);
    assert.equal(objects.size, 0);
  });

  it('respeta el tope y descuenta lo borrado', async () => {
    const files = create();
    assert.equal(await files.hasRoom(900_000), true);
    await files.put('photos/a.jpg', Buffer.alloc(900_000));
    assert.equal(await files.hasRoom(900_000), false);
    await files.put('photos/a.jpg', Buffer.alloc(900_000));
    assert.equal(await files.hasRoom(100_000), true, 'reemplazar no cuenta doble');
    await files.remove('photos/a.jpg');
    assert.equal(await files.hasRoom(900_000), true);
  });

  it('si falla al medir el espacio, se recupera sin reiniciar', async () => {
    const files = create();
    failing = isListing;
    await assert.rejects(files.hasRoom(1), { name: 'AccessDenied' });
    await files.put('reports/a.json', Buffer.from('se guarda igual'));
    const measuring = files.hasRoom(1);
    measuring.catch(() => undefined);
    await files.put('reports/b.json', Buffer.from('mientras se mide'));
    await assert.rejects(measuring);
    failing = () => false;
    assert.equal(await files.hasRoom(1), true);
  });

  it('un fallo del bucket no se confunde con un archivo que no existe', async () => {
    const files = create();
    failing = () => true;
    await assert.rejects(files.get('reports/a.json'), { name: 'AccessDenied' });
    await assert.rejects(files.list('reports'), { name: 'AccessDenied' });
    await assert.rejects(files.put('reports/a.json', Buffer.from('x')));
  });

  it('cifra lo antiguo, cambia lo de la clave anterior y no revive lo borrado', async () => {
    const files = create();
    objects.set('portal/reports/a.json', Buffer.from('claro'));
    objects.set('portal/reports/b.json', Buffer.from('claro'));
    const mark = sealWith('clave-vieja', 'erased/c.json', 'marca');
    objects.set('portal/erased/c.json', mark);
    await Promise.all([files.sealExisting(), files.remove('reports/b.json')]);
    assert.deepEqual([...objects.keys()].sort(), ['portal/erased/c.json', 'portal/reports/a.json']);
    assert.equal(objects.get('portal/reports/a.json')!.subarray(0, 4).toString(), 'AYC1');
    assert.notDeepEqual(objects.get('portal/erased/c.json')!.subarray(4, 12), mark.subarray(4, 12), 'usa la clave nueva');
    assert.equal((await files.get('erased/c.json'))?.toString(), 'marca');
    assert.equal(await files.sealExisting(), 0);
  });

  it('con la configuración incompleta o mal escrita no arranca', () => {
    assert.throws(() => pickBackend({ ...env, PRIVATE_FILES_S3_SECRET_KEY: ' ' }), /PRIVATE_FILES_S3_SECRET_KEY/);
    assert.throws(() => pickBackend({ PRIVATE_FILES_BACKEND: 'S3' }), /"disk" o "s3"/);
    assert.doesNotThrow(() => pickBackend({}));
  });
});

describe('copia del disco al bucket', { timeout: 60000 }, () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-s3-'));
    await fs.mkdir(path.join(dir, 'reports'));
    for (const n of ['a', 'b', 'c']) await fs.writeFile(path.join(dir, 'reports', `${n}.json`), sealWith('clave-nueva', `reports/${n}.json`, n));
    await fs.writeFile(path.join(dir, 'reports', 'd.json.1.2.tmp'), 'a medias');
  });
  const clean = () => fs.rm(dir, { recursive: true, force: true });

  it('primero simula; luego copia los mismos bytes y se puede repetir', async () => {
    const options = s3OptionsFromEnv(env);
    assert.equal((await copyToS3(dir, options, false)).pending.length, 3);
    assert.equal(objects.size, 0);
    assert.equal((await copyToS3(dir, options, true)).copied.length, 3);
    assert.deepEqual(objects.get('portal/reports/a.json'), await fs.readFile(path.join(dir, 'reports', 'a.json')));
    assert.equal((await create().get('reports/b.json'))?.toString(), 'b', 'la app lee lo copiado');
    const again = await copyToS3(dir, options, true);
    assert.deepEqual([again.copied.length, again.same.length], [0, 3]);
    await clean();
  });

  it('avisa de lo distinto, lo que sobra y lo que falla, sin tocar nada', async () => {
    objects.set('portal/reports/a.json', Buffer.from('otro'));
    objects.set('portal/reports/z.json', Buffer.from('sobra'));
    failing = (req) => req.method === 'PUT' && req.url!.includes('b.json');
    const r = await copyToS3(dir, s3OptionsFromEnv(env), true);
    assert.deepEqual([r.different, r.onlyInBucket, r.failed.map((f) => f.key), r.copied],
      [['reports/a.json'], ['reports/z.json'], ['reports/b.json'], ['reports/c.json']]);
    assert.equal(objects.get('portal/reports/a.json')!.toString(), 'otro');
    await clean();
  });

  it('si la carpeta no existe, el comando termina con error', async () => {
    await clean();
    // Falla antes de hablar con el bucket: spawnSync detiene también el servidor de prueba.
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/copiar-a-s3.ts', '--copiar'], {
      env: { ...process.env, ...env, UPLOADS_DIR: dir }, encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /No se pudo copiar/);
  });
});

it('el servidor guarda pedidos y fotos en S3 y los conserva al reiniciar', { timeout: 60000 }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-s3-'));
  const admin = { headers: curatorTokenHeader(TEST_ADMIN_TOKEN) };
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  let server: StartedServer | undefined;
  const send = async (key: string) => jsonFetch(`${server!.baseUrl}/api/v1/quick-reports`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'ayuda', topic: 'agua_comida', phone: '0990000000', province: 'Manabí', place: 'Junto a la iglesia',
      details: 'Secreto', photos: [`data:image/png;base64,${png}`], idempotency_key: key,
    }),
  });
  try {
    server = await startTestServer({ ...env, UPLOADS_DIR: dir });
    const sent = await send('k-1');
    assert.equal(sent.res.status, 201);
    assert.equal([...objects.keys()].filter((k) => /^portal\/(reports|photos)\//.test(k)).length, 2);
    assert.deepEqual(await fs.readdir(dir), [], 'nada queda en disco');

    failing = () => true;
    assert.equal((await send('k-2')).res.status, 503, 'no confirma lo que no se guardó');
    failing = () => false;
    assert.equal((await send('k-2')).res.status, 201, 'y se recupera solo');

    await server.stop();
    server = await startTestServer({ ...env, UPLOADS_DIR: dir });
    const list = (await jsonFetch(`${server.baseUrl}/api/v1/quick-reports`, admin)).body as any;
    assert.equal(list.count, 2);
    const photo = await fetch(`${server.baseUrl}/api/v1/quick-reports/${(sent.body as any).id}/photos/0`, admin);
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), Buffer.from(png, 'base64'));
  } finally {
    await server?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
