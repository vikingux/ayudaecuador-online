import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { createLiveReports, parseLiveReports, type LiveReport } from '../server/liveReports.ts';
import { readReviewed } from '../src/public/data.ts';
import { jsonFetch, startTestServer, TEST_CURATOR_TOKEN } from './helpers.ts';

const AHORA = Date.now();
const hace = (horas: number) => new Date(AHORA - horas * 3_600_000).toISOString();
const via = (cambios: Record<string, unknown> = {}) => ({
  id: 'via-inventada', category: 'via', title: 'Vía cerrada: Pueblo Uno – Pueblo Dos', summary: 'No hay paso por un deslizamiento.',
  province: 'Esmeraldas', city: 'Esmeraldas', address_or_ref: null, operational_status: 'cerrada_total',
  source_name: 'El Universo', source_uri: 'https://www.eluniverso.com/nota-inventada/', published_at: hace(1), ...cambios,
});

describe('reportes en vivo', { timeout: 60000 }, () => {
  it('descarta solo el reporte que tiene algo mal', () => {
    const malos = [
      { source_uri: 'https://x.com/alguien/status/1' }, { source_uri: 'https://eluniverso.com.falso.net/' }, { source_uri: 'http://www.eluniverso.com/nota/' },
      { summary: 'Llama al 099 123 4567.' }, { summary: 'Escribe a alguien@example.com.' }, { summary: 'Mira https://example.com' },
      { summary: 'Deposita en la cuenta de ahorros 2200123456.' }, { title: 'x'.repeat(121) }, { province: 'Otra' }, { category: 'albergue' }, { category: 'organizacion' },
      { category: 'albergue', operational_status: 'activo' }, { category: 'acopio', operational_status: 'activo', address_or_ref: 'Coliseo', operating_hours: 'Llama al 0991234567' },
      { items_or_capacity: 'x'.repeat(201) },
      { operational_status: 'vigente' }, { published_at: hace(49) }, { published_at: hace(-1) }, { published_at: 'ayer' }, { id: '../otro' }, { city: '' },
    ];
    const { reports, rejected } = parseLiveReports({ reportes: [via(), ...malos.map((m, n) => via({ id: `malo-${n}`, ...m })), null, via()] });
    assert.deepEqual(reports.map((r) => r.id), ['via-inventada']);
    assert.equal(rejected, malos.length + 2);
    assert.throws(() => parseLiveReports([]));
  });

  it('lee como mucho cada 3 minutos, también si falló', async () => {
    let hora = Date.now();
    let falla = false;
    let pedidos = 0;
    const guardados: LiveReport[][] = [];
    const check = createLiveReports({
      url: 'https://example.com/r.json', now: () => hora, save: (r) => guardados.push(r),
      fetch: async () => { pedidos++; if (falla) throw new Error('sin red'); return new Response(JSON.stringify({ reportes: [via()] })); },
    });
    await Promise.all([check(), check()]);
    await check();
    assert.equal(pedidos, 1);
    hora += 3 * 60_000 - 1;
    await check();
    assert.equal(pedidos, 1);
    hora += 1; falla = true;
    await check(); await check();
    assert.equal(pedidos, 2);
    hora += 3 * 60_000 - 1; falla = false;
    await check();
    assert.equal(pedidos, 2);
    hora += 1;
    await check();
    assert.equal(pedidos, 3);
    assert.equal(guardados.length, 2);
    await createLiveReports({ url: '', save: () => assert.fail('apagado'), fetch: () => assert.fail('apagado') })();
  });

  it('el peligro sale enseguida y dice que falta revisarlo; la reapertura espera al equipo', async () => {
    const archivo = createServer((_req, res) => res.end(JSON.stringify({ reportes: [
      via(), via({ id: 'via-abierta', title: 'Vía abierta: Pueblo Tres', operational_status: 'habilitada' }),
      via({ id: 'rio-inventado', category: 'alerta', title: 'Río desbordado en Cube', city: 'Cube', operational_status: 'vigente' }),
    ] })));
    await new Promise<void>((listo) => archivo.listen(0, '127.0.0.1', listo));
    const server = await startTestServer({ LIVE_REPORTS_URL: `http://127.0.0.1:${(archivo.address() as AddressInfo).port}/` });
    const equipo = { Authorization: `Bearer ${TEST_CURATOR_TOKEN}`, 'Content-Type': 'application/json' };
    const publico = async (): Promise<any> => (await jsonFetch(`${server.baseUrl}/api/public/reviewed`)).body;
    try {
      const antes = readReviewed(await publico());
      const cerrada = antes.vias.find((v) => v.id === 'in_live_via-inventada')!;
      assert.equal(cerrada.state?.label, 'Cerrada');
      assert.equal(cerrada.point, null);
      assert.match(cerrada.facts.find(([k]) => k === 'Revisión')![1], /El Universo\. El equipo todavía no lo revisa/);
      assert.ok(antes.alertas.some((a) => a.id === 'in_live_rio-inventado'));
      assert.ok(!JSON.stringify(antes).includes('Pueblo Tres'));

      const cola = ((await jsonFetch(`${server.baseUrl}/api/v1/intake?curation_state=por_confirmar`, { headers: equipo })).body as any).items;
      assert.match(cola.find((i: any) => i.title.includes('Pueblo Tres')).curator_note, /confírmalo antes de publicarlo/);

      const accion = (id: string, action: string) => jsonFetch(`${server.baseUrl}/api/v1/intake/${id}/action`, { method: 'POST', headers: equipo, body: JSON.stringify({ action }) });
      await accion('in_live_via-inventada', 'approve');
      await accion('in_live_rio-inventado', 'discard');
      const despues = readReviewed(await publico());
      assert.deepEqual(despues.vias.find((v) => v.id === 'in_live_via-inventada')!.facts, []);
      assert.ok(!despues.alertas.some((a) => a.id === 'in_live_rio-inventado'));
    } finally {
      await server.stop();
      archivo.close();
    }
  });

  it('un pedido, un albergue y un acopio salen enseguida, con su fuente y sin revisar', async () => {
    const lugar = { operational_status: 'activo', address_or_ref: 'Coliseo inventado, calle Uno' };
    const archivo = createServer((_req, res) => res.end(JSON.stringify({ reportes: [
      via({ id: 'pedido-inventado', category: 'necesidad', operational_status: 'abierta', title: 'Se necesita agua en Pueblo Uno', items_or_capacity: 'Agua, colchones' }),
      via({ id: 'albergue-inventado', category: 'albergue', title: 'Albergue en el Coliseo inventado', ...lugar }),
      via({ id: 'acopio-inventado', category: 'acopio', title: 'Acopio en el Coliseo inventado', items_or_capacity: 'Agua y alimentos', operating_hours: '08:00 a 18:00', ...lugar }),
      via({ id: 'lleno-inventado', category: 'albergue', title: 'Albergue lleno inventado', ...lugar, operational_status: 'saturado' }),
      via({ id: 'cubierto-inventado', category: 'necesidad', title: 'Se necesita ropa en Pueblo Dos', operational_status: 'cubierta' }),
    ] })));
    await new Promise<void>((listo) => archivo.listen(0, '127.0.0.1', listo));
    const server = await startTestServer({ LIVE_REPORTS_URL: `http://127.0.0.1:${(archivo.address() as AddressInfo).port}/` });
    try {
      const datos = readReviewed((await jsonFetch(`${server.baseUrl}/api/public/reviewed`)).body as any);
      const pedido = datos.necesidades.find((n) => n.id === 'in_live_pedido-inventado')!;
      const albergue = datos.albergues.find((n) => n.id === 'in_live_albergue-inventado')!;
      const acopio = datos.centros.find((n) => n.id === 'in_live_acopio-inventado')!;
      for (const i of [pedido, albergue, acopio]) {
        assert.match(i.facts.find(([k]) => k === 'Revisión')![1], /El Universo\. El equipo todavía no lo revisa/);
        assert.equal(i.point, null);
      }
      assert.equal(pedido.title, 'Agua, colchones');
      assert.match(acopio.facts.find(([k]) => k === 'Horario')![1], /08:00 a 18:00/);
      assert.match(acopio.facts.find(([k]) => k === 'Reciben')![1], /agua y alimentos/);
      assert.ok(!/lleno-inventado|cubierto-inventado/.test(JSON.stringify(datos)));
    } finally {
      await server.stop();
      archivo.close();
    }
  });

  it('un albergue lleno o cerrado sale solo; que vuelva a recibir gente espera al equipo', async () => {
    const { importLiveReports, findIntakeItemByIdOrCode: buscar, listAllIntakeItemsRaw } = await import('../server/intakeStore.ts');
    const llega = (operational_status: string, horas: number) => importLiveReports(parseLiveReports({ reportes: [via({
      id: 'albergue-cambia', category: 'albergue', title: 'Albergue Seis', address_or_ref: 'Calle Seis', operational_status, published_at: hace(horas),
    })] }).reports);
    llega('activo', 5);
    assert.equal(buscar('in_live_albergue-cambia')!.curation_state, 'aprobado');
    llega('saturado', 4);
    assert.equal(buscar('in_live_albergue-cambia')!.operational_status, 'saturado');
    llega('activo', 3);
    assert.equal(buscar('in_live_albergue-cambia')!.operational_status, 'saturado');
    assert.equal(listAllIntakeItemsRaw().find((i) => i.id.startsWith('in_live_albergue-cambia-cambio-'))!.curation_state, 'por_confirmar');
  });

  it('en pausa solo queda en público lo que alguien aprobó, y al quitarla vuelve lo demás', async () => {
    const { importLiveReports, findIntakeItemByIdOrCode: buscar, performIntakeAction, getPublicIntakeForFeeds } = await import('../server/intakeStore.ts');
    const llegan = (ids: string[], pausa?: unknown) => {
      const { reports, paused } = parseLiveReports({ pausa, reportes: ids.map((id) => via({ id, title: `Vía ${id}` })) });
      return importLiveReports(reports, paused);
    };
    const publicos = () => getPublicIntakeForFeeds().map((i) => i.id).filter((id) => id.startsWith('in_live_pausa-'));
    llegan(['pausa-uno', 'pausa-dos']);
    performIntakeAction('in_live_pausa-uno', { action: 'approve', actor_role: 'coordinator' });
    llegan(['pausa-uno', 'pausa-dos', 'pausa-tres'], true);
    assert.deepEqual(publicos(), ['in_live_pausa-uno']);
    assert.equal(buscar('in_live_pausa-tres')!.curation_state, 'por_confirmar');
    assert.equal(llegan(['pausa-tres'], 'sí'), 0);

    llegan([], false);
    assert.deepEqual(publicos(), ['in_live_pausa-uno', 'in_live_pausa-dos', 'in_live_pausa-tres']);
  });

  it('un reporte más nuevo empeora solo, pero no mejora solo ni revive lo descartado', async () => {
    const { importLiveReports, findIntakeItemByIdOrCode: buscar, performIntakeAction, listAllIntakeItemsRaw } = await import('../server/intakeStore.ts');
    const llega = (cambios: Record<string, unknown>) => importLiveReports(parseLiveReports({ reportes: [via({ id: 'via-cambia', title: 'Vía Cuatro', ...cambios })] }).reports);
    llega({ operational_status: 'paso_parcial', published_at: hace(5) });
    llega({ operational_status: 'cerrada_total', published_at: hace(4) });
    const id = 'in_live_via-cambia';
    assert.equal(buscar(id)!.operational_status, 'cerrada_total');
    assert.equal(llega({ operational_status: 'cerrada_total', published_at: hace(4.5) }), 0);

    llega({ operational_status: 'paso_parcial', published_at: hace(3) });
    assert.equal(buscar(id)!.operational_status, 'cerrada_total');
    const espera = listAllIntakeItemsRaw().find((i) => i.id.startsWith(`${id}-cambio-`))!;
    assert.equal(espera.curation_state, 'por_confirmar');

    // El equipo aprobó un paso parcial y después llega un cierre: no se pierde, espera en la cola
    const otro = (cambios: Record<string, unknown>) => importLiveReports(parseLiveReports({ reportes: [via({ id: 'via-aprobada', title: 'Vía Cinco', ...cambios })] }).reports);
    const suId = 'in_live_via-aprobada';
    otro({ operational_status: 'paso_parcial', published_at: hace(5) });
    performIntakeAction(suId, { action: 'approve', actor_role: 'coordinator' });
    assert.equal(otro({ operational_status: 'cerrada_total', published_at: hace(2) }), 1);
    assert.equal(otro({ operational_status: 'cerrada_total', published_at: hace(2) }), 0);
    assert.equal(buscar(suId)!.operational_status, 'paso_parcial');
    const cierre = listAllIntakeItemsRaw().find((i) => i.id.startsWith(`${suId}-cambio-`))!;
    assert.equal(cierre.operational_status, 'cerrada_total');
    assert.equal(cierre.curation_state, 'por_confirmar');
    assert.match(cierre.curator_note!, /empeoró.*VIVO-VIA-APROBADA/);

    performIntakeAction(id, { action: 'discard', actor_role: 'coordinator' });
    assert.equal(llega({ published_at: hace(1) }), 0);
    assert.equal(buscar(id)!.curation_state, 'descartado');
  });

  it('no revive un aviso que un PR ya actualizó', async () => {
    const { importLiveReports, findIntakeItemByIdOrCode: buscar } = await import('../server/intakeStore.ts');
    const { EL_NINO_2026_RECORDS } = await import('../server/elNino2026Seed.ts');
    const antes = EL_NINO_2026_RECORDS.find((r) => r.id === 'v-63')!.earlier![0];
    const aviso = { category: 'alerta', operational_status: 'escalada', source_uri: antes.source_uri };
    const llega = (id: string, title: string) => importLiveReports(parseLiveReports({ reportes: [via({ ...aviso, id, title })] }).reports);
    assert.equal(llega('aviso-viejo', antes.title), 0);
    assert.equal(buscar('in_live_aviso-viejo'), null);
    assert.equal(llega('aviso-distinto', 'Otro aviso inventado de la misma nota'), 1);
  });
});
