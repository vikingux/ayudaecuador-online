import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { curatorTokenHeader, jsonFetch, startTestServer, TEST_ADMIN_TOKEN, type StartedServer } from './helpers.ts';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const admin = curatorTokenHeader(TEST_ADMIN_TOKEN);
const CENTER = 'mtdh-azuay-cuenca-sucre';
const donation = { donor_contact: 'ana@example.org', item_description: 'Agua embotellada', quantity: '10 cajas', target_center_slug: CENTER };

const caller = (server: () => StartedServer) =>
  async (method: string, route: string, body?: unknown, headers: Record<string, string> = {}) =>
    jsonFetch(server().baseUrl + route, { method, headers: { ...JSON_TYPE, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

describe('los almacenes se cifran en disco', { timeout: 120000 }, () => {
  let server: StartedServer;
  let dir: string;
  const call = caller(() => server);
  const start = async (key: string, previous = '', delay = '0') => {
    await server?.stop();
    server = await startTestServer({ PERSISTENCE_DIR: dir, LOPDP_HMAC_KEY: key, LOPDP_HMAC_KEY_ANTERIOR: previous, SEAL_DELAY_MS: delay });
  };
  const disk = () => fs.readFileSync(path.join(dir, 'donations.json'));
  const donate = async () => assert.equal((await call('POST', '/api/v1/donations', donation)).res.status, 201);
  const count = async () => (await call('GET', '/api/v1/donations', undefined, admin)).body.count;

  before(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-datos-')); });
  after(async () => {
    await server?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('recién arrancado no cifra, para poder volver a la versión anterior', async () => {
    await start('clave-uno', '', '600000');
    await donate();
    assert.equal(JSON.parse(disk().toString()).version, 1);
  });

  it('después cifra lo que ya estaba y lo nuevo, y lo sigue leyendo', async () => {
    await start('clave-uno');
    for (let i = 0; i < 40 && disk().subarray(0, 4).toString() !== 'AYC1'; i += 1) await new Promise((r) => setTimeout(r, 50));
    assert.equal(disk().subarray(0, 4).toString(), 'AYC1', 'cifra lo antiguo sin esperar a que cambie');
    await donate();
    assert.equal(disk().subarray(0, 4).toString(), 'AYC1');
    assert.equal(disk().includes('Agua embotellada'), false);
    await start('clave-dos', 'clave-uno');
    assert.equal(await count(), 2);
  });

  it('con otra clave aparta el archivo intacto, y se recupera al corregirla', async () => {
    const original = disk();
    await start('clave-equivocada');
    assert.equal(await count(), 0);
    const kept = fs.readdirSync(dir).find((f) => f.startsWith('donations.json.otra-clave-'));
    assert.ok(kept);
    assert.deepEqual(fs.readFileSync(path.join(dir, kept)), original);
    await server.stop();
    fs.renameSync(path.join(dir, kept), path.join(dir, 'donations.json'));
    await start('clave-dos', 'clave-uno');
    assert.equal(await count(), 2);
  });
});

describe('consentimiento, votos e IA', { timeout: 60000 }, () => {
  let server: StartedServer;
  let dir: string;
  const call = caller(() => server);
  const log = () => path.join(dir, 'gemini.jsonl');

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-permiso-'));
    server = await startTestServer({
      PERSISTENCE_DIR: dir, NODE_OPTIONS: '--import=./tests/fixtures/pet-ai.mjs', PET_AI_LOG: log(), GEMINI_API_KEY: 'prueba-local',
    });
  });
  after(async () => {
    await server.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('guarda constancia de quien aceptó, sin publicarla ni rechazar a quien no la trae', async () => {
    const sent = await call('POST', '/api/v1/donations', { ...donation, lopdp_consent_accepted: true });
    await call('POST', '/api/v1/donations', donation);
    assert.equal(JSON.stringify(sent.body).includes('consent'), false);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'donations.json'), 'utf8')).data;
    const consents = (saved.lots as { consent?: { version: string } }[]).map((l) => l.consent?.version);
    assert.deepEqual(consents, [undefined, 'lopdp-ec-2026.3']);
  });

  it('un navegador apoya una idea una sola vez', async () => {
    const vote = (browser: string) => call('POST', '/api/v1/community/ideas/road-01/vote', {}, { 'User-Agent': browser });
    assert.equal((await vote('uno')).res.status, 200);
    assert.equal((await vote('uno')).res.status, 409);
    const statuses = [];
    for (const b of ['dos', 'tres', 'cuatro', 'cinco', 'seis']) statuses.push((await vote(b)).res.status);
    assert.deepEqual(statuses, [200, 200, 200, 200, 409]);
  });

  it('la cédula y los teléfonos no salen hacia Google', async () => {
    await call('POST', '/api/ai/triage-entity', {
      name: 'Fundación Prueba', ruc_or_id: '1710034065', province: 'Pichincha', address_line: 'Calle 123',
      latitude: -0.180653123456, longitude: -78.467834123456,
      evidence_text: 'Mi cédula es 171003406-5, RUC 1710034065001 y mi celular +593 99 123 4567.',
    }, admin);
    const wire = fs.readFileSync(log(), 'utf8');
    assert.match(wire, /Fundación Prueba/);
    assert.match(wire, /número válido/);
    assert.match(wire, /-0\.1807/);
    assert.doesNotMatch(wire.replace(/[\s-]/g, ''), /1710034065|991234567/);
  });
});
