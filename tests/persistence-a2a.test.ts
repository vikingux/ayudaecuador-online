import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jsonFetch, startTestServer, teamHeaders, type StartedServer } from './helpers.ts';

type Body = Record<string, any>;
const REPORTS = '/api/v1/a2a/reports';
const REPORT = {
  category: 'acopio',
  title: 'Centro de acopio de prueba',
  summary: 'Recibe agua y víveres para las familias afectadas.',
  province: 'Manabí',
  city: 'Manta',
  address_or_ref: 'Calle de prueba',
  source_uri: 'https://example.org/aviso-de-prueba',
  confidence: 'media',
};

/** Servidor con su propia carpeta de datos, que se puede reiniciar. */
async function setup(seed?: unknown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-persist-a2a-'));
  const file = path.join(dir, 'a2a_reports.json');
  if (seed) fs.writeFileSync(file, JSON.stringify({ version: 1, saved_at: new Date().toISOString(), data: seed }));
  const env = { PERSISTENCE_DIR: dir };
  let server: StartedServer = await startTestServer(env);
  const call = async (method: string, headers: Record<string, string>, payload?: Body) => {
    const { res, body } = await jsonFetch(`${server.baseUrl}${REPORTS}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    return { status: res.status, body: body as Body };
  };
  return {
    dir,
    send: (payload: Body = REPORT) => call('POST', {}, payload),
    list: async () => (await call('GET', teamHeaders('coordinator'))).body.reports as Body[],
    restart: async () => {
      await server.stop();
      server = await startTestServer(env);
    },
    /** Una carpeta con el nombre del archivo hace fallar el guardado, también si las pruebas corren como root. */
    breakDisk: () => {
      fs.rmSync(file, { force: true });
      fs.mkdirSync(file);
    },
    close: async () => {
      await server.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('un reporte de agente sigue en cuarentena después de reiniciar', async () => {
  const s = await setup();
  try {
    const sent = await s.send();
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    await s.restart();
    const kept = (await s.list()).find((r) => r.id === sent.body.report.id);
    assert.ok(kept, 'el reporte sigue ahí');
    assert.equal(kept.status, 'cuarentena_a2a');
    assert.equal(kept.folio, sent.body.report.folio);
    assert.equal(kept.content_sha256, sent.body.report.content_sha256);
  } finally {
    await s.close();
  }
});

test('si no se puede guardar, el reporte no se recibe', async () => {
  const s = await setup();
  try {
    s.breakDisk();
    const sent = await s.send();
    assert.equal(sent.status, 503, JSON.stringify(sent.body));
    assert.deepEqual(await s.list(), []);
  } finally {
    await s.close();
  }
});

test('lo que no se reconoce al cargar queda en una copia y no se lista', async () => {
  const s0 = await setup();
  const sent = await s0.send();
  const good = sent.body.report;
  await s0.close();
  const s = await setup([good, { ...good, id: 'a2a_raro', status: 'publicado' }]);
  try {
    const ids = (await s.list()).map((r) => r.id);
    assert.deepEqual(ids, [good.id]);
    assert.equal((await s.send()).status, 201);
    assert.equal(fs.readdirSync(s.dir).filter((f) => f.startsWith('a2a_reports.descartados-')).length, 1);
  } finally {
    await s.close();
  }
});
