import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';
import { getEntityTypeDef } from '../server/ontologyRegistry.ts';
import { TEST_CURATOR_TOKEN, curatorTokenHeader, jsonFetch, startTestServer } from './helpers.ts';

const intake = async (base: string) => (await jsonFetch(`${base}/api/v1/intake`, { headers: curatorTokenHeader(TEST_CURATOR_TOKEN) })).body.items as any[];

describe('datos base de vías, alertas y lugares', { timeout: 60000 }, () => {
  it('cada registro tiene id único, fuente que se puede abrir, fecha y un estado que existe', () => {
    assert.equal(new Set(EL_NINO_2026_RECORDS.map((r) => r.id)).size, EL_NINO_2026_RECORDS.length);
    for (const r of EL_NINO_2026_RECORDS) {
      assert.match(r.source_uri, /^https:\/\//, r.id);
      assert.ok(Number.isFinite(Date.parse(r.published_at)), r.id);
      if (r.operational_status) assert.ok(getEntityTypeDef(r.category)?.states.some((s) => s.id === r.operational_status), r.id);
      for (const old of r.earlier ?? []) assert.ok(Date.parse(old.published_at) < Date.parse(r.published_at), r.id);
    }
  });

  it('una actualización llega a lo ya guardado, conserva la fuente anterior y respeta lo que editó el equipo', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-'));
    const file = path.join(dir, 'intake.json');
    let server = await startTestServer({ PERSISTENCE_DIR: dir, UPLOADS_DIR: path.join(dir, 'u') });
    try {
      const now = await intake(server.baseUrl);
      await server.stop();
      const old = { created_at: '2026-12-22T06:00:00-05:00', updated_at: '2026-12-22T06:00:00-05:00', title: 'Versión vieja' };
      const data = now.filter((i) => ['in_seed_v-03', 'in_seed_v-05'].includes(i.id)).map((i) => ({ ...i, ...old }));
      data.find((i) => i.id === 'in_seed_v-05').updated_at = '2026-12-22T07:00:00-05:00';
      await fs.writeFile(file, JSON.stringify({ version: 1, saved_at: old.created_at, data }));
      server = await startTestServer({ PERSISTENCE_DIR: dir, UPLOADS_DIR: path.join(dir, 'u') });
      const after = await intake(server.baseUrl);
      const road = after.find((i) => i.id === 'in_seed_v-03');
      assert.match(road.title, /km 82 y 83/);
      assert.equal(road.sources.length, 5);
      assert.equal(after.find((i) => i.id === 'in_seed_v-05').title, 'Versión vieja');
      assert.equal(after.length, now.length);
    } finally {
      await server.stop();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
