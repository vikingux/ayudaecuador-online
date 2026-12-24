import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jsonFetch, startTestServer, teamHeaders, type StartedServer } from './helpers.ts';

type Body = Record<string, any>;
const IDEAS = '/api/v1/community/ideas';

/** Servidor con su propia carpeta de datos, que se puede reiniciar. */
async function setup(seed?: unknown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-persist-community-'));
  const file = path.join(dir, 'community_ideas.json');
  if (seed) fs.writeFileSync(file, JSON.stringify({ version: 1, saved_at: new Date().toISOString(), data: seed }));
  const env = { PERSISTENCE_DIR: dir };
  let server: StartedServer = await startTestServer(env);
  const call = async (method: string, route: string, headers: Record<string, string> = {}, payload?: Body) => {
    const { res, body } = await jsonFetch(`${server.baseUrl}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    return { status: res.status, body: body as Body };
  };
  return {
    dir,
    file,
    propose: (title: string) => call('POST', IDEAS, {}, { title, summary: 'Una propuesta con el detalle suficiente para revisarla.', category: 'mapa_gis' }),
    vote: (id: string) => call('POST', `${IDEAS}/${id}/vote`, { 'User-Agent': 'navegador-de-prueba' }),
    team: async () => (await call('GET', IDEAS, teamHeaders('coordinator'))).body.ideas as Body[],
    visitor: async () => (await call('GET', IDEAS)).body.ideas as Body[],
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

test('una idea de la comunidad y sus apoyos siguen ahí después de reiniciar', async () => {
  const s = await setup();
  try {
    const sent = await s.propose('Mapa de puntos de agua por barrio');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const before = (await s.team()).find((i) => i.id === 'road-04')!.votes;
    assert.equal((await s.vote('road-04')).status, 200);

    await s.restart();
    const ideas = await s.team();
    const kept = ideas.find((i) => i.id === sent.body.idea.id);
    assert.equal(kept?.title, 'Mapa de puntos de agua por barrio');
    assert.equal(kept?.unreviewed, true);
    assert.equal(ideas.find((i) => i.id === 'road-04')!.votes, before + 1, 'el apoyo a una idea base se conserva');
    assert.ok(!(await s.visitor()).some((i) => i.id === sent.body.idea.id), 'lo que nadie revisó sigue sin verse en público');
    assert.equal(ideas.filter((i) => i.id === 'road-01').length, 1, 'las ideas base no se repiten');
  } finally {
    await s.close();
  }
});

test('si no se puede guardar, lo dice y no cuenta la propuesta ni el apoyo', async () => {
  const s = await setup();
  try {
    const before = await s.team();
    s.breakDisk();
    const sent = await s.propose('Propuesta que no se pudo guardar');
    assert.equal(sent.status, 503, JSON.stringify(sent.body));
    assert.equal((await s.vote('road-04')).status, 503);
    const after = await s.team();
    assert.equal(after.length, before.length);
    assert.equal(after.find((i) => i.id === 'road-04')!.votes, before.find((i) => i.id === 'road-04')!.votes);
  } finally {
    await s.close();
  }
});

test('lo que no se reconoce al cargar queda en una copia y no se muestra', async () => {
  const good = { id: 'idea_buena', code: 'COM-101', title: 'Idea guardada', summary: 'Idea guardada antes de reiniciar.', category: 'accesibilidad', status: 'idea_propuesta', rationale: 'Pendiente.', author_label: 'Comunidad', votes: 2, created_at: '2026-12-23T10:00:00.000Z', unreviewed: true };
  const bad = { ...good, id: 'idea_rara', category: 'otra' };
  const s = await setup({ submitted: [good, bad, { ...good, id: 'road-01' }], seed_votes: { 'road-02': 'muchos' } });
  try {
    const ideas = await s.team();
    assert.ok(ideas.some((i) => i.id === 'idea_buena'));
    assert.ok(!ideas.some((i) => i.id === 'idea_rara'));
    assert.equal(ideas.filter((i) => i.id === 'road-01').length, 1, 'una idea base en el archivo no la reemplaza');
    assert.equal(ideas.find((i) => i.id === 'road-02')!.votes, 11, 'un apoyo que no es número no se usa');
    assert.equal((await s.propose('Otra propuesta después de cargar')).status, 201);
    const copies = fs.readdirSync(s.dir).filter((f) => f.startsWith('community_ideas.descartados-'));
    assert.equal(copies.length, 1);
  } finally {
    await s.close();
  }
});
