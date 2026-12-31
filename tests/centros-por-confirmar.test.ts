import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { ASAMBLEA_ANNOUNCED_AT, OFFICIAL_ASAMBLEA_CENTERS } from '../src/data/officialAsambleaCenters.ts';
import { MTDH_2026_PDF_URL, MTDH_LIST_CHECKED_AT, OFFICIAL_MTDH_CENTERS } from '../src/data/officialMtdhCenters.ts';
import { isCenterConfirmed, publishCenter, publishCenters } from '../src/lib/centerConfirmation.ts';
import { triageCitizenQueryByRules } from '../server/aiBudgetGate.ts';
import { computePriorityMatches } from '../server/donationsStore.ts';
import { buildCentersCsv } from '../server/flatFileFeeds.ts';
import { buildLndCentersFeed, buildOfflinePackLnd } from '../server/lndPack.ts';
import { createOfficialListCheck, linksOnlyKnownList, MTDH_PAGE_URL } from '../server/officialListCheck.ts';
import { readCenters, stateOf } from '../src/public/data.ts';
import type { PreviewCenter } from '../src/types/sitedeck.ts';
import { jsonFetch, sha256Hex, startTestServer, type StartedServer } from './helpers.ts';

type Any = Record<string, any>;
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
const center = (changes: Partial<PreviewCenter> = {}): PreviewCenter => ({ ...OFFICIAL_MTDH_CENTERS[0], last_confirmed_at: ago(1), ...changes });

describe('la confirmación de un centro vence', () => {
  it('pasa de «activo» a «por confirmar» en el instante en que se cumple el plazo', () => {
    const c = center({ last_confirmed_at: '2026-12-27T17:50:00-05:00', ttl_hours: 48 });
    const end = Date.parse('2026-12-29T17:50:00-05:00');
    assert.deepEqual([publishCenter(c, end - 1).operational_status, publishCenter(c, end - 1).confirmation_status], ['activo', 'vigente']);
    const old = publishCenter(c, end);
    assert.deepEqual([old.operational_status, old.confirmation_status], ['por_confirmar', 'por_confirmar']);
    assert.equal(old.confirmation_expires_at, new Date(end).toISOString());
    assert.equal(publishCenter(publishCenter(c, end - 1), end).operational_status, 'por_confirmar');
  });

  it('«lleno» y «cerrado» no se callan al vencer', () => {
    for (const operational_status of ['saturado', 'cerrado_temporal'] as const) {
      const c = publishCenter(center({ operational_status, last_confirmed_at: ago(90) }));
      assert.deepEqual([c.operational_status, c.confirmation_status], [operational_status, 'por_confirmar']);
    }
  });

  it('sin fecha, con una fecha rota o del futuro, está por confirmar', () => {
    for (const last_confirmed_at of ['', 'ayer', ago(-1)]) assert.equal(isCenterConfirmed(center({ last_confirmed_at })), false, last_confirmed_at);
    assert.equal(publishCenter(center({ last_confirmed_at: undefined, updates: [] })).operational_status, 'por_confirmar');
  });

  it('cada grupo dice qué se comprobó, sin insinuar que alguien confirmó en el lugar', () => {
    assert.ok(OFFICIAL_MTDH_CENTERS.every((c) => c.last_confirmed_at === MTDH_LIST_CHECKED_AT && c.confirmation_basis === 'lista_institucional'));
    assert.ok(OFFICIAL_ASAMBLEA_CENTERS.every((c) => c.last_confirmed_at === ASAMBLEA_ANNOUNCED_AT && c.confirmation_basis === 'anuncio_institucional'));
    for (const c of publishCenters([...OFFICIAL_MTDH_CENTERS, ...OFFICIAL_ASAMBLEA_CENTERS])) assert.match(c.confirmation_note!, /Falta confirmar en el lugar/);
    const [match] = computePriorityMatches({ category: 'agua' }, [center()]);
    assert.equal(match.reasons.some((r) => /^Activo|^Operativo/.test(r)), false);
  });
});

describe('ninguna salida dice «activo» si venció', () => {
  const [old] = publishCenters([center({ last_confirmed_at: ago(49) })]);

  it('CSV, .lnd y paquete sin conexión', () => {
    const [head, row] = buildCentersCsv([old]).replace('\uFEFF', '').split('\n').map((line) => line.split(','));
    assert.deepEqual(head.slice(-3), ['last_confirmed_at', 'confirmation_status', 'confirmation_basis']);
    assert.match(row.slice(-2).join(), /por_confirmar.*lista_institucional/);
    const lnd = buildLndCentersFeed([old], '');
    const pack = buildOfflinePackLnd({
      centers: [old], emergencies: [], elNinoRecords: [], factChecks: [], cutoff: '',
      volunteerStats: { total_volunteers: 0, total_activities: 0, verified_hours: 0, provinces_covered: 0 },
    });
    assert.match(lnd, /^operational_status: por_confirmar$/m);
    assert.match(lnd, /^certainty: Quarantined$/m);
    assert.match(pack, /^estado: por_confirmar$/m);
    for (const out of [row.join(), lnd, pack]) assert.equal(/\bactivo\b/i.test(out), false);
  });

  it('las sugerencias para donar', () => {
    assert.equal(computePriorityMatches({ category: 'agua' }, [center({ last_confirmed_at: ago(49) })])[0].operational_status, 'por_confirmar');
    const { answer, recommended_slugs } = triageCitizenQueryByRules('quiero donar agua', [old]);
    assert.deepEqual(recommended_slugs, [old.slug]);
    assert.match(answer, /por confirmar/);
  });

  it('en la pantalla sigue en la lista, con «Por confirmar», aunque venga de una copia guardada', () => {
    const [vencido] = readCenters({ centers: [center({ last_confirmed_at: ago(49) })] });
    assert.deepEqual(stateOf(vencido), { tone: 'warn', label: 'Por confirmar' });
    assert.match(vencido.checked!, /Falta confirmar en el lugar/);
    assert.equal(stateOf(readCenters({ centers: [center()] })[0]), undefined);
    assert.equal(stateOf(readCenters({ centers: [center({ last_confirmed_at: ago(49), operational_status: 'saturado' })] })[0])!.label, 'Lleno por ahora');
  });
});

describe('la lista del Ministerio se revisa una vez al día', () => {
  const PAGE = `<a href="${MTDH_2026_PDF_URL}"><img></a> <a href="/contacto">Contacto</a>`;
  const setup = (answers: Record<string, () => Response>, last?: string) => {
    const asked: string[] = [];
    const confirmed: string[] = [];
    let time = Date.parse('2026-12-28T12:00:00Z');
    const check = createOfficialListCheck({
      enabled: true, last, sha256: sha256Hex('la lista'), now: () => time, confirm: (at) => confirmed.push(at),
      fetch: (async (url: string, init: RequestInit) => {
        asked.push(url);
        assert.equal(init.redirect, 'error');
        assert.ok(init.signal);
        return answers[url]();
      }) as unknown as typeof fetch,
    });
    return { check, asked, confirmed, wait: (hours: number) => { time += hours * HOUR; } };
  };
  const quiet = async (step: () => Promise<void>) => {
    const { warn } = console;
    const said: string[] = [];
    console.warn = (text: string) => said.push(text);
    try { await step(); } finally { console.warn = warn; }
    return said.join();
  };

  it('si la página y el PDF siguen iguales, renueva la fecha y no vuelve a preguntar hasta el día siguiente', async () => {
    const t = setup({ [MTDH_PAGE_URL]: () => new Response(PAGE), [MTDH_2026_PDF_URL]: () => new Response('la lista') });
    await Promise.all([t.check(), t.check()]);
    assert.deepEqual(t.confirmed, ['2026-12-28T12:00:00.000Z']);
    assert.deepEqual(t.asked, [MTDH_PAGE_URL, MTDH_2026_PDF_URL]);
    t.wait(23);
    await t.check();
    assert.equal(t.confirmed.length, 1);
    t.wait(1);
    await t.check();
    assert.equal(t.confirmed.length, 2);
  });

  it('no renueva si el PDF cambió, la página falla, pesa de más o deja de enlazarlo, y reintenta en una hora', async () => {
    const pdf = () => new Response('otro contenido');
    for (const [page, reason] of [
      [() => new Response(PAGE), /el PDF cambió/],
      [() => new Response('no', { status: 503 }), /HTTP 503/],
      [() => { throw new TypeError('sin red'); }, /sin red/],
      [() => new Response('x'.repeat(2 * 1024 * 1024 + 1)), /demasiado grande/],
      [() => new Response('<p>La campaña terminó</p>'), /ya no enlaza/],
    ] as const) {
      const t = setup({ [MTDH_PAGE_URL]: page as () => Response, [MTDH_2026_PDF_URL]: pdf });
      assert.match(await quiet(t.check), reason);
      const before = t.asked.length;
      await t.check();
      assert.equal(t.asked.length, before);
      t.wait(1);
      await quiet(t.check);
      assert.ok(t.asked.length > before);
      assert.deepEqual(t.confirmed, []);
    }
  });

  it('otro PDF en la página puede ser una lista nueva: no se renueva', () => {
    assert.equal(linksOnlyKnownList(PAGE), true);
    assert.equal(linksOnlyKnownList(`${PAGE}<a href='https://www.desarrollohumano.gob.ec/wp-content/uploads/2027/01/Puntos_nuevos.pdf'>`), false);
  });

  it('después de un reinicio espera a que pasen 24 horas, y apagada no lee nada', async () => {
    const t = setup({ [MTDH_PAGE_URL]: () => new Response('') }, '2026-12-28T00:00:00Z');
    await t.check();
    assert.deepEqual(t.asked, []);
    t.wait(12);
    await quiet(t.check);
    assert.deepEqual(t.asked, [MTDH_PAGE_URL]);
    await createOfficialListCheck({ enabled: false, confirm: assert.fail, fetch: assert.fail as unknown as typeof fetch })();
  });
});

describe('los centros en el servidor', { timeout: 60_000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'por-confirmar-'));
  const token = 'coord-por-confirmar';
  const asamblea = OFFICIAL_ASAMBLEA_CENTERS[0].slug;
  let server: StartedServer;
  const get = async (url: string) => (await jsonFetch(server.baseUrl + url)).body as Any;
  const list = async (query = '') => (await get(`/api/public/centers${query}`)).centers as Any[];
  before(async () => {
    server = await startTestServer({ PERSISTENCE_DIR: dir, CURATOR_TOKENS: `coordinator:${sha256Hex(token)}` });
  });
  after(async () => {
    await server?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('el centro vencido sigue en la lista, pero no en el filtro de activos', async () => {
    const c = (await list()).find((x) => x.slug === asamblea)!;
    assert.deepEqual([c.operational_status, c.confirmation_status, c.last_confirmed_at], ['por_confirmar', 'por_confirmar', ASAMBLEA_ANNOUNCED_AT]);
    assert.equal((await list('?operational_status=activo')).some((x) => x.slug === asamblea), false);
    assert.ok((await list('?operational_status=por_confirmar')).some((x) => x.slug === asamblea));
    const { features } = await get('/api/v1/public/centers.geojson');
    const { properties } = features.find((f: Any) => f.id === asamblea);
    assert.deepEqual([properties.operational_status, properties.verification_status], ['por_confirmar', 'needs_confirmation']);
    const { items } = await get('/api/v1/federated/edge-pack/all');
    assert.equal(items.find((i: Any) => i.id === asamblea).s, 'por_confirmar');
  });

  it('decir «activo» desde el panel lo confirma, y «por_confirmar» no se puede poner a mano', async () => {
    const patch = async (operational_status: string) => {
      const { res, body } = await jsonFetch(`${server.baseUrl}/api/v1/centers/${asamblea}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ operational_status }),
      });
      return { status: res.status, body: body as Any };
    };
    assert.equal((await patch('por_confirmar')).status, 422);
    const { status, body } = await patch('activo');
    assert.equal(status, 200);
    assert.deepEqual([body.center.operational_status, body.center.confirmation_basis], ['activo', 'centro_o_equipo']);
    const c = (await list('?operational_status=activo')).find((x) => x.slug === asamblea)!;
    assert.ok(Date.now() - Date.parse(c.last_confirmed_at) < 60_000);
  });
});

describe('la revisión diaria y lo que dice el centro', () => {
  it('renueva solo al grupo del Ministerio que nadie tocó, y queda guardado para esa misma lista', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lista-'));
    process.env.PERSISTENCE_DIR = dir;
    try {
      const store = await import('../server/centersStore.ts');
      const { savedListCheck } = await import('../server/officialListCheck.ts');
      const [first, second] = OFFICIAL_MTDH_CENTERS;
      store.setCenterStatus(store.findCenter(first.slug)!, 'saturado', 'equipo');
      const told = store.findCenter(first.slug)!.last_confirmed_at;
      const checked = '2027-01-05T12:00:00.000Z';
      store.renewMinistryList(checked);
      assert.equal(store.findCenter(second.slug)!.last_confirmed_at, checked);
      assert.deepEqual([store.findCenter(first.slug)!.last_confirmed_at, store.findCenter(first.slug)!.operational_status], [told, 'saturado']);
      assert.equal(store.findCenter(OFFICIAL_ASAMBLEA_CENTERS[0].slug)!.last_confirmed_at, ASAMBLEA_ANNOUNCED_AT);
      assert.equal(savedListCheck(Date.parse(checked)), checked);
      const file = path.join(dir, 'official-list.json');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"sha256":\s*"\w+"/, `"sha256":"${createHash('sha256').update('otra').digest('hex')}"`));
      assert.equal(savedListCheck(Date.parse(checked)), null);
    } finally {
      delete process.env.PERSISTENCE_DIR;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
