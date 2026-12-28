import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { IntakeItem } from '../server/intakeStore.ts';
import { curatorTokenHeader, jsonFetch, startTestServer, TEST_ADMIN_TOKEN, type StartedServer } from './helpers.ts';

const AT = '2026-12-23T12:00:00.000Z';
const PRIVATE = 'SOLO_EQUIPO_NO_PUBLICAR';
const PREFIX = 'prueba_publica_';

function fixture(name: string, fields: Partial<IntakeItem> = {}): IntakeItem & { future_private: string } {
  return {
    id: PREFIX + name,
    code: `${PRIVATE}_${name}`,
    idempotency_key: PRIVATE,
    flow: 'centros',
    category: 'albergue',
    operational_status: 'activo',
    curation_state: 'aprobado',
    title: 'Albergue municipal',
    summary: 'Hay espacio disponible.',
    raw_text: PRIVATE,
    city: 'Manta',
    province: 'Manabí',
    address_or_ref: 'Coliseo municipal',
    latitude: -0.95,
    longitude: -80.7,
    public_contact: PRIVATE,
    operating_hours: 'Todo el día',
    items_or_capacity: '20 plazas',
    alternate_route: null,
    flyer_image_data_url: PRIVATE,
    ocr_text: PRIVATE,
    text_incomplete: false,
    noise_flag: PRIVATE,
    redacted_flags: [PRIVATE],
    sources: [{ url: 'https://example.org/fuente', label: PRIVATE, added_at: AT }],
    source_published_at: AT,
    last_confirmed_at: AT,
    ttl_hours: 48,
    verification_tier: 'oficial',
    relocation_history: [{ from_address: PRIVATE, to_address: PRIVATE, changed_at: AT }],
    possible_duplicate_of: PRIVATE,
    merged_from_ids: [PRIVATE],
    curator_note: PRIVATE,
    created_at: AT,
    updated_at: AT,
    future_private: PRIVATE,
    ...fields,
  };
}

const records = [
  fixture('albergue', {
    help_types: ['techo', 'salud'],
    sources: [
      { url: 'javascript:alert(1)', label: PRIVATE, added_at: AT },
      { url: 'file:///privado', label: PRIVATE, added_at: AT },
      { url: 'https://', label: PRIVATE, added_at: AT },
      { url: 'https://wa.me/12025550110', label: PRIVATE, added_at: AT },
      { url: 'https://wa.me/593990000000', label: PRIVATE, added_at: AT },
      { url: 'https://example.org/?contacto=prueba%40example.invalid', label: PRIVATE, added_at: AT },
      { url: 'https://example.org/?fono=%2B593+99+000+00+00', label: PRIVATE, added_at: AT },
      { url: 'https://nombre:secreto@example.org/', label: PRIVATE, added_at: AT },
      { url: 'https://example.org/fuente', label: PRIVATE, added_at: AT },
      { url: 'https://example.org/segunda', label: PRIVATE, added_at: AT },
    ],
  }),
  fixture('necesidad', { category: 'necesidad', flow: 'necesidades', operational_status: 'abierta', items_or_capacity: 'Agua' }),
  fixture('aviso', { category: 'necesidad', flow: 'necesidades', operational_status: 'abierta', items_or_capacity: null, title: 'Inundación en el sector norte' }),
  fixture('acopio', { category: 'acopio' }),
  fixture('via_cerrada', { category: 'via', flow: 'vias_alertas', operational_status: 'cerrada_total', alternate_route: 'Ruta municipal', route_ref: 'E15' }),
  fixture('via_parcial', { category: 'via', flow: 'vias_alertas', operational_status: 'paso_parcial' }),
  fixture('http', { title: 'Colegio, llamar al 099 000 00 00 o +593 99 000 00 00', address_or_ref: 'Coliseo, llamar al 0990000000 o escribir a prueba@example.invalid', sources: [{ url: 'http://example.org/fuente', label: PRIVATE, added_at: AT }] }),
  fixture('sin_enlace_web', { address_or_ref: 'Coliseo. +593 (0) 99 000 0000, +1 202 555 0110, https://ejemplo.invalid/?correo=prueba%40example.invalid', sources: [{ url: 'data:text/plain,privado', label: PRIVATE, added_at: AT }] }),
  fixture('pendiente', { curation_state: 'en_cola' }),
  fixture('por_confirmar', { curation_state: 'por_confirmar' }),
  fixture('descartado', { curation_state: 'descartado' }),
  fixture('albergue_cerrado', { operational_status: 'cerrado_temporal' }),
  fixture('acopio_saturado', { category: 'acopio', operational_status: 'saturado' }),
  fixture('necesidad_cubierta', { category: 'necesidad', flow: 'necesidades', operational_status: 'cubierta' }),
  fixture('via_habilitada', { category: 'via', flow: 'vias_alertas', operational_status: 'habilitada' }),
  fixture('alerta', { category: 'alerta', flow: 'vias_alertas', operational_status: 'vigente' }),
  fixture('alerta_cerrada', { category: 'alerta', flow: 'vias_alertas', operational_status: 'cerrada' }),
  fixture('alerta_pendiente', { category: 'alerta', flow: 'vias_alertas', operational_status: 'vigente', curation_state: 'por_confirmar' }),
  fixture('organizacion', { category: 'organizacion' }),
];

describe('registros revisados para la lista pública', () => {
  let server: StartedServer | undefined;
  let dataDir: string;
  const read = (query = '', headers: Record<string, string> = {}) =>
    jsonFetch(`${server!.baseUrl}/api/public/reviewed${query}`, { headers });

  before(async () => {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-public-reviewed-'));
    await fs.writeFile(path.join(dataDir, 'intake.json'), JSON.stringify({ version: 1, saved_at: AT, data: records }));
    server = await startTestServer({ PERSISTENCE_DIR: dataDir, PERSISTENCE_DISABLED: '', LOPDP_HMAC_KEY: '' });
  });
  after(async () => {
    await server?.stop();
    if (dataDir) await fs.rm(dataDir, { recursive: true, force: true });
  });

  it('publica solo categorías visibles, aprobadas y con estado operativo vigente', async () => {
    const { res, body } = await read();
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(body).sort(), ['generated_at', 'items']);
    assert.ok(typeof body.generated_at === 'string' && Number.isFinite(Date.parse(body.generated_at)));
    const items = body.items as Record<string, unknown>[];
    assert.ok(items.every((i) => i.curation_state === 'aprobado'));
    assert.deepEqual(items.filter((i) => String(i.id).startsWith(PREFIX)).map((i) => i.id).sort(), [
      'acopio', 'albergue', 'alerta', 'aviso', 'http', 'necesidad', 'sin_enlace_web', 'via_cerrada', 'via_parcial',
    ].map((name) => PREFIX + name).sort());
  });

  it('limita cada registro y su fuente a los campos usados por la lista ciudadana', async () => {
    const { body } = await read();
    const items = body.items as Record<string, unknown>[];
    const allowed = [
      'id', 'category', 'operational_status', 'curation_state', 'title', 'summary', 'city', 'province',
      'address_or_ref', 'latitude', 'longitude', 'exact_point', 'items_or_capacity', 'verification_tier',
      'last_confirmed_at', 'ttl_hours', 'operating_hours', 'alternate_route', 'sources', 'help_types', 'route_ref',
      'unreviewed_source',
    ].sort();
    for (const item of items) {
      assert.deepEqual(Object.keys(item).sort(), allowed);
      for (const source of item.sources as Record<string, unknown>[]) assert.deepEqual(Object.keys(source), ['url']);
    }
    assert.deepEqual(items.find((i) => i.id === PREFIX + 'albergue'), {
      id: PREFIX + 'albergue', category: 'albergue', operational_status: 'activo', curation_state: 'aprobado',
      title: 'Albergue municipal', summary: 'Hay espacio disponible.', city: 'Manta', province: 'Manabí',
      address_or_ref: 'Coliseo municipal', latitude: -0.95, longitude: -80.7, exact_point: false, items_or_capacity: '20 plazas',
      verification_tier: 'oficial', last_confirmed_at: AT, ttl_hours: 48, operating_hours: 'Todo el día',
      alternate_route: null, sources: [{ url: 'https://example.org/fuente' }], help_types: ['techo', 'salud'],
      route_ref: null, unreviewed_source: null,
    });
    assert.equal(items.find((i) => i.id === PREFIX + 'via_cerrada')?.route_ref, 'E15');
    assert.deepEqual(items.find((i) => i.id === PREFIX + 'http')?.sources, [{ url: 'http://example.org/fuente' }]);
    assert.deepEqual(items.find((i) => i.id === PREFIX + 'sin_enlace_web')?.sources, []);
    assert.ok(!JSON.stringify(body).includes(PRIVATE));
    assert.match(String(items.find((i) => i.id === PREFIX + 'http')?.address_or_ref), /^Coliseo/);
    assert.doesNotMatch(String(items.find((i) => i.id === PREFIX + 'http')?.title), /[0-9]/);
    assert.doesNotMatch(JSON.stringify(body), /0990000000|prueba@example\.invalid/);
  });

  it('omite enlaces de contacto y teléfonos internacionales en la dirección pública', async () => {
    const { body } = await read();
    const items = body.items as Record<string, unknown>[];
    const row = items.find((i) => i.id === PREFIX + 'sin_enlace_web');
    assert.match(String(row?.address_or_ref), /^Coliseo/);
    assert.doesNotMatch(JSON.stringify(items), /wa\.me|99 000 0000|202 555 0110|prueba%40|prueba@example/);
  });

  it('ignora filtros y credenciales del equipo, incluso una sesión con cookie', async () => {
    const baseline = (await read()).body;
    const login = await jsonFetch(`${server!.baseUrl}/api/v1/auth/curator-session`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TEST_ADMIN_TOKEN }),
    });
    assert.equal(login.res.status, 200);
    const cookie = login.res.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const query = '?curation_state=en_cola&include_discarded=true&province=Guayas&flow=vias_alertas&category=organizacion&operational_status=cubierta&actor_role=super_admin';
    const credentials: Record<string, string>[] = [{}, curatorTokenHeader(), curatorTokenHeader(TEST_ADMIN_TOKEN), { cookie }];
    for (const headers of credentials) {
      for (const suffix of ['', query]) {
        const { res, body } = await read(suffix, headers);
        assert.equal(res.status, 200);
        assert.deepEqual(body.items, baseline.items);
        assert.equal(res.headers.get('cache-control'), 'no-store');
      }
    }
  });

  it('conserva la bandeja original para la curación del equipo', async () => {
    const { res, body } = await jsonFetch(`${server!.baseUrl}/api/v1/intake?include_discarded=true`, {
      headers: curatorTokenHeader(TEST_ADMIN_TOKEN),
    });
    assert.equal(res.status, 200);
    assert.ok(body.counts);
    const items = body.items as Record<string, unknown>[];
    assert.equal(items.find((i) => i.id === PREFIX + 'pendiente')?.raw_text, PRIVATE);
    assert.equal(items.find((i) => i.id === PREFIX + 'descartado')?.curation_state, 'descartado');
  });
});
