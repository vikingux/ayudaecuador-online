import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jsonFetch, startTestServer, teamHeaders, type StartedServer } from './helpers.ts';

type Body = Record<string, any>;
const ROOT_KEY = 'clave-raiz-de-prueba-ucan-persistencia';
const PHASE2_LABEL = 'Registro protegido Fase 2 (sin datos personales)';
const COORDINATION = teamHeaders('coordinator');

/** Servidor con su propia carpeta de datos, que se puede reiniciar. Sin cifrado, para leer el archivo tal cual. */
async function setup(seed?: unknown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-persist-ucan-'));
  const file = path.join(dir, 'ucan_mesh.json');
  if (seed) fs.writeFileSync(file, JSON.stringify({ version: 1, saved_at: new Date().toISOString(), data: seed }));
  const env = { PERSISTENCE_DIR: dir, RECEIPT_SIGNING_KEY: ROOT_KEY, LOPDP_HMAC_KEY: '', LOPDP_HMAC_KEY_ANTERIOR: '' };
  let server: StartedServer = await startTestServer(env);
  const call = async (method: string, route: string, payload?: Body, headers: Record<string, string> = {}) => {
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
    principal: async () => (await call('POST', '/api/v1/ucan/principal', { label: 'Nodo de campo de prueba' })).body,
    issue: (payload: Body, headers: Record<string, string> = COORDINATION) => call('POST', '/api/v1/ucan/issue', payload, headers),
    revoke: (target: string, reason = 'Revocado en la prueba') => call('POST', '/api/v1/ucan/revoke', { target, reason }, COORDINATION),
    verify: async (token: string) => (await call('POST', '/api/v1/ucan/verify', { token })).body,
    node: async () => (await call('GET', '/api/v1/ucan/node')).body,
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

const lot = { resource_with: 'ayudaec:lot:LOT-101', ability_can: 'package/track' };

test('los permisos emitidos y las revocaciones siguen ahí después de reiniciar', async () => {
  const s = await setup();
  try {
    const field = await s.principal();
    const root = await s.issue({ ...lot, audience_did: field.did, label: 'Lote 101 para el nodo de campo' });
    assert.equal(root.status, 201, JSON.stringify(root.body));
    const delegated = await s.issue({ ...lot, parent_token: root.body.token, issuer_private_seed_b64url: field.private_seed_b64url_once }, {});
    assert.equal(delegated.status, 201, JSON.stringify(delegated.body));
    assert.equal((await s.revoke(root.body.token, 'El nodo se perdió')).status, 200);

    await s.restart();
    const node = await s.node();
    const issued = (node.recent_issued as Body[]).map((x) => x.nnc);
    assert.ok(issued.includes(root.body.summary.nnc) && issued.includes(delegated.body.summary.nnc), 'lo emitido se conserva');
    assert.equal(node.node.issued_count, 2);
    const revoked = (node.revocations as Body[]).find((r) => r.nnc === root.body.summary.nnc);
    assert.equal(revoked?.reason, 'El nodo se perdió');

    const again = await s.verify(root.body.token);
    assert.equal(again.valid, false);
    assert.equal(again.is_revoked, true, 'un token revocado sigue revocado al reiniciar');
    const child = await s.verify(delegated.body.token);
    assert.equal(child.valid, false, 'lo delegado desde un token revocado tampoco vale');
    assert.equal(child.is_revoked, true);
  } finally {
    await s.close();
  }
});

test('el archivo no guarda tokens, semillas ni la clave del nodo, y los textos van sin datos personales', async () => {
  const s = await setup();
  try {
    const field = await s.principal();
    const phase2 = await s.issue({
      resource_with: 'ayudaec:person:CASO-7',
      ability_can: 'person/verify_phase2',
      audience_did: field.did,
      label: 'Caso de Rosa Prueba, cédula 1712345678',
    });
    assert.equal(phase2.status, 201, JSON.stringify(phase2.body));
    const parcel = await s.issue({ ...lot, audience_did: field.did, label: 'Lote para ana.prueba@example.com, tel. 099 123 4567' });
    assert.equal(parcel.status, 201, JSON.stringify(parcel.body));
    const delegated = await s.issue({ ...lot, parent_token: parcel.body.token, issuer_private_seed_b64url: field.private_seed_b64url_once }, {});
    assert.equal(delegated.status, 201, JSON.stringify(delegated.body));
    assert.equal((await s.revoke(parcel.body.summary.nnc, 'Lo pidió quien llamó desde el 0987654321')).status, 200);

    const text = fs.readFileSync(s.file, 'utf8');
    const derived = crypto.createHash('sha256').update(`ayudaec:ucan:root:${ROOT_KEY}`).digest();
    const tokens = [phase2.body.token, parcel.body.token, delegated.body.token] as string[];
    const forbidden = [
      'ucan1.',
      ...tokens.flatMap((t) => t.split('.').slice(1)),
      field.private_seed_b64url_once,
      ROOT_KEY,
      derived.toString('hex'),
      derived.toString('base64url'),
      'Rosa Prueba',
      '1712345678',
      'ana.prueba@example.com',
      '099 123 4567',
      '0987654321',
    ];
    for (const piece of forbidden) assert.ok(!text.includes(piece), `el archivo no debe traer ${piece.slice(0, 24)}`);

    const saved = JSON.parse(text).data as { summaries: Body[]; revocations: Body[] };
    const bySha = new Map(saved.summaries.map((x) => [x.token_sha256, x]));
    for (const token of tokens) {
      assert.ok(bySha.has(crypto.createHash('sha256').update(token).digest('hex')), 'cada permiso queda por su huella');
    }
    assert.equal(saved.summaries.find((x) => x.nnc === phase2.body.summary.nnc)?.label, PHASE2_LABEL);
    assert.equal(saved.summaries.find((x) => x.nnc === parcel.body.summary.nnc)?.label, 'Lote para [correo] tel. [número]');
    assert.equal(saved.revocations[0].reason, 'Lo pidió quien llamó desde el [número]');
    assert.deepEqual(Object.keys(saved), ['summaries', 'revocations']);
  } finally {
    await s.close();
  }
});

test('el recurso conserva su fecha al reiniciar, y una cédula, un RUC o un teléfono en él no se guardan', async () => {
  const s = await setup();
  try {
    const dated = await s.issue({ resource_with: 'ayudaec:lot:2026-12-24-0001', ability_can: 'package/track', label: 'Lote del 24 de diciembre' });
    assert.equal(dated.status, 201, JSON.stringify(dated.body));
    const personal = [
      'ayudaec:person:1712345678',
      'ayudaec:org:1790012345001',
      'ayudaec:lot:tel-099 123 4567',
      'ayudaec:lot:+593 98 765 4321',
    ];
    for (const resource_with of personal) {
      assert.equal((await s.issue({ resource_with, ability_can: 'package/track' })).status, 201, resource_with);
    }

    const text = fs.readFileSync(s.file, 'utf8');
    for (const piece of ['1712345678', '1790012345001', '099-123-4567', '0991234567', '98-765-4321', '987654321']) {
      assert.ok(!text.includes(piece), `el archivo no debe traer ${piece}`);
    }
    await s.restart();
    const withs = ((await s.node()).recent_issued as Body[]).flatMap((x) => (x.att as Body[]).map((c) => c.with));
    assert.ok(withs.includes('ayudaec:lot:2026-12-24-0001'), `el recurso con fecha cambió: ${withs.join(', ')}`);
    for (const expected of ['ayudaec:person:[número]', 'ayudaec:org:[número]', 'ayudaec:lot:tel-[número]', 'ayudaec:lot:[número]']) {
      assert.ok(withs.includes(expected), `falta ${expected}: ${withs.join(', ')}`);
    }
  } finally {
    await s.close();
  }
});

test('si no se puede guardar, no entrega el token y la revocación sigue rigiendo', async () => {
  const s = await setup();
  try {
    const kept = await s.issue({ ...lot, label: 'Antes de que falle el disco' });
    assert.equal(kept.status, 201);
    s.breakDisk();

    const failed = await s.issue({ ...lot, label: 'No se pudo guardar' });
    assert.equal(failed.status, 503, JSON.stringify(failed.body));
    assert.equal(failed.body.token, undefined, 'sin guardar no se entrega ningún token');
    assert.equal((await s.node()).node.issued_count, 1);

    const revoked = await s.revoke(kept.body.token);
    assert.equal(revoked.status, 503, JSON.stringify(revoked.body));
    assert.match(revoked.body.error, /ya rige/);
    assert.equal((await s.verify(kept.body.token)).is_revoked, true, 'la revocación no se deshace');
  } finally {
    await s.close();
  }
});

test('lo que no se reconoce en el archivo se aparta antes de volver a guardar', async () => {
  const s = await setup({
    summaries: [{ nnc: 'n-alterado', label: 'sin el resto de los campos' }],
    revocations: [
      { nnc: 'n0a1b2c3d4e5f', revoked_at: '2026-12-20T10:00:00.000Z', reason: 'Revocado antes', actor_role: 'coordinator', revoked_by_did: 'did:key:z6MkPrueba' },
      { nnc: 'no válido', revoked_at: 'ayer' },
    ],
  });
  try {
    assert.deepEqual((await s.node()).revocations.map((r: Body) => r.nnc), ['n0a1b2c3d4e5f']);
    assert.equal((await s.issue(lot)).status, 201);
    const aside = fs.readdirSync(s.dir).filter((f) => f.startsWith('ucan_mesh.descartados-'));
    assert.equal(aside.length, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, aside[0]), 'utf8')).data.length, 2);
    const saved = JSON.parse(fs.readFileSync(s.file, 'utf8')).data;
    assert.equal(saved.revocations.length, 1);
    assert.equal(saved.summaries.length, 1);
  } finally {
    await s.close();
  }
});
