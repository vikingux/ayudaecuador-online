import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { createLiveReports, parseLiveReports, type LiveReport } from '../server/liveReports.ts';
import { readReviewed } from '../src/public/data.ts';
import { jsonFetch, startTestServer, TEST_CURATOR_TOKEN } from './helpers.ts';

const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();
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
      { summary: 'Deposita en la cuenta de ahorros 2200123456.' }, { title: 'x'.repeat(121) }, { province: 'Otra' }, { category: 'albergue' },
      { operational_status: 'vigente' }, { published_at: hace(49) }, { published_at: hace(-1) }, { published_at: 'ayer' }, { id: '../otro' }, { city: '' },
    ];
    const { reports, rejected } = parseLiveReports({ reportes: [via(), ...malos.map((m, n) => via({ id: `malo-${n}`, ...m })), null, via()] });
    assert.deepEqual(reports.map((r) => r.id), ['via-inventada']);
    assert.equal(rejected, malos.length + 2);
    assert.throws(() => parseLiveReports([]));
  });

  it('lee como mucho cada 10 minutos, y a los 5 si falló', async () => {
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
    hora += 10 * 60_000; falla = true;
    await check(); await check();
    assert.equal(pedidos, 2);
    hora += 5 * 60_000; falla = false;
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

    performIntakeAction(id, { action: 'discard', actor_role: 'coordinator' });
    assert.equal(llega({ published_at: hace(1) }), 0);
    assert.equal(buscar(id)!.curation_state, 'descartado');
  });
});
