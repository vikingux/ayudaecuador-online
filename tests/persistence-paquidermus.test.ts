import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jsonFetch, sha256Hex, startTestServer, teamHeaders, type StartedServer } from './helpers.ts';

type Body = Record<string, any>;
const APPS = '/api/v1/paquidermus/apps';

/** Servidor con su propia carpeta de datos, que se puede reiniciar. */
async function setup(env: Record<string, string> = {}, seed?: unknown[], prepare?: (dir: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-persist-paquidermus-'));
  const file = path.join(dir, 'paquidermus_apps.json');
  if (seed) fs.writeFileSync(file, JSON.stringify({ version: 1, saved_at: new Date().toISOString(), data: seed }));
  prepare?.(dir);
  const fullEnv = { PERSISTENCE_DIR: dir, ...env };
  let server: StartedServer = await startTestServer(fullEnv);

  const call = async (method: string, route: string, headers: Record<string, string>, payload?: Body) => {
    const { res, body } = await jsonFetch(`${server.baseUrl}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    return { status: res.status, body: body as Body };
  };
  const admin = (method: string, route: string, payload?: Body) =>
    call(method, route, teamHeaders('super_admin'), payload);

  return {
    dir,
    file,
    admin,
    register: (name: string) => admin('POST', APPS, { name, organization: 'Prueba', role: 'contributor' }),
    list: async () => (await admin('GET', APPS)).body.apps as Body[],
    verify: async (token: string) =>
      (await call('POST', '/api/v1/paquidermus/verify-token', { Authorization: `Bearer ${token}` }, {})).status,
    restart: async () => {
      await server.stop();
      server = await startTestServer(fullEnv);
    },
    /** Una carpeta con el nombre del archivo hace fallar el guardado, también si las pruebas corren como root. */
    breakDisk: () => {
      fs.rmSync(file, { force: true });
      fs.mkdirSync(file);
    },
    fixDisk: () => fs.rmdirSync(file),
    close: async () => {
      await server.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function savedApp(token: string, overrides: Body = {}): Body {
  return {
    id: `pqapp_${sha256Hex(token).slice(0, 10)}`,
    name: 'App guardada',
    organization: 'Prueba',
    namespace: 'ayudaecuador',
    role: 'reader',
    scopes: ['read:centers'],
    token_prefix: `${token.slice(0, 18)}…`,
    token_hash: sha256Hex(token),
    status: 'active',
    created_by_role: 'super_admin',
    created_at: '2026-01-01T00:00:00.000Z',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_used_at: null,
    request_count: 0,
    notes: '',
    ...overrides,
  };
}

test('las apps y la validez de sus claves sobreviven a un reinicio', { timeout: 60000 }, async () => {
  const s = await setup();
  try {
    const kept = await s.register('App vigente');
    const rotated = await s.register('App con clave cambiada');
    const revoked = await s.register('App revocada');
    for (const r of [kept, rotated, revoked]) assert.equal(r.status, 201, JSON.stringify(r.body));

    const newKey = await s.admin('POST', `${APPS}/${rotated.body.app.id}/rotate`, {});
    assert.equal(newKey.status, 200);
    assert.equal((await s.admin('POST', `${APPS}/${revoked.body.app.id}/revoke`, {})).status, 200);
    assert.equal(await s.verify(kept.body.plaintext_token), 200);

    const raw = fs.readFileSync(s.file, 'utf8');
    for (const r of [kept, rotated, revoked, newKey]) {
      assert.ok(!raw.includes(r.body.plaintext_token), 'la clave nunca se guarda en claro');
    }
    assert.ok(raw.includes(sha256Hex(kept.body.plaintext_token)));

    await s.restart();

    const apps = await s.list();
    assert.deepEqual(apps.map((a) => a.name), ['App revocada', 'App con clave cambiada', 'App vigente']);
    assert.ok(apps.every((a) => !('token_hash' in a)), 'la API no devuelve la huella');
    const after = apps[2];
    for (const field of ['id', 'role', 'scopes', 'expires_at', 'token_prefix']) {
      assert.deepEqual(after[field], kept.body.app[field], field);
    }
    assert.equal(after.request_count, 1, 'el primer uso se conserva');
    assert.ok(after.last_used_at);
    assert.equal(apps[0].status, 'revoked');

    assert.equal(await s.verify(kept.body.plaintext_token), 200);
    assert.equal(await s.verify(newKey.body.plaintext_token), 200);
    assert.equal(await s.verify(rotated.body.plaintext_token), 401, 'clave reemplazada');
    assert.equal(await s.verify(revoked.body.plaintext_token), 401, 'clave revocada');
  } finally {
    await s.close();
  }
});

test('un alta o un cambio de clave que no se guardó queda sin efecto', { timeout: 60000 }, async () => {
  const s = await setup();
  try {
    const app = await s.register('App previa');
    s.breakDisk();

    const failed = await s.register('App sin guardar');
    assert.equal(failed.status, 503, JSON.stringify(failed.body));
    assert.ok(!('plaintext_token' in failed.body));
    assert.deepEqual((await s.list()).map((a) => a.name), ['App previa']);

    const rotate = await s.admin('POST', `${APPS}/${app.body.app.id}/rotate`, {});
    assert.equal(rotate.status, 503);
    assert.ok(!('plaintext_token' in rotate.body));
    assert.equal((await s.list())[0].token_prefix, app.body.app.token_prefix);
    assert.equal(await s.verify(app.body.plaintext_token), 200, 'la clave anterior sigue sirviendo aunque no se guarde su uso');
  } finally {
    await s.close();
  }
});

test('una revocación que no se guardó corta el acceso y se puede reintentar', { timeout: 60000 }, async () => {
  const s = await setup();
  try {
    const app = await s.register('App por revocar');
    const revoke = () => s.admin('POST', `${APPS}/${app.body.app.id}/revoke`, {});
    s.breakDisk();

    const failed = await revoke();
    assert.equal(failed.status, 503, JSON.stringify(failed.body));
    assert.match(String(failed.body.error), /otra vez/);
    assert.equal(await s.verify(app.body.plaintext_token), 401);

    s.fixDisk();
    assert.equal((await revoke()).status, 200);
    await s.restart();
    assert.equal((await s.list())[0].status, 'revoked');
    assert.equal(await s.verify(app.body.plaintext_token), 401);
  } finally {
    await s.close();
  }
});

test('al arrancar, un registro dañado o vencido no concede acceso', { timeout: 60000 }, async () => {
  const key = (n: string) => `pq_aec_live_${n}`;
  const broken: Record<string, Body> = {
    estado: { status: 'activa' },
    rol: { role: 'root' },
    permiso: { scopes: ['read:centers', 'todo'] },
    'sin-permisos': { scopes: [] },
    vencimiento: { expires_at: 'nunca' },
    huella: { token_hash: 'abc' },
    alta: { created_at: 'ayer en la noche' },
    'ultimo-uso': { last_used_at: 'hace poco' },
    contador: { request_count: -1 },
    'contador-texto': { request_count: '3' },
  };
  const s = await setup({}, [
    ...Object.entries(broken).map(([n, o]) => savedApp(key(n), o)),
    null,
    'texto',
    savedApp(key('vencida'), { name: 'Vencida', expires_at: '2026-02-01T00:00:00.000Z' }),
    savedApp(key('valida'), { name: 'Válida' }),
  ]);
  try {
    assert.deepEqual((await s.list()).map((a) => a.name), ['Vencida', 'Válida']);
    assert.equal(await s.verify(key('valida')), 200);
    assert.equal(await s.verify(key('vencida')), 401);
    for (const n of Object.keys(broken)) assert.equal(await s.verify(key(n)), 401, n);
  } finally {
    await s.close();
  }
});

test('ninguna app creada con la propia API se pierde al reiniciar', { timeout: 60000 }, async () => {
  const s = await setup();
  try {
    const odd: Body[] = [
      { expiry_days: 'nunca' }, { expiry_days: 0.5 }, { expiry_days: 99999 }, { expiry_days: -3 },
      { scopes: [] }, { scopes: ['inventado'] }, { scopes: ['read:lnd', 'read:lnd', 7, null] },
      { role: 'root' }, { role: 9 }, { namespace: '¡¡¡' }, { namespace: '' }, { organization: '   ' },
      { name: 'Ñandú 🚑'.repeat(40) }, { notes: 'ayer en la noche\n'.repeat(60) }, { notes: 5 },
    ];
    // Nombres repetidos a propósito: son apps distintas.
    for (const extra of [...odd, ...odd]) {
      const { status, body } = await s.admin('POST', APPS, { name: 'Misma app', organization: 'Prueba', ...extra });
      assert.equal(status, 201, JSON.stringify(body));
    }
    const [first, second] = await s.list();
    assert.equal((await s.admin('POST', `${APPS}/${first.id}/rotate`, {})).status, 200);
    assert.equal((await s.admin('POST', `${APPS}/${second.id}/revoke`, {})).status, 200);
    const before = await s.list();
    assert.equal(before.length, odd.length * 2);

    await s.restart();
    assert.deepEqual(await s.list(), before);
    assert.deepEqual(fs.readdirSync(s.dir).filter((f) => f.includes('descartados')), []);
  } finally {
    await s.close();
  }
});

test('lo que no se reconoce queda en una copia antes de volver a guardar', { timeout: 60000 }, async () => {
  const strange = savedApp('pq_aec_live_rara', { status: 'en pausa', notes: 'dato que hay que poder recuperar' });
  const s = await setup({}, [savedApp('pq_aec_live_buena'), strange]);
  const copies = () => fs.readdirSync(s.dir).filter((f) => f.startsWith('paquidermus_apps.descartados-'));
  try {
    assert.equal(copies().length, 1);
    const copy = path.join(s.dir, copies()[0]);
    assert.deepEqual(JSON.parse(fs.readFileSync(copy, 'utf8')).data, [strange]);
    // Node no expone los bits POSIX de forma fiable en Windows; NTFS usa ACL.
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
    }

    await s.restart();
    assert.equal(copies().length, 1, 'reiniciar no repite la copia');

    assert.equal((await s.register('App nueva')).status, 201);
    assert.ok(!fs.readFileSync(s.file, 'utf8').includes('en pausa'));
    await s.restart();
    assert.equal((await s.list()).length, 2);
    assert.deepEqual(JSON.parse(fs.readFileSync(copy, 'utf8')).data, [strange], 'la copia sigue ahí');
  } finally {
    await s.close();
  }
});

test('si no se puede guardar la copia, no se escribe encima del original', { timeout: 60000 }, async () => {
  const strange = savedApp('pq_aec_live_rara', { status: 'en pausa' });
  const rows = [savedApp('pq_aec_live_buena'), strange];
  const print = sha256Hex(JSON.stringify([strange])).slice(0, 12);
  const s = await setup({}, rows, (dir) => fs.mkdirSync(path.join(dir, `paquidermus_apps.descartados-${print}.json`)));
  try {
    const good = `${APPS}/${rows[0].id}`;
    assert.equal((await s.register('App nueva')).status, 503);
    assert.equal((await s.admin('POST', `${good}/rotate`, {})).status, 503);
    assert.equal(await s.verify('pq_aec_live_buena'), 200, 'la clave anterior sigue sirviendo');
    assert.equal((await s.admin('POST', `${good}/revoke`, {})).status, 503);
    assert.equal(await s.verify('pq_aec_live_buena'), 401, 'la revocación corta el acceso aunque no se guarde');
    assert.deepEqual(JSON.parse(fs.readFileSync(s.file, 'utf8')).data, rows);

    fs.rmdirSync(path.join(s.dir, `paquidermus_apps.descartados-${print}.json`));
    assert.equal((await s.register('App nueva')).status, 201);
    assert.equal((await s.list()).length, 2);
  } finally {
    await s.close();
  }
});

test('un campo ajeno en el archivo no se muestra ni se vuelve a guardar', { timeout: 60000 }, async () => {
  const s = await setup({}, [savedApp('pq_aec_live_buena', { token: 'secreto-ajeno', otro: { a: 1 } })]);
  try {
    const listed = await s.admin('GET', APPS);
    assert.equal(listed.body.apps.length, 1);
    assert.ok(!JSON.stringify(listed.body).includes('secreto-ajeno'));
    assert.ok(!('otro' in listed.body.apps[0]));
    assert.equal(await s.verify('pq_aec_live_buena'), 200);

    assert.equal((await s.register('App nueva')).status, 201);
    const saved = fs.readFileSync(s.file, 'utf8');
    assert.ok(!saved.includes('secreto-ajeno') && !saved.includes('otro'));
    assert.equal(JSON.parse(saved).data.length, 2);
  } finally {
    await s.close();
  }
});

test('si se repite un id, vale el primero y el otro queda en la copia', { timeout: 60000 }, async () => {
  const first = savedApp('pq_aec_live_uno', { name: 'Primera' });
  const second = savedApp('pq_aec_live_dos', { id: first.id, name: 'Segunda' });
  const s = await setup({}, [first, second]);
  try {
    assert.deepEqual((await s.list()).map((a) => a.name), ['Primera']);
    assert.equal(await s.verify('pq_aec_live_dos'), 401);
    const copy = fs.readdirSync(s.dir).find((f) => f.startsWith('paquidermus_apps.descartados-'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.dir, copy!), 'utf8')).data, [second]);
  } finally {
    await s.close();
  }
});

test('con LOPDP_HMAC_KEY, las apps y la copia quedan cifradas y se vuelven a leer', { timeout: 60000 }, async () => {
  const strange = savedApp('pq_aec_live_rara', { status: 'en pausa', name: 'Nombre reconocible' });
  const s = await setup({ LOPDP_HMAC_KEY: 'clave-de-prueba-'.repeat(3), SEAL_DELAY_MS: '0' }, [strange]);
  try {
    const app = await s.register('App cifrada');
    assert.equal(app.status, 201);
    const files = fs.readdirSync(s.dir).filter((f) => f.startsWith('paquidermus_apps'));
    assert.equal(files.length, 2, files.join(', '));
    for (const f of files) {
      const raw = fs.readFileSync(path.join(s.dir, f), 'latin1');
      assert.ok(raw.startsWith('AYC1') && !raw.includes('App cifrada') && !raw.includes('Nombre reconocible'), f);
    }
    await s.restart();
    assert.equal(await s.verify(app.body.plaintext_token), 200);
  } finally {
    await s.close();
  }
});

test('si falla el guardado del uso, se reintenta a los pocos segundos', { timeout: 60000 }, async () => {
  const s = await setup();
  try {
    const app = await s.register('App en uso');
    s.breakDisk();
    assert.equal(await s.verify(app.body.plaintext_token), 200);
    s.fixDisk();
    await new Promise((resolve) => setTimeout(resolve, 5_200));
    assert.equal(await s.verify(app.body.plaintext_token), 200);
    assert.equal(JSON.parse(fs.readFileSync(s.file, 'utf8')).data[0].request_count, 2);
  } finally {
    await s.close();
  }
});

test('el uso repetido no escribe en disco en cada petición', { timeout: 60000 }, async () => {
  const s = await setup();
  try {
    const app = await s.register('App con mucho uso');
    assert.equal(await s.verify(app.body.plaintext_token), 200);
    const first = fs.readFileSync(s.file, 'utf8');
    assert.equal(JSON.parse(first).data[0].request_count, 1);

    for (let i = 0; i < 5; i += 1) assert.equal(await s.verify(app.body.plaintext_token), 200);
    assert.equal(fs.readFileSync(s.file, 'utf8'), first);
    assert.equal((await s.list())[0].request_count, 6);

    // Cualquier otro cambio guarda también lo acumulado.
    await s.register('Otra app');
    const saved = JSON.parse(fs.readFileSync(s.file, 'utf8')).data as Body[];
    assert.equal(saved.find((a) => a.id === app.body.app.id)?.request_count, 6);
  } finally {
    await s.close();
  }
});

test('con la persistencia desactivada se registra sin escribir archivos', { timeout: 60000 }, async () => {
  const s = await setup({ PERSISTENCE_DISABLED: '1' });
  try {
    const app = await s.register('App en memoria');
    assert.equal(app.status, 201);
    assert.equal(await s.verify(app.body.plaintext_token), 200);
    assert.deepEqual(fs.readdirSync(s.dir), []);
  } finally {
    await s.close();
  }
});
