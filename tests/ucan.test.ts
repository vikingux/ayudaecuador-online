import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { curatorTokenHeader, jsonFetch, startTestServer, type StartedServer } from './helpers.ts';

// Antes de cargar el almacén: estas pruebas no deben leer ni escribir la carpeta
// de datos de quien las corre (el almacén ahora persiste revocaciones y resúmenes,
// y sin esto la segunda ejecución partiría de los datos de la primera).
process.env.PERSISTENCE_DISABLED = '1';
const {
  createMeshPrincipal, importMeshBundle, issueCapabilityToken, listIssuedSummaries, listRevocations, revokeCapability, verifyCapabilityToken,
} = await import('../server/ucanMeshStore.ts');

const canonical = (v: any): string =>
  v === null || typeof v !== 'object' ? JSON.stringify(v)
    : Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
      : `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;

const node = createMeshPrincipal('otro nodo');
const key = crypto.createPrivateKey({
  key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(node.private_seed_b64url_once, 'base64url')]),
  format: 'der', type: 'pkcs8',
});
function receive(revocations: unknown[], summaries: unknown[] = []) {
  const bundle = { format: 'ayudaec-mesh-bundle/v1', exported_at: new Date().toISOString(), node_did: node.did, revocations, summaries };
  const plain = JSON.parse(JSON.stringify(bundle));
  const digest = crypto.createHash('sha256').update(canonical(plain)).digest('hex');
  return importMeshBundle({ ...plain, bundle_sha256: digest, bundle_sig: crypto.sign(null, Buffer.from(digest), key).toString('base64url') });
}
const lot = { resource_with: 'ayudaec:lot:LOT-1', ability_can: 'package/track' } as const;

describe('permisos sin conexión', () => {
  it('solo vale la cadena que empieza en este servidor', () => {
    const own = issueCapabilityToken({ ...lot, audience_did: node.did });
    assert.equal(own.verification.valid, true);
    const delegated = issueCapabilityToken({ ...lot, parent_token: own.token, issuer_private_seed_b64url: node.private_seed_b64url_once });
    assert.equal(delegated.verification.valid, true);

    const foreign = issueCapabilityToken({ ...lot, issuer_private_seed_b64url: node.private_seed_b64url_once, audience_did: node.did });
    assert.equal(foreign.verification.valid, false);
    assert.match(foreign.verification.error!, /no se reconoce a quien lo emitió/);
    assert.throws(() => issueCapabilityToken({ ...lot, parent_token: foreign.token, issuer_private_seed_b64url: node.private_seed_b64url_once }), /Token padre inválido/);
  });

  it('muchas anulaciones nuevas no hacen valer un permiso anulado', () => {
    const { token } = issueCapabilityToken(lot);
    revokeCapability(token, 'prueba', 'coordinator');
    receive([{ nnc: 'antigua', revoked_at: '2020-01-01T00:00:00Z' }]);
    for (const batch of ['a', 'b']) receive(Array.from({ length: 1500 }, (_, i) => ({ nnc: `${batch}000${i}` })));
    assert.equal(verifyCapabilityToken(token).is_revoked, true);
    assert.equal(listRevocations().some((r) => r.nnc === 'antigua'), false, 'la de un permiso ya vencido sí se olvida');
  });

  it('una anulación con datos raros se guarda con datos válidos', () => {
    receive([{ nnc: 'rara1', revoked_at: 'ayer', revoked_by_did: 'x' }, { nnc: 'rara2', revoked_at: '2999-01-01T00:00:00Z' }]);
    for (const nnc of ['rara1', 'rara2']) {
      const entry = listRevocations().find((r) => r.nnc === nnc)!;
      assert.ok(Math.abs(Date.now() - Date.parse(entry.revoked_at)) < 60_000);
      assert.equal(entry.revoked_by_did, node.did);
    }
  });

  it('de otro nodo entran solo resúmenes completos, sin campos de más y con Fase 2 tapada', () => {
    const { summary } = issueCapabilityToken(lot);
    const broken = [{ att: [{}] }, { att: [] }, { att: [{ with: 'a'.repeat(40_000), can: '*' }] }, { iss: 'x' }, { issued_at: 'ayer' }, { exp: 'nunca' }];
    assert.equal(receive([], broken.map((b, i) => ({ ...summary, nnc: `malo${i}`, ...b }))).added_summaries, 0);
    const person = [{ with: 'ayudaec:person:ANA-PEREZ', can: 'person/verify_phase2' }];
    const extra = { ...summary, nnc: 'bueno1', att: person, label: 'Ana Pérez', phase2_isolated: false, extra: 'x'.repeat(5000) };
    assert.equal(receive([], [extra]).added_summaries, 1);
    const saved = listIssuedSummaries().find((s) => s.nnc === 'bueno1')!;
    assert.deepEqual(Object.keys(saved).sort(), Object.keys(summary).sort());
    assert.equal(saved.phase2_isolated, true);
    assert.doesNotMatch(JSON.stringify(saved), /ana/i);
  });
});

describe('lo que se ve sin sesión', () => {
  let server: StartedServer;
  before(async () => { server = await startTestServer(); });
  after(async () => { await server.stop(); });

  it('ni la etiqueta, ni el caso de Fase 2, ni el motivo de una anulación', async () => {
    const post = (path: string, body: unknown) => jsonFetch(`${server.baseUrl}/api/v1/ucan/${path}`, { method: 'POST', headers: curatorTokenHeader(), body: JSON.stringify(body) });
    const { body } = await post('issue', { resource_with: 'ayudaec:person:SECRETO-1', ability_can: 'person/verify_phase2', label: 'SECRETO-2' });
    await post('revoke', { target: body.token, reason: 'SECRETO-3' });
    for (const path of ['node', 'mesh-bundle']) {
      const seen = JSON.stringify((await jsonFetch(`${server.baseUrl}/api/v1/ucan/${path}`)).body);
      assert.doesNotMatch(seen, /SECRETO/, path);
      assert.ok(seen.includes((body.summary as { nnc: string }).nnc), path);
    }
    const team = JSON.stringify((await jsonFetch(`${server.baseUrl}/api/v1/ucan/node`, { headers: curatorTokenHeader() })).body);
    for (const n of [1, 2, 3]) assert.ok(team.includes(`SECRETO-${n}`));
  });
});
