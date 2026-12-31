import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startTestServer, teamHeaders, type StartedServer } from './helpers.ts';

test('reintentar un alta conserva el folio, incluso en paralelo y después de reiniciar', { timeout: 60000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ayudaec-alta-'));
  const file = join(dir, 'saldos.json');
  const env = { PERSISTENCE_DIR: dir, PERSISTENCE_DISABLED: '0', DONATION_BALANCES_FILE: file };
  const caja = {
    actor_type: 'persona', category: 'agua', item_description: 'Agua de prueba', quantity: '2 cajas',
    origin_province: 'Pichincha', target_center_slug: 'mtdh-azuay-cuenca-sucre',
  };
  const key = randomUUID();
  let server: StartedServer | undefined;
  const alta = async (clave?: string, cambios = {}) => {
    const res = await fetch(server!.baseUrl + '/api/v1/donations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(clave && { 'Idempotency-Key': clave }) },
      body: JSON.stringify({ ...caja, ...cambios }),
    });
    return { status: res.status, body: await res.json() };
  };
  const listar = async () => {
    const res = await fetch(server!.baseUrl + '/api/v1/donations', { headers: teamHeaders('coordinator') });
    assert.equal(res.status, 200);
    return (await res.json()).donations;
  };
  try {
    await writeFile(file, '[]');
    server = await startTestServer(env);
    const dos = await Promise.all([alta(key), alta(key)]);
    assert.deepEqual(dos.map(r => r.status).sort(), [200, 201]);
    const folio = dos[0].body.donation.folio;
    assert.equal(dos[1].body.donation.folio, folio);
    assert.equal((await listar()).length, 1);
    assert.equal(dos.find(r => r.status === 200)?.body.deduplicated, true);
    assert.ok(!JSON.stringify(dos).includes(key));
    assert.ok(!('creation' in dos[0].body.donation));
    assert.ok(!('creation' in (await listar())[0]));

    const conflicto = await alta(key, { quantity: '4 cajas' });
    assert.equal(conflicto.status, 409);
    assert.equal(conflicto.body.donation, undefined);
    assert.equal((await alta('x'.repeat(200))).status, 422);
    assert.equal((await listar()).length, 1);

    await server.stop();
    server = await startTestServer(env);
    // Un reintento recupera el compromiso ya hecho incluso si ahora falta el saldo de la bodega.
    await rm(file);
    const repetido = await alta(key);
    assert.equal(repetido.status, 200);
    assert.equal(repetido.body.donation.folio, folio);
    assert.equal((await alta(randomUUID())).status, 503);
    await writeFile(file, '[]');
    const otra = await alta(randomUUID());
    assert.equal(otra.status, 201);
    assert.notEqual(otra.body.donation.folio, folio);
    // Clientes anteriores sin clave pueden registrar dos cajas idénticas.
    assert.equal((await alta()).status, 201);
    assert.equal((await alta()).status, 201);
    assert.equal((await listar()).length, 4);
  } finally {
    await server?.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
