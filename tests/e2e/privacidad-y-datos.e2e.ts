import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './soporte/base.ts';
import { codigoDelServidor } from './soporte/guiones.ts';
import {
  CENTRO, crearCentro, crearDonacion, crearEnvioMuro, crearPedido, crearPersona, crearReporte, crearSolicitudCentro, crearSolicitudDatos, crearVoluntaria,
  NOMBRE_CENTRO, pedidos, PRIVADO,
} from './soporte/datos.ts';
import type { Servidor } from './soporte/servidor.ts';

const SECRETOS = [...Object.values(PRIVADO), '1710034065', 'Violeta Voluntaria', 'Fabiola Familiar', 'Tito Titular', 'Bruno Buscado', 'Menor Inventado', 'Bodega Inventada'];
const sinSecretos = (texto: string, donde: string) => expect(SECRETOS.filter((s) => texto.includes(s)), `datos privados en ${donde}`).toEqual([]);

async function llenar(app: Servidor) {
  const pedido = await crearPedido(app);
  const reporte = await crearReporte(app, { details: 'Vía inventada cerrada por lodo' });
  const envio = await crearEnvioMuro(app);
  const centro = await crearSolicitudCentro(app);
  const folio = await crearDonacion(app);
  const voluntaria = await crearVoluntaria(app);
  const persona = await crearPersona(app);
  const menor = await crearPersona(app, { full_name: 'Menor Inventado', is_minor: true, guardian_authorization: true });
  const derechos = await crearSolicitudDatos(app);
  return { pedido, reporte, envio, centro, folio, voluntaria, persona, menor, derechos };
}
type Datos = Awaited<ReturnType<typeof llenar>>;

/** El equipo aprueba todo lo que se puede publicar: es cuando una fuga haría más daño. */
async function aprobar(app: Servidor, d: Datos) {
  const pasos: [string, string, object][] = [
    ['PATCH', `/api/v1/governance/entities/${d.centro.id}/status`, { status: 'verificado' }],
    ['PATCH', `/api/v1/volunteers/${d.voluntaria.id}/review`, { status: 'aprobado' }],
    ['POST', `/api/v2/reunification/cases/${d.persona.id}/moderate`, { decision: 'approve' }],
    ['POST', `/api/v2/reunification/cases/${d.menor.id}/moderate`, { decision: 'approve' }],
    ['POST', `/api/v1/donations/${d.folio}/confirm-qr`, { receiver_name: 'Bodega Inventada', idempotency_key: crypto.randomUUID() }],
    ['POST', `/api/v1/quick-reports/${d.reporte}/publish`, {}],
  ];
  for (const [metodo, ruta, body] of pasos) {
    const { status, texto } = await app.api(metodo, ruta, { rol: 'super_admin', body });
    expect(status, `${ruta}: ${texto.slice(0, 300)}`).toBeLessThan(300);
  }
}

/** Todas las direcciones GET que declara el servidor. Una nueva entra sola en la revisión. */
function direcciones(d: Datos): string[] {
  const valores: Record<string, string[]> = {
    ':folio': [d.folio, d.derechos], ':slug': [CENTRO], ':id': [d.pedido, d.centro.id, d.persona.id, d.menor.id, d.voluntaria.id], ':code': [d.pedido, d.centro.code, d.voluntaria.code],
    ':type': ['center', 'donation', 'volunteer', 'person'], ':linkName': ['center'], ':name': ['center'], ':province': ['Manabí'], ':filename': ['README.md'], ':index': ['0'],
  };
  const declaradas = [...codigoDelServidor().matchAll(/app\.get\('(\/[^']*)'/g)].map((m) => m[1]).filter((r) => r !== '/@vite/client');
  expect(declaradas.length, 'no se encontraron las direcciones del servidor').toBeGreaterThan(60);
  // Las que se montan aparte, en routers.
  const montadas = [
    '/api/v1/quick-reports', '/api/v1/quick-reports/summary', '/api/v1/quick-reports/:id/photos/:index', '/api/v1/muro', '/api/v1/muro/equipo', `/api/v1/muro/${d.envio}/fotos/0`,
    '/api/v1/center-managers', '/api/public/bulletins', '/api/admin/lopdp/arco-requests', '/api/v2/reunification/tips/channel', '/api/v2/reunification/tips/inbox',
    '/api/v1/intake?curation_state=en_cola', '/api/v1/governance/entities?status=pendiente', '/api/v2/reunification/cases?status=pending_review',
  ];
  const expandir = (ruta: string): string[] => {
    const parametro = ruta.match(/:[a-zA-Z]+/)?.[0];
    if (!parametro) return [ruta];
    expect(valores[parametro], `falta un valor para ${parametro} en ${ruta}: agrégalo en esta prueba`).toBeDefined();
    return valores[parametro].flatMap((v) => expandir(ruta.replace(parametro, encodeURIComponent(v))));
  };
  return [...declaradas, ...montadas].flatMap(expandir);
}

test('PRI-01 · El servidor no entrega nada privado sin sesión', async ({ app }) => {
  const datos = await llenar(app);
  const revisar = async (momento: string) => {
    const rutas = direcciones(datos);
    let respondidas = 0;
    // De a pocas, y como personas distintas: el límite de peticiones por persona no es lo que se prueba aquí.
    for (let i = 0; i < rutas.length; i += 8) {
      await Promise.all(rutas.slice(i, i + 8).map(async (ruta, j) => {
        const { status, texto } = await app.api('GET', ruta, { headers: { 'X-Forwarded-For': `10.0.${Math.floor(i / 80)}.${j + 1}` } });
        expect(status, ruta).not.toBe(429);
        if (status === 200) respondidas++;
        sinSecretos(texto, `${ruta} (${momento})`);
      }));
    }
    expect(respondidas).toBeGreaterThan(50);
  };
  await revisar('sin revisar');
  await aprobar(app, datos);
  await revisar('aprobado');
});

test('PRI-02 · Nada privado en las páginas públicas', async ({ page, app, abrir }) => {
  test.slow();
  await aprobar(app, await llenar(app));
  for (const hash of [
    '', 'ayuda', 'donde-hay-ayuda', 'donar', 'mi-donacion', 'reportar', 'mapa', 'datos', 'vias', 'albergues', 'alertas', 'necesidades', 'provincias', 'ya-ayude', 'muro',
    'panel', 'reportes', 'timeline', 'centros', 'solicitudes', 'danos', 'noticias', 'entidades', 'donaciones', 'voluntarios', 'verificacion', 'personas', 'federado', 'ontologia',
  ]) {
    await abrir(hash);
    await page.waitForLoadState('networkidle');
    // El código de la página incluye también lo que no está a la vista.
    sinSecretos(await page.content(), `#${hash}`);
  }
  for (const [hash, pestana] of [['voluntarios', /^Personas/], ['donaciones', /^Seguimiento/]] as const) {
    await abrir(hash);
    await page.getByRole('tab', { name: pestana }).click();
    await page.waitForLoadState('networkidle');
    sinSecretos(await page.content(), `#${hash}`);
  }
});

test('PRI-03 · Las fotos sin aprobar no se abren', async ({ page, app, vigilante, abrir }) => {
  const [pedido, envio] = [await crearPedido(app), await crearEnvioMuro(app)];
  await abrir();
  vigilante.permitir(/^40[14] GET /);
  for (const ruta of [`/api/v1/quick-reports/${pedido}/photos/0`, `/api/v1/muro/${envio}/fotos/0`]) {
    const respuesta = await page.goto(ruta);
    expect([401, 404], ruta).toContain(respuesta!.status());
    expect(respuesta!.headers()['content-type']).not.toContain('image');
    expect((await app.api('GET', ruta, { rol: 'coordinator' })).status, ruta).toBe(200);
  }
});

test('PRI-04 · Lo guardado queda cifrado', async ({ app }) => {
  await aprobar(app, await llenar(app));
  await app.detener();
  const archivos = fs.readdirSync(app.dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  expect(archivos.length).toBeGreaterThan(5);
  for (const archivo of archivos) {
    const bytes = fs.readFileSync(archivo);
    const nombre = path.relative(app.dir, archivo);
    expect(SECRETOS.filter((s) => bytes.includes(s)), `sin cifrar en ${nombre}`).toEqual([]);
    const foto = bytes.subarray(0, 4).toString('hex');
    expect(foto.startsWith('ffd8ff') || foto === '89504e47' || bytes.includes('data:image/'), `foto sin cifrar en ${nombre}`).toBe(false);
  }
});

test('DAT-01 · Los datos siguen ahí después de reiniciar', async ({ page, app, abrir, entrar }) => {
  const pedido = await crearPedido(app);
  const envio = await crearEnvioMuro(app);
  const slug = await crearCentro(app);
  const folio = await crearDonacion(app);
  const derechos = await crearSolicitudDatos(app);
  const equipo = async (metodo: string, ruta: string, body: object) => {
    const { status, texto } = await app.api(metodo, ruta, { rol: 'super_admin', body });
    expect(status, `${ruta}: ${texto.slice(0, 200)}`).toBeLessThan(300);
  };
  await equipo('PATCH', `/api/v1/quick-reports/${pedido}`, { status: 'en_atencion' });
  await equipo('PATCH', `/api/v1/muro/${envio}`, { status: 'publicada' });
  await equipo('PATCH', `/api/v1/centers/${slug}`, { add_needs: [{ category: 'ropa', item_name: 'Botas inventadas', quantity_needed: '20 pares', urgency: 'critica' }] });
  await equipo('POST', '/api/v1/bulletins', { title: 'Aviso inventado que persiste', body: 'Texto inventado del aviso.', media_tier: 'nacional', scope_label: 'Ecuador', severity: 'informativo', organization: 'Equipo inventado' });
  await abrir('panel');
  await entrar('super_admin');

  await app.reiniciar();

  await abrir('reportes');
  await expect(page.getByRole('list', { name: 'Pedidos y reportes' })).toContainText('En atención');
  expect((await pedidos(app))[0]).toMatchObject({ id: pedido, status: 'en_atencion', phone: PRIVADO.telefono, details: PRIVADO.detalle });
  expect((await app.api('GET', `/api/v1/quick-reports/${pedido}/photos/0`, { rol: 'super_admin' })).status).toBe(200);
  await page.getByRole('tab', { name: 'Datos personales' }).click();
  await page.getByRole('list', { name: 'Solicitudes de derechos' }).getByRole('button').first().click();
  await expect(page.getByRole('list', { name: 'Solicitudes de derechos' })).toContainText(PRIVADO.textoDerechos);
  expect((await app.api('GET', '/api/admin/lopdp/arco-requests', { rol: 'super_admin' })).texto).toContain(derechos);
  expect((await app.api('GET', '/api/v1/donations', { rol: 'super_admin' })).texto).toContain(folio);

  await abrir('muro');
  await expect(page.getByText(PRIVADO.textoMuro)).toBeVisible();
  await expect(page.getByRole('main').getByRole('img').first()).toHaveJSProperty('complete', true);
  await abrir('alertas');
  await expect(page.getByRole('main')).toContainText('Aviso inventado que persiste');
  const centro = (await app.api('GET', '/api/public/centers')).body.centers.find((c: { slug: string }) => c.slug === slug);
  expect(centro.name).toBe(NOMBRE_CENTRO);
  expect(JSON.stringify(centro)).toContain('Botas inventadas');
});
