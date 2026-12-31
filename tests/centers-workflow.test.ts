import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { jsonFetch, sha256Hex, startTestServer, type StartedServer } from './helpers.ts';

type Any = Record<string, any>;
const tokens = { coordinator: 'coord-x', official_media: 'media-x', field_reporter: 'rep-x', center_admin: 'gestor-x' } as const;
type Role = keyof typeof tokens;
const REQUEST = {
  name: 'Parroquia San José de Prueba', ruc_or_id: '1710034065', province: 'Manabí', canton: 'Manta', address_line: 'Calle 13 y Av. 24',
  latitude: -0.95, longitude: -80.72, representative_name: 'Rosa Representante', private_contact: '0991234567', lopdp_consent_accepted: true,
  documents: [{ doc_type: 'x'.repeat(5000), file_name: 'cedula-rosa.pdf', mime_type: 7, size_bytes: 1, sha256: 'a'.repeat(64) }, { doc_type: 'ruc', file_name: {}, sha256: 'b'.repeat(64) }],
  center: { entity_type: 'iglesia', operating_hours: '8:00 a 17:00', accepted_types: ['agua', 'inventado'], evidence_note: 'Nota reservada' },
};

describe('centros: solicitudes, cambios y avisos se guardan', { timeout: 60000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'centros-'));
  let server: StartedServer;
  const boot = async () => {
    server = await startTestServer({
      PERSISTENCE_DIR: dir, LOPDP_HMAC_KEY: 'clave-de-prueba-centros',
      CURATOR_TOKENS: Object.entries(tokens).map(([role, t]) => `${role}:${sha256Hex(t)}`).join(','),
    });
  };
  const call = async (method: string, url: string, body?: unknown, role?: Role) => {
    const { res, body: data } = await jsonFetch(server.baseUrl + url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(role && { Authorization: `Bearer ${tokens[role]}` }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: data as Any };
  };
  const centers = async () => (await call('GET', '/api/public/centers')).body.centers as Any[];
  /**
   * Una carpeta con el nombre del archivo hace fallar el guardado, igual en Linux que en Windows y también si las pruebas
   * corren como root. El archivo se aparta antes y vuelve después, sin cambios.
   */
  const withoutDisk = async (step: () => Promise<void>) => {
    const file = path.join(dir, 'centers.json');
    const aside = `${file}.aparte`;
    const existed = fs.existsSync(file);
    if (existed) fs.renameSync(file, aside);
    fs.mkdirSync(file);
    try {
      await step();
    } finally {
      fs.rmdirSync(file);
      if (existed) fs.renameSync(aside, file);
    }
  };

  before(boot);
  after(async () => {
    await server?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let slug = '';
  let other = '';

  it('un centro nuevo sale en público solo cuando lo aprueban, sin datos privados', async () => {
    assert.equal((await call('POST', '/api/v1/governance/entities', { ...REQUEST, latitude: 40 })).status, 422);
    const sent = await call('POST', '/api/v1/governance/entities', REQUEST);
    assert.equal(sent.status, 201);
    const { id } = sent.body.entity;
    assert.equal((await centers()).some((c) => c.name === REQUEST.name), false);

    const [queued] = (await call('GET', '/api/v1/governance/entities?status=pendiente', undefined, 'coordinator')).body.entities;
    assert.deepEqual(queued.center.accepted_types, ['agua']);
    assert.deepEqual(queued.documents.map((d: Any) => d.doc_type), ['otro']);
    assert.equal(queued.center.id_check.valid, true);
    assert.equal((await call('PATCH', `/api/v1/governance/entities/${id}/status`, { status: 'verificado' }, 'center_admin')).status, 403);
    assert.equal((await call('PATCH', `/api/v1/governance/entities/${id}/status`, { status: 'verificado', note: 'Nota interna' }, 'coordinator')).status, 200);

    const found = (await centers()).find((c) => c.name === REQUEST.name)!;
    slug = found.slug;
    assert.match(slug, /^parroquia-san-jose-de-prueba-/);
    assert.deepEqual([found.sector, found.needs], ['ciudadano', []]);
    const open = JSON.stringify([found, (await call('GET', '/api/v1/governance/entities')).body]);
    for (const secret of ['1710034065', '4065', '0991234567', 'Nota reservada', 'Rosa', 'cedula-rosa.pdf', 'Nota interna']) assert.equal(open.includes(secret), false, secret);
  });

  it('solo coordinación ve el contacto, y queda anotado', async () => {
    const [entity] = (await call('GET', '/api/v1/governance/entities', undefined, 'coordinator')).body.entities;
    const url = `/api/v1/governance/entities/${entity.id}/contact`;
    assert.equal((await call('POST', url)).status, 401);
    assert.equal((await call('POST', url, {}, 'official_media')).status, 403);
    assert.equal((await call('POST', url, {}, 'coordinator')).body.contact, REQUEST.private_contact);
    const { entries } = (await call('GET', '/api/v1/audit', undefined, 'coordinator')).body;
    assert.ok(entries.some((e: Any) => e.action === 'entity.contact_viewed' && e.target_id === entity.code));
  });

  it('un gestor solo cambia los centros que le asignaron', async () => {
    other = (await centers()).find((c) => c.slug.startsWith('mtdh-'))!.slug;
    const close = { operational_status: 'saturado' };
    assert.equal((await call('PATCH', `/api/v1/centers/${slug}`, close)).status, 401);
    assert.equal((await call('PATCH', `/api/v1/centers/${slug}`, close, 'field_reporter')).status, 403);
    assert.equal((await call('PATCH', `/api/v1/centers/${slug}`, close, 'center_admin')).status, 403);

    assert.equal((await call('GET', '/api/v1/center-managers', undefined, 'center_admin')).status, 403);
    const [{ account }] = (await call('GET', '/api/v1/center-managers', undefined, 'coordinator')).body.managers;
    assert.equal((await call('PUT', `/api/v1/centers/${slug}/managers`, { account, assigned: true }, 'center_admin')).status, 403);
    assert.equal((await call('PUT', `/api/v1/centers/${slug}/managers`, { account: 'nadie', assigned: true }, 'coordinator')).status, 404);
    assert.equal((await call('PUT', `/api/v1/centers/${slug}/managers`, { account, assigned: true }, 'coordinator')).status, 200);
    assert.deepEqual((await call('GET', '/api/v1/auth/me', undefined, 'center_admin')).body.centers, [slug]);

    assert.equal((await call('PATCH', `/api/v1/centers/${slug}`, close, 'center_admin')).status, 200);
    assert.equal((await call('PATCH', `/api/v1/centers/${other}`, close, 'center_admin')).status, 403);
  });

  it('un gestor solo ve y recibe los aportes de sus centros', async () => {
    const give = async (target: string) => (await call('POST', '/api/v1/donations', {
      donor_contact: 'a@example.org', item_description: 'Agua embotellada', quantity: '10 cajas', target_center_slug: target,
    })).body.donation.folio as string;
    const [mine, theirs] = [await give(slug), await give(other)];
    const seen = (await call('GET', '/api/v1/donations', undefined, 'center_admin')).body.donations.map((d: Any) => d.folio);
    assert.deepEqual(seen, [mine]);
    const receive = (folio: string) => call('POST', `/api/v1/donations/${folio}/confirm-qr`, { receiver_name: 'Rosa' }, 'center_admin');
    assert.equal((await receive(theirs)).status, 403);
    assert.equal((await call('PATCH', `/api/v1/donations/${theirs}/status`, { status: 'en_transito' }, 'center_admin')).status, 403);
    assert.equal((await receive(mine)).status, 200);
  });

  it('las necesidades se piden, no se repiten y se marcan como cubiertas', async () => {
    const need = { category: 'agua', item_name: 'Botellones', urgency: 'critica', quantity_needed: '20' };
    const patch = (body: unknown) => call('PATCH', `/api/v1/centers/${slug}`, body, 'center_admin');
    assert.equal((await patch({ add_needs: [{ category: 'oro', item_name: 'x' }] })).status, 422);
    await patch({ add_needs: [need] });
    const again = await patch({ add_needs: [{ ...need, item_name: 'botellones', quantity_needed: '50' }] });
    assert.deepEqual(again.body.center.needs.map((n: Any) => n.quantity_needed), ['50']);
    assert.equal((await patch({ cover_need: need })).body.center.needs[0].urgency, 'cubierta');
    assert.equal((await patch({ cover_need: need })).status, 404);
  });

  it('el encargado elige qué recibe su centro, y la portada solo trae los que piden algo', async () => {
    const patch = (body: unknown, target = slug) => call('PATCH', `/api/v1/centers/${target}`, body, 'center_admin');
    for (const bad of [[], ['oro'], 'agua']) assert.equal((await patch({ accepted_types: bad })).status, 422);
    assert.equal((await patch({ accepted_types: ['ropa'] }, other)).status, 403);
    assert.equal((await patch({ accepted_types: ['agua', 'ropa', 'ropa'] })).status, 200);
    const found = (await centers()).find((c) => c.slug === slug)!;
    assert.deepEqual([found.accepted_types, found.accepts_confirmed], [['agua', 'ropa'], true]);

    const asking = async () => (await call('GET', '/api/public/centers?needs=abiertas')).body.centers.map((c: Any) => c.slug);
    const need = { category: 'ropa', item_name: 'Botas', urgency: 'alta', quantity_needed: '30 pares' };
    assert.deepEqual(await asking(), []);
    await patch({ add_needs: [need] });
    assert.deepEqual(await asking(), [slug]);
    await patch({ cover_need: need });
    assert.deepEqual(await asking(), []);
  });

  it('un salto de línea no puede fingir otro registro en los archivos abiertos', async () => {
    const lnd = async (url: string) => (await fetch(server.baseUrl + url)).text();
    const urls = ['/api/v1/public/centers.lnd', '/api/v1/public/offline-pack.lnd'];
    const count = async () => Promise.all(urls.map(async (u) => (await lnd(u)).split('\n').filter((l) => /^@(claim|block)/.test(l)).length));
    const before = await count();
    const fake = { category: 'agua', item_name: 'Agua\n@@\n\n@claim falso\u2028public_contact: 099\u0001', quantity_needed: '1\r\n@@\n@block x', urgency: 'alta' };
    const { body } = await call('PATCH', `/api/v1/centers/${slug}`, { add_needs: [fake] }, 'center_admin');
    assert.doesNotMatch(body.center.needs[0].item_name + body.center.needs[0].quantity_needed, /[\p{Cc}\u2028]/u);
    assert.deepEqual(await count(), before);
    await call('PATCH', `/api/v1/centers/${slug}`, { cover_need: body.center.needs[0] }, 'center_admin');
  });

  it('un gestor solo lee y responde los mensajes de sus centros', async () => {
    const { token } = (await call('POST', '/api/v1/identity/session', { full_name: 'Ana Pérez', id_document: '1710034065', lopdp_consent_accepted: true })).body;
    const write = async (target_slug: string) => (await jsonFetch(`${server.baseUrl}/api/v1/messages/threads`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ target_slug, subject: 'Consulta', message: 'Necesito información' }),
    })).body as Any;
    const [mine, theirs] = [(await write(slug)).thread.id, (await write(other)).thread.id];
    const seen = async (role: Role) => (await call('GET', '/api/v1/messages/threads', undefined, role)).body.threads.map((t: Any) => t.id);
    assert.deepEqual(await seen('center_admin'), [mine]);
    assert.equal((await seen('coordinator')).length, 2);
    const reply = (id: string, role: Role) => call('POST', `/api/v1/messages/threads/${id}/reply`, { message: 'Hola' }, role);
    assert.equal((await reply(theirs, 'center_admin')).status, 403);
    assert.equal((await reply(mine, 'center_admin')).status, 200);
    assert.equal((await reply(theirs, 'coordinator')).status, 200);
    const block = (id: string) => call('PATCH', `/api/v1/messages/threads/${id}/flag`, { status: 'bloqueado' }, 'center_admin');
    assert.equal((await block(theirs)).status, 404);
    assert.equal((await block(mine)).status, 200);
  });

  it('un aviso lo publica quien puede, y al retirarlo se conserva', async () => {
    const notice = { title: 'Cierre de la vía', body: 'La vía a Montecristi está cerrada.', media_tier: 'provincial', scope_label: 'Manabí', severity: 'urgente' };
    assert.equal((await call('POST', '/api/v1/bulletins', notice, 'center_admin')).status, 403);
    const { bulletin } = (await call('POST', '/api/v1/bulletins', notice, 'official_media')).body;
    await call('POST', '/api/v1/bulletins', { ...notice, title: 'Otro aviso' }, 'official_media');
    assert.equal((await call('POST', `/api/v1/bulletins/${bulletin.id}/withdraw`, {}, 'official_media')).status, 200);
    const { bulletins } = (await call('GET', '/api/public/bulletins')).body;
    assert.deepEqual(bulletins.map((b: Any) => b.title), ['Otro aviso']);
    assert.equal('by' in bulletins[0], false);
  });

  it('todo sigue ahí al reiniciar, y suspender el centro lo quita del mapa', async () => {
    await server.stop();
    await boot();
    const kept = (await centers()).find((c) => c.slug === slug)!;
    assert.deepEqual([kept.operational_status, kept.needs[0].urgency, kept.accepted_types], ['saturado', 'cubierta', ['agua', 'ropa']]);
    assert.equal((await call('GET', '/api/public/bulletins')).body.bulletins.length, 1);
    assert.deepEqual((await call('GET', '/api/v1/auth/me', undefined, 'center_admin')).body.centers, [slug]);
    const [entity] = (await call('GET', '/api/v1/governance/entities', undefined, 'coordinator')).body.entities;
    await call('PATCH', `/api/v1/governance/entities/${entity.id}/status`, { status: 'suspendido' }, 'coordinator');
    assert.equal((await centers()).some((c) => c.slug === slug), false);

    // Con el centro suspendido, su gestor ve lo mismo que cualquiera, no recibe nada, y se le puede retirar
    assert.deepEqual((await call('GET', '/api/v1/donations', undefined, 'center_admin')).body, (await call('GET', '/api/v1/donations')).body);
    const [lot] = (await call('GET', '/api/v1/donations', undefined, 'coordinator')).body.donations.filter((d: Any) => d.target_center_slug === slug);
    assert.equal((await call('POST', `/api/v1/donations/${lot.folio}/confirm-qr`, { receiver_name: 'Rosa' }, 'center_admin')).status, 403);
    const [{ account }] = (await call('GET', '/api/v1/center-managers', undefined, 'coordinator')).body.managers;
    const manage = (target: string, assigned: boolean) => call('PUT', `/api/v1/centers/${target}/managers`, { account, assigned }, 'coordinator');
    assert.equal((await manage(slug, true)).status, 404);
    assert.equal((await manage('no-existe', false)).status, 404);
    assert.deepEqual((await manage(slug, false)).body.managers[0].centers, []);
  });

  it('un folio con texto de más no rompe el sello de la auditoría', async () => {
    const [{ folio }] = (await call('GET', '/api/v1/donations', undefined, 'coordinator')).body.donations;
    await call('PATCH', `/api/v1/donations/${folio}${'%20'.repeat(80)}/status`, { status: 'en_transito' }, 'coordinator');
    await call('PATCH', `/api/v1/donations/${folio}${'%20'.repeat(80)}/status`, { status: 'recibido_en_destino' }, 'coordinator');
    assert.equal((await call('GET', '/api/v1/audit/verify', undefined, 'coordinator')).body.valid, true);
  });

  it('si no se puede guardar, lo dice y no cambia nada', async () => {
    const before = (await centers()).find((c) => c.slug === other)!;
    await withoutDisk(async () => {
      const failed = await call('PATCH', `/api/v1/centers/${other}`, { operational_status: 'cerrado_temporal' }, 'coordinator');
      assert.equal(failed.status, 503);
    });
    const { operational_status, last_confirmed_at } = (await centers()).find((c) => c.slug === other)!;
    assert.deepEqual([operational_status, last_confirmed_at], [before.operational_status, before.last_confirmed_at]);
  });
});
