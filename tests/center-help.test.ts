import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { HELP_HOURS, helpExpiresAt, helpWords, isHelpCurrent } from '../src/types/centerHelp.ts';
import { MTDH_LIST_CHECKED_AT } from '../src/data/officialMtdhCenters.ts';
import { jsonFetch, sha256Hex, startTestServer, type StartedServer } from './helpers.ts';

type Any = Record<string, any>;
const tokens = { coordinator: 'coord-x', official_media: 'media-x', field_reporter: 'rep-x', center_admin: 'gestor-x' } as const;
type Role = keyof typeof tokens;
const HOUR = 3_600_000;
const GIVES = { types: ['agua', 'comida'], hours: 'Todos los días, de 9:00 a 13:00', notes: 'Lleva tu botellón. Una funda por familia.' };

describe('cuándo vence lo que se entrega', () => {
  const at = '2026-12-23T10:00:00.000Z';
  const later = (hours: number) => Date.parse(at) + hours * HOUR;

  it('confirmar una vez al día alcanza, y pasado el plazo deja de valer', () => {
    assert.ok(HELP_HOURS > 24, 'quien confirma cada día a horas distintas no puede quedarse sin salir');
    assert.equal(isHelpCurrent(at, later(HELP_HOURS - 0.1)), true);
    assert.equal(isHelpCurrent(at, later(HELP_HOURS)), false);
    assert.equal(Date.parse(helpExpiresAt(at)), later(HELP_HOURS));
  });

  it('una fecha que no se entiende no vale; un teléfono con la hora atrasada no esconde lo vigente', () => {
    assert.equal(isHelpCurrent('ayer', later(0)), false);
    assert.equal(isHelpCurrent(at, later(-2)), true);
  });

  it('dice qué se entrega como lo diría una persona, siempre en el mismo orden', () => {
    assert.equal(helpWords(['agua']), 'Agua');
    assert.equal(helpWords(['comida', 'agua']), 'Agua y comida');
    assert.equal(helpWords(['techo', 'salud', 'agua']), 'Agua, atención de salud y un lugar donde dormir');
  });
});

describe('dónde hay ayuda: lo publica el centro y vence solo', { timeout: 60000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayuda-'));
  let server: StartedServer;
  const boot = async () => {
    server = await startTestServer({
      PERSISTENCE_DIR: dir, LOPDP_HMAC_KEY: 'clave-de-prueba-ayuda',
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
  const places = async () => (await call('GET', '/api/public/centers/help')).body.places as Any[];
  const publish = (target: string, gives: unknown, role?: Role) => call('PATCH', `/api/v1/centers/${target}`, { gives }, role);
  const own = (target: string, role?: Role) => call('GET', `/api/v1/centers/${target}/help`, undefined, role);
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

  let slug = '';
  let other = '';
  before(async () => {
    await boot();
    const list = (await call('GET', '/api/public/centers')).body.centers as Any[];
    [slug, other] = [list[0].slug, list[1].slug];
    const [{ account }] = (await call('GET', '/api/v1/center-managers', undefined, 'coordinator')).body.managers;
    assert.equal((await call('PUT', `/api/v1/centers/${slug}/managers`, { account, assigned: true }, 'coordinator')).status, 200);
  });
  after(async () => {
    await server?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('un centro que solo recibe donaciones no sale como lugar para recibir ayuda', async () => {
    assert.ok((await call('GET', '/api/public/centers')).body.centers.length > 50);
    assert.deepEqual(await places(), []);
  });

  it('solo publica quien puede con ese centro', async () => {
    assert.equal((await publish(slug, GIVES)).status, 401);
    assert.equal((await publish(slug, GIVES, 'field_reporter')).status, 403);
    assert.equal((await publish(other, GIVES, 'center_admin')).status, 403);
    assert.equal((await own(slug)).status, 401);
    assert.equal((await own(slug, 'field_reporter')).status, 403);
    assert.equal((await own(other, 'center_admin')).status, 403);
    assert.equal((await own('no-existe', 'coordinator')).status, 404);
    assert.deepEqual(await places(), []);
    assert.equal((await own(slug, 'center_admin')).body.help, null);
  });

  it('pide lo necesario y no deja publicar teléfonos ni correos', async () => {
    for (const bad of [
      'agua', {}, { ...GIVES, types: [] }, { ...GIVES, types: ['oro'] }, { ...GIVES, types: ['ropa'] }, { ...GIVES, hours: ' ' }, { ...GIVES, hours: 7 },
      { ...GIVES, notes: 'Pregunta por Rosa al 099 123 4567' }, { ...GIVES, notes: 'Llama al +593-99-123-4567' }, { ...GIVES, hours: 'Llama: 0991234567' },
      { ...GIVES, notes: 'Escribe a rosa@example.org' },
    ]) {
      const res = await publish(slug, bad, 'center_admin');
      assert.equal(res.status, 422, JSON.stringify(bad));
      assert.ok(res.body.error);
    }
    assert.deepEqual(await places(), []);
  });

  it('sale en público con lo que hace falta para llegar, sin decir quién lo publicó', async () => {
    const sent = await publish(slug, { ...GIVES, types: ['comida', 'agua', 'agua'], notes: 'Lleva tu\nbotellón. Una funda por familia.' }, 'center_admin');
    assert.equal(sent.status, 200);
    const [place, ...rest] = await places();
    assert.deepEqual(rest, []);
    assert.deepEqual([place.slug, place.types, place.hours, place.notes], [slug, GIVES.types, GIVES.hours, GIVES.notes]);
    for (const field of ['name', 'province', 'canton', 'address_line', 'latitude', 'longitude', 'location_precision']) assert.ok(place[field], field);
    assert.ok(Math.abs(Date.now() - Date.parse(place.confirmed_at)) < 60_000);
    assert.equal(place.expires_at, helpExpiresAt(place.confirmed_at));
    assert.equal(/"by"|center_admin|gestor/i.test(JSON.stringify(place)), false);
    assert.deepEqual(sent.body.help, (await own(slug, 'center_admin')).body.help);
    assert.equal(sent.body.help.current, true);
  });

  it('no se mezcla con las donaciones: ni en la lista de centros ni en su fecha', async () => {
    const list = await call('GET', '/api/public/centers');
    const center = list.body.centers.find((c: Any) => c.slug === slug);
    assert.equal(JSON.stringify(list.body).includes('Lleva tu botellón'), false);
    assert.equal('gives' in center, false);
    assert.equal(center.last_confirmed_at, MTDH_LIST_CHECKED_AT);
    const { entries } = (await call('GET', '/api/v1/audit', undefined, 'coordinator')).body;
    assert.ok(entries.some((e: Any) => e.action === 'center.help_published' && e.target_id === slug));
  });

  it('un centro lleno de donaciones puede seguir entregando; uno cerrado, no', async () => {
    const status = (operational_status: string) => call('PATCH', `/api/v1/centers/${slug}`, { operational_status }, 'center_admin');
    await status('saturado');
    assert.equal((await places()).length, 1);
    await status('cerrado_temporal');
    assert.deepEqual(await places(), []);
    assert.equal((await own(slug, 'center_admin')).body.help.types.length, 2);
    await status('activo');
    assert.equal((await places()).length, 1);
  });

  it('sigue ahí al reiniciar, y si nadie lo confirma deja de salir sin perderse', async () => {
    const age = async (hours: number) => {
      await server.stop();
      const file = path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('centers'))!);
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      const [entry] = JSON.stringify(saved).match(/"confirmed_at":"[^"]+"/)!;
      fs.writeFileSync(file, JSON.stringify(saved).replaceAll(entry, `"confirmed_at":"${new Date(Date.now() - hours * HOUR).toISOString()}"`));
      await boot();
    };
    await age(HELP_HOURS - 1);
    assert.equal((await places()).length, 1);
    await age(HELP_HOURS + 1);
    assert.deepEqual(await places(), []);

    const { help } = (await own(slug, 'center_admin')).body;
    assert.deepEqual([help.current, help.types, help.hours, help.notes], [false, GIVES.types, GIVES.hours, GIVES.notes]);
    assert.equal((await publish(slug, { types: help.types, hours: help.hours, notes: help.notes }, 'center_admin')).body.help.current, true);
    assert.equal((await places()).length, 1);
  });

  it('se puede retirar, y no hay nada que retirar dos veces', async () => {
    assert.equal((await publish(slug, null, 'center_admin')).status, 200);
    assert.deepEqual(await places(), []);
    assert.equal((await own(slug, 'center_admin')).body.help, null);
    assert.equal((await publish(slug, null, 'center_admin')).status, 404);
  });

  it('si no se puede guardar, lo dice y no publica nada', async () => {
    await withoutDisk(async () => {
      assert.equal((await publish(slug, GIVES, 'center_admin')).status, 503);
    });
    assert.deepEqual(await places(), []);
  });
});
