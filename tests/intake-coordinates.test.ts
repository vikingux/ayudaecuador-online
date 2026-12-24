import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { curatorTokenHeader, jsonFetch, startTestServer, type StartedServer } from './helpers.ts';

describe('coordenadas en la cola de curación', { timeout: 60000 }, () => {
  let server: StartedServer;
  let dir: string;
  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-intake-coords-'));
    server = await startTestServer({ PERSISTENCE_DIR: dir, LOPDP_HMAC_KEY: 'clave-de-prueba-intake' });
  });
  after(async () => {
    await server?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const post = (body: unknown) =>
    jsonFetch(`${server.baseUrl}/api/v1/intake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const action = (id: string, body: unknown) =>
    jsonFetch(`${server.baseUrl}/api/v1/intake/${id}/action`, {
      method: 'POST',
      headers: curatorTokenHeader(),
      body: JSON.stringify(body),
    });

  it('rechaza coordenadas fuera de Ecuador o incompletas', async () => {
    const outside = await post({
      raw_input: 'Acopio de prueba fuera de Ecuador', category: 'acopio',
      source_url: 'https://example.org/fuera-de-ecuador', latitude: 40, longitude: -80,
    });
    assert.equal(outside.res.status, 422);
    const half = await post({
      raw_input: 'Acopio de prueba sin longitud', category: 'acopio',
      source_url: 'https://example.org/sin-longitud', latitude: -1.05,
    });
    assert.equal(half.res.status, 422);
    const halfNull = await post({
      raw_input: 'Acopio de prueba con latitud nula', category: 'acopio',
      source_url: 'https://example.org/latitud-nula', latitude: null, longitude: -80.46,
    });
    assert.equal(halfNull.res.status, 422);
  });

  it('guarda el punto al crear y al aprobar, y sale en la lista pública', async () => {
    const created = await post({
      raw_input: 'Acopio de prueba con punto', category: 'acopio', province: 'Manabí', city: 'Portoviejo',
      address_or_ref: 'Parque de prueba', source_url: 'https://example.org/con-punto',
      latitude: -1.05, longitude: -80.46,
    });
    assert.equal(created.res.status, 201);
    const item = created.body.item as { id: string; latitude: number; longitude: number };
    assert.deepEqual([item.latitude, item.longitude], [-1.05, -80.46]);

    const approved = await action(item.id, { action: 'approve', latitude: -1.045, longitude: -80.459 });
    assert.equal(approved.res.status, 200);
    assert.equal((approved.body.item as { latitude: number }).latitude, -1.045);

    const published = await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=aprobado`);
    const found = (published.body.items as Array<{ id: string; latitude: number | null; longitude: number | null }>)
      .find((i) => i.id === item.id);
    assert.deepEqual([found?.latitude, found?.longitude], [-1.045, -80.459]);
  });

  it('edit_fields actualiza y quita el punto', async () => {
    const created = await post({
      raw_input: 'Acopio de prueba sin punto inicial', category: 'acopio', province: 'Manabí', city: 'Manta',
      address_or_ref: 'Sitio de prueba', source_url: 'https://example.org/sin-punto',
    });
    const item = created.body.item as { id: string; latitude: number | null };
    assert.equal(item.latitude, null);
    const edited = await action(item.id, { action: 'edit_fields', latitude: -0.95, longitude: -80.73 });
    assert.equal(edited.res.status, 200);
    const after = edited.body.item as { latitude: number | null; longitude: number | null };
    assert.deepEqual([after.latitude, after.longitude], [-0.95, -80.73]);

    const cleared = await action(item.id, { action: 'edit_fields', latitude: null, longitude: null });
    assert.equal(cleared.res.status, 200);
    const clearedItem = cleared.body.item as { latitude: number | null; longitude: number | null };
    assert.deepEqual([clearedItem.latitude, clearedItem.longitude], [null, null]);
  });
});
