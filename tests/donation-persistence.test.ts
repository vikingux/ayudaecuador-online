import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rename, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { curatorTokenHeader, startTestServer, TEST_ADMIN_TOKEN, type StartedServer } from './helpers.ts';

const caja = {
  actor_type: 'persona', category: 'agua', item_description: 'Botellones de prueba', quantity: '3 cajas',
  origin_province: 'Pichincha', target_center_slug: 'mtdh-azuay-cuenca-sucre',
};

test('un fallo de escritura no publica un folio, un enlace ni un cambio de estado', { timeout: 60000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ayudaec-donacion-'));
  const env = { PERSISTENCE_DIR: dir, PERSISTENCE_DISABLED: '0' };
  const archivo = join(dir, 'donations.json');
  let server: StartedServer | undefined;
  const pedir = async (ruta: string, method = 'GET', body?: object) => {
    const res = await fetch(server!.baseUrl + '/api/v1/' + ruta, {
      method, headers: { ...curatorTokenHeader(TEST_ADMIN_TOKEN), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const crear = () => pedir('donations', 'POST', caja);
  const lotes = async () => (await pedir('donations')).body.donations;
  const enlaces = async () => (await pedir('short-links?kind=donation_lot')).body.links;

  try {
    server = await startTestServer(env);
    // Una carpeta en lugar del archivo hace fallar el guardado también con permisos de administrador.
    await mkdir(archivo);
    const fallo = await crear();
    assert.equal(fallo.status, 503);
    assert.equal(fallo.body.donation, undefined);
    assert.deepEqual(await lotes(), []);
    assert.deepEqual(await enlaces(), []);
    await rmdir(archivo);

    const alta = await crear();
    assert.equal(alta.status, 201);
    const { folio, short_url } = alta.body.donation;
    const antes = await lotes();
    const avanzar = () => pedir(`donations/${folio}/status`, 'PATCH', { status: 'almacenado' });
    const auditoria = async () => (await pedir(`audit?target_id=${folio}`)).body.entries;
    const entradas = await auditoria();
    await rename(archivo, archivo + '.anterior');
    await mkdir(archivo);
    assert.equal((await avanzar()).status, 503);
    assert.deepEqual(await lotes(), antes);
    assert.deepEqual(await auditoria(), entradas);
    await rmdir(archivo);
    await rename(archivo + '.anterior', archivo);

    assert.equal((await avanzar()).status, 200);
    assert.equal((await auditoria()).length, entradas.length + 1);
    await server.stop();
    // Simular una interrupción entre el guardado del lote y el de su enlace corto.
    await rename(join(dir, 'short_links.json'), join(dir, 'short_links.anterior'));
    server = await startTestServer(env);
    const guardados = await lotes();
    assert.equal(guardados.length, 1);
    assert.equal(guardados[0].folio, folio);
    assert.equal(guardados[0].status, 'almacenado');
    assert.equal(guardados[0].history.length, 2);
    assert.equal((await enlaces()).length, 1);
    const redireccion = await fetch(server.baseUrl + short_url, { redirect: 'manual' });
    assert.ok(redireccion.headers.get('location')?.endsWith('/#lote-' + folio));
  } finally {
    await server?.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
