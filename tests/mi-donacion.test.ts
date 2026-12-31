import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { DONATION_STATUS_LABELS } from '../src/types/sitedeck.ts';
import { DONOR_STATUS, forgetMine, keepMine, readMine } from '../src/public/myDonations.ts';
import { jsonFetch, startTestServer, teamHeaders, type StartedServer } from './helpers.ts';

const caja = { actor_type: 'persona', category: 'agua', item_description: 'Botellones inventados', quantity: '3 cajas', origin_province: 'Pichincha', target_center_slug: 'mtdh-azuay-cuenca-sucre' };

describe('QR de una donación, sin cuenta', { timeout: 60000 }, () => {
  let server: StartedServer;
  const pedir = async (url: string, init?: RequestInit) => { const { res, body } = await jsonFetch(url, init); return { status: res.status, body: body as any }; };
  const crear = (extra = {}) => pedir(`${server.baseUrl}/api/v1/donations`, { method: 'POST', body: JSON.stringify({ ...caja, ...extra }), headers: { 'Content-Type': 'application/json' } });
  before(async () => { server = await startTestServer({ PERSISTENCE_DISABLED: '1', REDIR_API_KEY: '', REDIR_OAUTH_ACCESS_TOKEN: '' }); });
  after(() => server.stop());

  it('se crea sin nombre ni contacto', async () => {
    const { status, body } = await crear();
    assert.equal(status, 201);
    assert.equal(body.donation.donor_name, 'Anónimo');
    assert.match(body.donation.folio, /^DON-EC-\d{8}-[A-F0-9]{4}$/);
  });

  it('valida el destino elegido al consultar y otra vez justo antes de crear el folio', async () => {
    const target = caja.target_center_slug;
    const change = async (data: object) => {
      const res = await pedir(server.baseUrl + '/api/v1/centers/' + target, {
        method: 'PATCH', headers: { ...teamHeaders('coordinator'), 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      assert.equal(res.status, 200);
    };
    const matches = async (preferred_center_slug?: string) => (await pedir(server.baseUrl + '/api/v1/donations/match', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ province: 'Azuay', category: 'agua', limit: 1, preferred_center_slug }),
    })).body.matches;
    const directory = await pedir(server.baseUrl + '/api/public/centers');
    const original = directory.body.centers.find((c: { slug: string }) => c.slug === target);
    const selected = (await matches())[0].center_slug === target ? 'mtdh-azuay-paute' : target;
    assert.equal((await matches(selected))[0].center_slug, selected);
    const request = { intent: 'donar_bienes' };
    try {
      for (const operational_status of ['saturado', 'cerrado_temporal']) {
        await change({ operational_status });
        assert.notEqual((await matches(target))[0]?.center_slug, target);
        assert.equal((await crear(request)).status, 409);
        // Si se omite la intención, el servidor también la trata como una entrega de bienes.
        assert.equal((await crear()).status, 409);
      }
      await change({ operational_status: 'activo' });
      await change({ accepted_types: ['ropa'] });
      assert.equal((await crear(request)).status, 409);
    } finally {
      await change({ operational_status: original.operational_status });
      await change({ accepted_types: original.accepted_types });
    }
    assert.equal((await crear(request)).status, 201);
  });

  it('un contacto a medias se rechaza', async () => {
    assert.equal((await crear({ donor_contact: 'ana' })).status, 422);
  });

  it('quien escanea ve a dónde va, y lo escrito solo cuando llega', async () => {
    const { folio } = (await crear({ donor_public: true, donor_name: 'Grupo Inventado' })).body.donation;
    const etiqueta = async () => (await pedir(`${server.baseUrl}/api/v1/donations/${folio}/qr`)).body.donation;
    const antes = await etiqueta();
    assert.equal(antes.status, 'comprometido');
    assert.doesNotMatch(JSON.stringify(antes), /Grupo Inventado|Botellones inventados/);
    const url = `${server.baseUrl}/api/v1/donations/${folio}/confirm-qr`;
    const recibe = { method: 'POST', body: JSON.stringify({ receiver_name: 'Bodega Inventada' }) };
    assert.ok([401, 403].includes((await pedir(url, { ...recibe, headers: { 'Content-Type': 'application/json' } })).status), 'solo el centro confirma');
    assert.equal((await pedir(url, { ...recibe, headers: { 'Content-Type': 'application/json', ...teamHeaders('super_admin') } })).status, 200);
    const despues = await etiqueta();
    assert.equal(despues.status, 'recibido_en_destino');
    assert.doesNotMatch(JSON.stringify(despues), /Bodega Inventada/);
  });
});

describe('mis donaciones en el teléfono', () => {
  const guardado = new Map<string, string>();
  before(() => { (globalThis as any).localStorage = { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v) }; });
  after(() => { delete (globalThis as any).localStorage; });

  it('guarda, no repite y olvida', () => {
    const una = { folio: 'DON-EC-20261227-A1B2', what: '3 cajas, agua', center: 'Centro' };
    assert.ok(keepMine(una) && keepMine(una));
    assert.deepEqual(readMine(), [una]);
    forgetMine(una.folio);
    assert.deepEqual(readMine(), []);
    guardado.set('ayudaec-mis-donaciones-v1', '[{"folio":"<x>"}, 3, null]');
    assert.deepEqual(readMine(), []);
  });

  it('cada estado del equipo tiene su frase para quien dona', () => {
    assert.deepEqual(Object.keys(DONOR_STATUS).sort(), Object.keys(DONATION_STATUS_LABELS).sort());
  });
});
