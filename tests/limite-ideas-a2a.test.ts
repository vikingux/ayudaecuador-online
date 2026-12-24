import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { jsonFetch, startTestServer, teamHeaders, type StartedServer } from './helpers.ts';

type Body = Record<string, any>;
const IDEAS = '/api/v1/community/ideas';
const VOTE = `${IDEAS}/road-01/vote`;
const REPORTS = '/api/v1/a2a/reports';
const LIMITE = { ideas: 10, votos: 30, a2a: 20 };
const AVISO = 'Límite temporal de solicitudes alcanzado. Intenta nuevamente en un minuto.';

let server: StartedServer;
let persona = 0;

/**
 * Cada prueba es una persona distinta (otra dirección detrás del proxy), así que no comparten cupo.
 * Las peticiones salen seguidas: el límite se alcanza dentro del mismo minuto, sin esperar el reloj.
 */
function alguien() {
  persona += 1;
  const ip = `10.20.0.${persona}`;
  const call = async (method: string, route: string, payload?: Body, headers: Record<string, string> = {}) => {
    const { res, body } = await jsonFetch(`${server.baseUrl}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...headers },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    return { status: res.status, retry: res.headers.get('retry-after'), body: body as Body };
  };
  let n = 0;
  return {
    proponer: (title = `Propuesta de prueba ${ip} número ${++n}`) =>
      call('POST', IDEAS, { title, summary: 'Una propuesta con el detalle suficiente para revisarla.', category: 'mapa_gis' }),
    apoyar: () => call('POST', VOTE, undefined, { 'User-Agent': `navegador-${ip}-${++n}` }),
    reportar: () =>
      call('POST', REPORTS, {
        category: 'acopio',
        title: 'Centro de acopio de prueba',
        summary: 'Recibe agua y víveres para las familias afectadas.',
        province: 'Manabí',
        city: 'Manta',
        source_uri: `https://example.org/aviso-de-prueba-${persona}-${++n}`,
      }),
    leer: (route: string) => call('GET', route),
  };
}

function bloqueado(r: { status: number; retry: string | null; body: Body }, que: string) {
  assert.equal(r.status, 429, `${que} debía pasar el límite`);
  assert.equal(r.retry, '60', `${que}: falta Retry-After`);
  assert.equal(r.body.error, AVISO);
}

describe('Límite propio de ideas, apoyos y reportes A2A', () => {
  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await server.stop();
  });

  it(`una persona propone hasta ${LIMITE.ideas} ideas por minuto; la siguiente no se guarda`, async () => {
    const yo = alguien();
    for (let i = 0; i < LIMITE.ideas; i++) assert.equal((await yo.proponer()).status, 201, `idea ${i + 1}`);
    bloqueado(await yo.proponer('Propuesta que pasó el límite'), 'la idea de más');
    const { body } = await jsonFetch(`${server.baseUrl}${IDEAS}`, { headers: teamHeaders('coordinator') });
    const titulos = (body.ideas as Body[]).map((i) => i.title);
    assert.ok(!titulos.includes('Propuesta que pasó el límite'), 'la idea bloqueada quedó guardada');
  });

  it(`una persona apoya hasta ${LIMITE.votos} veces por minuto`, async () => {
    const yo = alguien();
    assert.equal((await yo.apoyar()).status, 200);
    for (let i = 1; i < LIMITE.votos; i++) assert.notEqual((await yo.apoyar()).status, 429, `apoyo ${i + 1}`);
    bloqueado(await yo.apoyar(), 'el apoyo de más');
  });

  it(`un agente envía hasta ${LIMITE.a2a} reportes por minuto`, async () => {
    const yo = alguien();
    for (let i = 0; i < LIMITE.a2a; i++) assert.equal((await yo.reportar()).status, 201, `reporte ${i + 1}`);
    bloqueado(await yo.reportar(), 'el reporte de más');
  });

  it('el límite de una ruta no bloquea las otras, ni el resto de la API, ni a otra persona', async () => {
    const yo = alguien();
    for (let i = 0; i < LIMITE.ideas; i++) await yo.proponer();
    bloqueado(await yo.proponer(), 'la idea de más');
    assert.equal((await yo.apoyar()).status, 200);
    assert.equal((await yo.reportar()).status, 201);
    assert.equal((await yo.leer(IDEAS)).status, 200);
    assert.equal((await yo.leer('/api/public/centers')).status, 200);
    assert.equal((await alguien().proponer()).status, 201);

    const agente = alguien();
    for (let i = 0; i < LIMITE.a2a; i++) await agente.reportar();
    bloqueado(await agente.reportar(), 'el reporte de más');
    assert.equal((await agente.proponer()).status, 201);
    assert.equal((await agente.apoyar()).status, 200);
  });
});
