import { expect, test, type Page } from './soporte/base.ts';
import {
  CENTRO, crearCentro, crearDonacion, crearEnvioMuro, crearPedido, crearReporte, crearSolicitudCentro, crearSolicitudDatos, NOMBRE_CENTRO, pedidos, PRIVADO, publicarAyudaPorVencer,
} from './soporte/datos.ts';

const main = (page: Page) => page.getByRole('main');
const bandeja = (page: Page) => page.getByRole('list', { name: 'Pedidos y reportes' });
const filtro = (page: Page, nombre: string) => page.getByRole('group', { name: 'Filtrar reportes' }).getByRole('button', { name: new RegExp(`^${nombre}`) });
/** Abre una fila si está cerrada: con un solo elemento, algunas listas lo muestran abierto. */
async function abrirFila(page: Page, lista: string, titulo: string | RegExp) {
  const fila = page.getByRole('list', { name: lista, exact: true }).getByRole('listitem').filter({ has: page.getByRole('button', { name: titulo }) }).first();
  const boton = fila.locator('.adm-row__head').first();
  await expect(boton).toBeVisible();
  if (await boton.getAttribute('aria-expanded') !== 'true') await boton.click();
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
  return fila;
}

test('OPE-01 · Atender un pedido de ayuda', async ({ page, app, abrir, entrar }) => {
  const id = await crearPedido(app);
  await entrar('coordinator');
  await abrir('reportes');
  const fila = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  await expect(fila).toContainText(PRIVADO.detalle);
  const estado = fila.getByRole('group', { name: `Estado del reporte ${id}` });
  await estado.getByRole('button', { name: 'En atención' }).click();
  await expect(estado.getByRole('button', { name: 'En atención' })).toHaveAttribute('aria-pressed', 'true');
  await estado.getByRole('button', { name: 'Resuelto' }).click();
  await expect(filtro(page, 'Resueltos')).toContainText('(1)');

  await page.reload();
  await expect(filtro(page, 'Pendientes')).toContainText('(0)');
  await filtro(page, 'Resueltos').click();
  const resuelta = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  await expect(resuelta.getByText('Historial')).toBeVisible();
  await expect(resuelta.getByText(/, por .+/).first()).toBeVisible();
  await resuelta.getByRole('button', { name: 'Archivar' }).click();
  await expect(filtro(page, 'Archivados')).toContainText('(1)');
  await filtro(page, 'Archivados').click();
  await (await abrirFila(page, 'Pedidos y reportes', /Agua o comida/)).getByRole('button', { name: 'Recuperar' }).click();
  await expect(filtro(page, 'Archivados')).toContainText('(0)');
  await expect(filtro(page, 'Resueltos')).toContainText('(1)');
  const [guardado] = await pedidos(app);
  expect(guardado).toMatchObject({ id, status: 'resuelto', archived_at: null });
  expect(guardado.history.length).toBeGreaterThanOrEqual(4);
});

test('OPE-02 · Borrar un pedido para siempre', async ({ page, app, abrir, entrar, otraPersona }) => {
  const id = await crearPedido(app);
  await entrar('coordinator');
  await abrir('reportes');
  await (await abrirFila(page, 'Pedidos y reportes', /Agua o comida/)).getByRole('button', { name: 'Archivar' }).click();
  await filtro(page, 'Archivados').click();
  const deCoordinacion = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  await expect(deCoordinacion.getByRole('button', { name: 'Recuperar' })).toBeVisible();
  await expect(deCoordinacion.getByRole('button', { name: 'Borrar para siempre' })).toHaveCount(0);

  const administra = await otraPersona();
  await entrar('super_admin', administra);
  await abrir('reportes', administra);
  await filtro(administra, 'Archivados').click();
  const fila = await abrirFila(administra, 'Pedidos y reportes', /Agua o comida/);
  await fila.getByRole('button', { name: 'Borrar para siempre' }).click();
  await fila.getByRole('button', { name: 'Cancelar' }).click();
  expect(await pedidos(app)).toHaveLength(1);
  await fila.getByRole('button', { name: 'Borrar para siempre' }).click();
  await fila.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(bandeja(administra)).toHaveCount(0);
  expect(await pedidos(app)).toHaveLength(0);
  expect((await app.api('GET', `/api/v1/quick-reports/${id}/photos/0`, { rol: 'super_admin' })).status).toBe(404);
});

test('OPE-23 · Revisar una decisión más reciente', async ({ page, app, abrir, entrar, vigilante }) => {
  const id = await crearPedido(app);
  vigilante.permitir(new RegExp(`^409 PATCH /api/v1/quick-reports/${id}$`));
  await page.clock.install();
  await entrar('coordinator');
  await abrir('reportes');
  const fila = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  const estado = fila.getByRole('group', { name: `Estado del reporte ${id}` });
  const aviso = main(page).getByRole('alert').filter({ hasText: id });
  await expect(estado.getByRole('button', { name: 'Nuevo', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const [anterior] = await pedidos(app);

  const atendido = await app.api('PATCH', `/api/v1/quick-reports/${id}`, {
    rol: 'coordinator', body: { status: 'en_atencion', expected_revision: anterior.revision },
  });
  expect(atendido.status, atendido.texto).toBe(200);
  let liberar!: () => void;
  const retenida = new Promise<void>((resolve) => { liberar = resolve; });
  await page.route('**/api/v1/quick-reports', async (route) => {
    await retenida;
    await route.continue();
  }, { times: 1 });
  try {
    await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    const rechazada = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith(`/quick-reports/${id}`));
    await estado.getByRole('button', { name: 'Resuelto' }).click();
    expect((await rechazada).status()).toBe(409);
    await expect(aviso).toContainText(/Actualizar/);
    await expect(aviso).toContainText(/historial/i);
    await expect(fila.getByRole('alert')).toHaveCount(0);
    await expect(estado.getByRole('button', { name: 'Nuevo', exact: true })).toHaveAttribute('aria-pressed', 'true');
  } finally {
    liberar();
  }
  await expect(estado.getByRole('button', { name: 'En atención' })).toHaveAttribute('aria-pressed', 'true');
  await expect(aviso).toBeVisible();
  expect(await pedidos(app)).toEqual([atendido.body.report]);

  await filtro(page, 'Archivados').click();
  await expect(aviso).toBeVisible();
  await filtro(page, 'Pendientes').click();
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await expect(estado.getByRole('button', { name: 'En atención' })).toHaveAttribute('aria-pressed', 'true');
  await expect(aviso).toHaveCount(0);
  await expect(fila.getByText(/En atención, por /)).toBeVisible();
  await expect(fila.getByText(/Resuelto, por /)).toHaveCount(0);
});

test('OPE-24 · Confirmar el borrado de la versión revisada', async ({ page, app, abrir, entrar, vigilante }) => {
  const id = await crearPedido(app);
  vigilante.permitir(new RegExp(`^409 DELETE /api/v1/quick-reports/${id}$`));
  const [nuevo] = await pedidos(app);
  expect((await app.api('PATCH', `/api/v1/quick-reports/${id}`, {
    rol: 'coordinator', body: { archived: true, expected_revision: nuevo.revision },
  })).status).toBe(200);
  await page.clock.install();
  await entrar('super_admin');
  await abrir('reportes');
  await filtro(page, 'Archivados').click();
  const fila = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  const aviso = main(page).getByRole('alert').filter({ hasText: id });
  await fila.getByRole('button', { name: 'Borrar para siempre' }).click();
  const [archivado] = await pedidos(app);
  const atendido = await app.api('PATCH', `/api/v1/quick-reports/${id}`, {
    rol: 'coordinator', body: { status: 'en_atencion', expected_revision: archivado.revision },
  });
  expect(atendido.status, atendido.texto).toBe(200);

  await page.clock.runFor(61_000);
  await expect(fila.getByRole('group', { name: `Estado del reporte ${id}` }).getByRole('button', { name: 'En atención' })).toHaveAttribute('aria-pressed', 'true');
  const rechazada = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith(`/quick-reports/${id}`));
  await fila.getByRole('button', { name: 'Sí, borrar' }).click();
  expect((await rechazada).status()).toBe(409);
  await expect(aviso).toContainText(/Actualizar/);
  await expect(fila.getByRole('alert')).toHaveCount(0);
  expect(await pedidos(app)).toEqual([atendido.body.report]);
  expect((await app.api('GET', `/api/v1/quick-reports/${id}/photos/0`, { rol: 'super_admin' })).status).toBe(200);
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await expect(aviso).toHaveCount(0);
  await expect(fila.getByText(/En atención, por /)).toBeVisible();
});

test('OPE-25 · Conservar el aviso al salir el pedido de la lista', async ({ page, app, abrir, entrar, vigilante }) => {
  const id = await crearPedido(app);
  vigilante.permitir(new RegExp(`^409 PATCH /api/v1/quick-reports/${id}$`));
  await page.clock.install();
  await entrar('coordinator');
  await abrir('reportes');
  const fila = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  const [anterior] = await pedidos(app);
  const resuelto = await app.api('PATCH', `/api/v1/quick-reports/${id}`, {
    rol: 'coordinator', body: { status: 'resuelto', expected_revision: anterior.revision },
  });
  expect(resuelto.status, resuelto.texto).toBe(200);

  let liberar!: () => void;
  const retenida = new Promise<void>((resolve) => { liberar = resolve; });
  let recibida!: (status: number) => void;
  const enviada = new Promise<number>((resolve) => { recibida = resolve; });
  await page.route(`**/api/v1/quick-reports/${id}`, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    const response = await route.fetch();
    recibida(response.status());
    await retenida;
    await route.fulfill({ response });
  });
  try {
    await fila.getByRole('group', { name: `Estado del reporte ${id}` }).getByRole('button', { name: 'En atención' }).click();
    expect(await enviada).toBe(409);
    await page.clock.runFor(61_000);
    await expect(filtro(page, 'Resueltos')).toContainText('(1)');
    await expect(bandeja(page)).toHaveCount(0);
  } finally {
    liberar();
  }
  const aviso = main(page).getByRole('alert').filter({ hasText: id });
  await expect(aviso).toContainText(/Actualizar/);
  await expect(aviso).toContainText(/historial/i);
  await page.clock.runFor(61_000);
  await expect(aviso).toBeVisible();
  await filtro(page, 'Resueltos').click();
  await expect(aviso).toBeVisible();
  const actual = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  await expect(actual.getByRole('alert')).toHaveCount(0);
  await expect(actual.getByText(/Resuelto, por /)).toBeVisible();
  await expect(actual.getByText(/En atención, por /)).toHaveCount(0);
  expect(await pedidos(app)).toEqual([resuelto.body.report]);
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await expect(aviso).toHaveCount(0);
});

test('OPE-03 · Campana de pedidos nuevos', async ({ page, app, abrir, entrar }) => {
  await page.clock.install();
  await entrar('coordinator');
  await abrir('centros');
  const campana = page.getByRole('banner').getByRole('button', { name: /pedidos de ayuda sin atender/i });
  await expect(campana).toHaveAccessibleName('No hay pedidos de ayuda sin atender');
  const id = await crearPedido(app);
  await page.clock.runFor(31_000);
  const aviso = page.getByRole('alert').filter({ hasText: 'Llegó un pedido de ayuda' });
  await expect(aviso).toContainText('Hay 1 sin atender.');
  await expect(campana).toHaveAccessibleName('Pedidos de ayuda sin atender: 1');
  await expect(page).toHaveTitle(/^\(1\) /);
  await page.getByRole('button', { name: 'Ver pedidos' }).click();
  await expect(aviso).toBeHidden();
  const fila = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  await fila.getByRole('group', { name: `Estado del reporte ${id}` }).getByRole('button', { name: 'En atención' }).click();
  await expect(campana).toHaveAccessibleName('No hay pedidos de ayuda sin atender');
  await expect(page).not.toHaveTitle(/^\(/);
});

test('OPE-04 · Pasar un reporte a revisión pública', async ({ page, app, abrir, entrar }) => {
  const detalle = 'La vía de la escuela inventada está cerrada por lodo';
  await crearReporte(app, { details: detalle, latitude: -0.95123, longitude: -80.72123 });
  await entrar('coordinator');
  await abrir('reportes');
  const fila = await abrirFila(page, 'Pedidos y reportes', /./);
  await fila.getByRole('button', { name: 'Pasar a revisión pública' }).click();
  await expect(fila.getByRole('button', { name: 'Pasar a revisión pública' })).toHaveCount(0);
  await expect(fila).toContainText('Revisión pública');
  const [{ published_code: codigo }] = await pedidos(app);
  const { body } = await app.api('GET', '/api/v1/intake', { rol: 'coordinator' });
  const nuevo = JSON.stringify(Object.values(body).flat().find((x: any) => x && JSON.stringify(x).includes(codigo)));
  expect(nuevo).toContain(detalle);
  for (const privado of [PRIVADO.telefono, '0.95123', '80.72123', 'data:image']) expect(nuevo).not.toContain(privado);
  await page.getByRole('tab', { name: /^Por revisar/ }).click();
  await expect(main(page)).toContainText(detalle);
  await expect(main(page)).not.toContainText(PRIVADO.telefono);
});

test('OPE-05 · Registrar y aprobar un centro', async ({ page, app, abrir, entrar, otraPersona }) => {
  await abrir('solicitudes');
  await page.getByLabel('Nombre del centro').fill(NOMBRE_CENTRO);
  await page.getByLabel('Quién lo organiza').selectOption('Iglesia o parroquia');
  await page.getByLabel('Ciudad').fill('Manta');
  await expect(page.getByText('Provincia: Manabí.')).toBeVisible();
  await page.getByLabel('Dirección y referencia').fill('Calle Inventada 13');
  await page.getByText('Tengo un enlace de Google Maps').click();
  await page.getByLabel('Pégalo aquí').fill('https://www.google.com/maps/@-0.9500,-80.7200,17z');
  await expect(page.getByText(/Listo, lugar marcado/)).toBeVisible();
  await page.getByLabel('Agua segura').check();
  await page.getByLabel('Persona responsable').fill(PRIVADO.representante);
  await page.getByLabel('Teléfono o correo').fill(PRIVADO.contactoCentro);
  await page.getByLabel('RUC o cédula').fill('1710034065');
  await page.getByLabel(/^Acepto que usen mis datos/).check();
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.getByText('Recibimos la solicitud')).toBeVisible();
  const publicos = async () => (await app.api('GET', '/api/public/centers')).texto;
  expect(await publicos()).not.toContain(NOMBRE_CENTRO);

  const coordina = await otraPersona();
  await entrar('coordinator', coordina);
  await abrir('solicitudes', coordina);
  const fila = await abrirFila(coordina, 'Solicitudes por aprobar', new RegExp(NOMBRE_CENTRO));
  await expect(fila).not.toContainText(PRIVADO.contactoCentro);
  await fila.getByRole('button', { name: 'Ver el contacto' }).click();
  await expect(fila).toContainText(`${PRIVADO.representante}: ${PRIVADO.contactoCentro}`);
  await fila.getByRole('button', { name: 'Aprobar' }).click();
  await expect(coordina.getByText(`Aprobaste ${NOMBRE_CENTRO}. Ya sale en el mapa.`)).toBeVisible();

  await abrir('donar');
  await page.getByLabel('O elige tu provincia').selectOption('Manabí');
  await expect(page.getByRole('heading', { name: 'Centros en Manabí' })).toBeVisible();
  await expect(main(page)).toContainText(NOMBRE_CENTRO);
  const texto = await publicos();
  expect(texto).toContain(NOMBRE_CENTRO);
  for (const privado of [PRIVADO.contactoCentro, PRIVADO.representante, '1710034065']) expect(texto).not.toContain(privado);
});

test('OPE-06 · Rechazar un centro', async ({ page, app, abrir, entrar }) => {
  await crearSolicitudCentro(app);
  await entrar('official_media');
  await abrir('solicitudes');
  const fila = await abrirFila(page, 'Solicitudes por aprobar', new RegExp(NOMBRE_CENTRO));
  await expect(fila.getByRole('button', { name: 'Ver el contacto' })).toHaveCount(0);
  await fila.getByRole('button', { name: 'Rechazar' }).click();
  await expect(page.getByText(`Rechazaste ${NOMBRE_CENTRO}. La solicitud queda guardada.`)).toBeVisible();
  await expect(page.getByText('No hay solicitudes por aprobar')).toBeVisible();
  expect((await app.api('GET', '/api/public/centers')).texto).not.toContain(NOMBRE_CENTRO);
});

test.describe('con cuentas propias', () => {
  test.use({ cuentas: true });

  test('OPE-07 · Mantener al día un centro', async ({ page, app, abrir, entrar, entrarConCuenta, otraPersona, vigilante }) => {
    vigilante.permitir(new RegExp(`^403 PATCH /api/v1/centers/${CENTRO}$`));
    const slug = await crearCentro(app);
    const gestora = await otraPersona();
    await abrir('panel', gestora);
    await entrarConCuenta('center_admin', gestora);
    await abrir('solicitudes', gestora);
    await expect(gestora.getByText('Todavía no tienes un centro asignado')).toBeVisible();

    await entrar('coordinator');
    await abrir('solicitudes');
    await page.getByRole('button', { name: 'Actualizar un centro' }).click();
    await page.getByLabel('Centro', { exact: true }).selectOption(slug);
    // La casilla se marca cuando el servidor responde.
    await page.getByLabel('Gloria Gestora').click();
    await expect(page.getByText('Gloria Gestora ya puede gestionar este centro.')).toBeVisible();
    await expect(page.getByLabel('Gloria Gestora')).toBeChecked();

    await gestora.reload();
    await expect(gestora.getByRole('heading', { name: NOMBRE_CENTRO }).or(gestora.getByText(NOMBRE_CENTRO)).first()).toBeVisible();
    await expect(gestora.getByLabel('Centro', { exact: true })).toHaveCount(0);
    await gestora.getByRole('checkbox', { name: 'Ropa y calzado' }).check();
    await gestora.getByRole('button', { name: 'Guardar lo que recibe' }).click();
    await expect(gestora.getByText('Guardado: ya se ve en público lo que recibe.')).toBeVisible();
    await gestora.getByLabel('Qué hace falta').fill('Botas inventadas');
    await gestora.getByLabel('Cuánto').fill('20 pares');
    await gestora.getByRole('button', { name: 'Publicar pedido' }).click();
    await expect(gestora.getByText(`Publicado: ${NOMBRE_CENTRO} necesita Botas inventadas.`)).toBeVisible();

    const visitante = await otraPersona();
    const enPortada = async (se: boolean) => {
      await abrir('', visitante);
      await visitante.waitForLoadState('networkidle');
      await expect(main(visitante).getByText(/Botas inventadas/)).toHaveCount(se ? 1 : 0);
    };
    await enPortada(true);
    const estado = async (nombre: string) => {
      await gestora.getByRole('group', { name: 'Estado del centro' }).getByRole('button', { name: nombre, exact: true }).click();
      await expect(gestora.getByText(`Guardado: ${nombre.toLowerCase()}.`)).toBeVisible();
    };
    await estado('Lleno');
    await enPortada(false);
    await estado('Activo');
    await enPortada(true);
    await gestora.getByRole('list', { name: 'Pedidos abiertos' }).getByRole('button', { name: 'Ya está cubierto' }).click();
    await expect(gestora.getByText('Marcado como cubierto: Botas inventadas.')).toBeVisible();
    await enPortada(false);
    const centro = (await app.api('GET', '/api/public/centers')).body.centers.find((c: { slug: string }) => c.slug === slug);
    expect(centro.accepted_types).toContain('ropa');

    const ajeno = await gestora.evaluate((otro) => fetch(`/api/v1/centers/${otro}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accepted_types: ['agua'] }),
    }).then((r) => r.status), CENTRO);
    expect(ajeno).toBe(403);
  });
});

test('OPE-08 · Publicar y retirar un aviso', async ({ page, abrir, entrar, otraPersona }) => {
  const titulo = 'Aviso inventado de lluvias en Manabí';
  await entrar('official_media');
  await abrir('solicitudes');
  await page.getByRole('button', { name: /^Avisos/ }).click();
  await page.getByLabel('Título').fill(titulo);
  await page.getByLabel('Mensaje').fill('Texto inventado: eviten cruzar el río esta noche.');
  await page.getByLabel('Para quién').selectOption({ label: 'Una provincia' });
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await page.getByRole('button', { name: 'Publicar aviso' }).click();
  await expect(page.getByText('Aviso publicado. Ya se ve en la página principal.')).toBeVisible();

  const visitante = await otraPersona();
  await abrir('alertas', visitante);
  await expect(main(visitante)).toContainText(titulo);
  await page.getByRole('button', { name: new RegExp(titulo) }).click();
  await page.getByRole('button', { name: 'Retirar' }).click();
  await expect(page.getByText('Aviso retirado. Ya no se ve en público.')).toBeVisible();
  await visitante.reload();
  await expect(visitante.getByRole('heading', { level: 1 })).toBeVisible();
  await visitante.waitForLoadState('networkidle');
  await expect(main(visitante)).not.toContainText(titulo);
});

test('OPE-09 · Registrar una donación y confirmar que llegó', async ({ page, app, abrir, entrar, otraPersona }) => {
  await abrir('donaciones');
  await page.getByLabel('Detalle').fill('Agua embotellada inventada');
  await page.getByLabel('Cantidad').fill('12 cajas');
  await page.getByRole('radiogroup', { name: 'Centro que recibe la donación' }).getByRole('radio').first().check();
  await page.getByLabel('Correo o teléfono').fill(PRIVADO.contactoDonante);
  await page.getByLabel('Provincia de donde sale').selectOption('Pichincha');
  await page.getByLabel(/^Acepto que usen mis datos/).check();
  await page.getByRole('button', { name: 'Registrar donación' }).click();
  const aviso = page.getByText(/Donación registrada: DON-EC-/);
  await expect(aviso).toBeVisible();
  const folio = (await aviso.innerText()).match(/DON-EC-\d{8}-[A-F0-9]{4}/i)![0];

  await page.getByRole('tab', { name: /^Seguimiento/ }).click();
  // Hasta que el centro la recibe, no es pública.
  await expect(page.getByText('Todavía no hay donaciones')).toBeVisible();

  const recibe = await otraPersona();
  await entrar('field_reporter', recibe);
  await abrir('donaciones', recibe);
  await recibe.getByRole('tab', { name: /^Seguimiento/ }).click();
  await recibe.getByRole('searchbox', { name: 'Buscar' }).fill(folio);
  const fila = await abrirFila(recibe, 'Donaciones', /Agua embotellada inventada/);
  await fila.getByRole('button', { name: 'Marcar almacenado' }).click();
  await expect(fila.getByRole('button', { name: 'Marcar en tránsito' })).toBeVisible();
  await fila.getByRole('button', { name: 'Etiqueta QR' }).click();
  const etiqueta = recibe.getByRole('dialog', { name: 'Etiqueta de la donación' });
  await expect(etiqueta.getByRole('img', { name: `Código QR de ${folio}` })).toBeVisible();
  await recibe.keyboard.press('Escape');

  await recibe.getByRole('tab', { name: 'Confirmar recepción' }).click();
  await recibe.getByLabel('Folio o enlace de la etiqueta').fill(folio);
  await recibe.getByLabel('Quién recibe').fill('Bodega Inventada');
  await recibe.getByRole('button', { name: 'Registrar recepción' }).click();
  await expect(recibe.getByText(new RegExp(`Recepción de ${folio} registrada`, 'i'))).toBeVisible();
  await recibe.getByRole('tab', { name: /^Seguimiento/ }).click();
  await expect(await abrirFila(recibe, 'Donaciones', /Agua embotellada inventada/)).toContainText('Bodega Inventada');
  await page.reload();
  await page.getByRole('tab', { name: /^Seguimiento/ }).click();
  const publica = await abrirFila(page, 'Donaciones', /Agua embotellada inventada/);
  await expect(publica).toContainText('Recibido en destino');
  await expect(publica.getByRole('button', { name: 'Etiqueta QR' })).toBeVisible();
  await expect(publica.getByRole('button', { name: 'Marcar entregado' })).toHaveCount(0);
  const { texto } = await app.api('GET', '/api/v1/donations');
  for (const privado of [PRIVADO.contactoDonante, 'Bodega Inventada']) {
    await expect(main(page)).not.toContainText(privado);
    expect(texto).not.toContain(privado);
  }
});

test('OPE-10 · Confirmar una recepción sin señal', async ({ page, context, app, abrir, entrar }) => {
  const folio = await crearDonacion(app);
  await entrar('field_reporter');
  await abrir('donaciones');
  await page.getByRole('tab', { name: 'Confirmar recepción' }).click();
  await context.setOffline(true);
  await page.getByLabel('Folio o enlace de la etiqueta').fill(folio);
  await page.getByLabel('Quién recibe').fill('Bodega Sin Señal');
  await page.getByRole('button', { name: 'Guardar sin conexión' }).click();
  await expect(page.getByText('1 recepción guardada en este equipo, sin enviar')).toBeVisible();
  const lote = async () => (await app.api('GET', `/api/v1/donations?search=${folio}`, { rol: 'super_admin' })).body;
  expect(JSON.stringify(await lote())).not.toContain('Bodega Sin Señal');
  await context.setOffline(false);
  await expect(page.getByText('1 recepción guardada en este equipo, sin enviar')).toBeHidden();
  await expect.poll(async () => JSON.stringify(await lote())).toContain('Bodega Sin Señal');
  const [guardado] = Object.values(await lote()).flat().filter((l: any) => l?.folio === folio) as any[];
  expect(guardado.history.filter((h: { status: string }) => ['recibido_en_destino', 'entregado', 'verificado'].includes(h.status))).toHaveLength(1);
});

test('OPE-11 · Vías y daños', async ({ page, app, abrir, entrar, otraPersona }) => {
  const titulo = 'Puente inventado caído';
  await abrir('danos');
  await page.getByRole('button', { name: 'Reportar un daño' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Reportar un daño' });
  await dialogo.getByLabel('Título').fill(titulo);
  await dialogo.getByLabel('Detalle').fill('Texto inventado: nadie puede cruzar en este punto.');
  await dialogo.getByLabel('Provincia').selectOption('Manabí');
  await dialogo.getByLabel('Latitud').fill('-0.95');
  await dialogo.getByLabel('Longitud').fill('-80.72');
  await dialogo.getByRole('checkbox', { name: /^Acepto que usen mis datos/ }).check();
  await dialogo.getByRole('button', { name: 'Publicar reporte' }).click();
  await expect(page.getByText(/^Reporte .+ recibido\. Saldrá en el mapa cuando el equipo lo revise\.$/)).toBeVisible();
  const publicas = async () => (await app.api('GET', '/api/v1/infrastructure')).texto;
  expect(await publicas()).not.toContain(titulo);

  const coordina = await otraPersona();
  await entrar('coordinator', coordina);
  await abrir('panel', coordina);
  const pendientes = coordina.getByRole('list', { name: 'Por atender' }).getByRole('button', { name: /Vías y daños sin resolver/ });
  const cuantos = async () => Number((await pendientes.locator('.adm-task__count').innerText()).trim());
  const antes = await cuantos();
  await abrir('danos', coordina);
  const fila = coordina.getByRole('list', { name: 'Reportes de vías y daños' }).getByRole('listitem').filter({ hasText: titulo });
  await fila.getByRole('button', { name: 'Pasar a evaluación' }).click();
  await expect(coordina.getByText('Estado: en evaluación.')).toBeVisible();
  expect(await publicas()).toContain(titulo);
  await fila.getByRole('button', { name: 'Marcar atendido' }).click();
  await expect(coordina.getByText('Estado: atendido.')).toBeVisible();
  await expect(fila.getByRole('button', { name: 'Marcar atendido' })).toHaveCount(0);
  await abrir('panel', coordina);
  await expect.poll(cuantos).toBe(antes - 1);
});

test('OPE-12 · Revisar el muro', async ({ page, app, abrir, entrar, otraPersona }) => {
  await crearEnvioMuro(app);
  await crearEnvioMuro(app, { text: 'Solo para el equipo inventado', may_publish: false });
  await entrar('official_media');
  await abrir('reportes');
  await page.getByRole('tab', { name: 'Muro' }).click();
  const visitante = await otraPersona();
  const enPublico = async (se: boolean) => {
    await abrir('muro', visitante);
    await visitante.waitForLoadState('networkidle');
    await expect(visitante.getByText(PRIVADO.textoMuro)).toHaveCount(se ? 1 : 0);
  };
  await enPublico(false);
  const fila = await abrirFila(page, 'Envíos', PRIVADO.textoMuro);
  await fila.getByRole('button', { name: 'Mostrar la foto 1' }).click();
  await expect(fila.getByRole('button', { name: 'Ocultar la foto 1' })).toBeVisible();
  await fila.getByRole('button', { name: 'Publicar en el muro' }).click();
  await expect(page.getByRole('list', { name: 'Envíos' }).getByText(PRIVADO.textoMuro)).toHaveCount(0);
  await enPublico(true);

  const filtrar = page.getByRole('group', { name: 'Filtrar el muro' });
  await filtrar.getByRole('button', { name: /^Solo equipo/ }).click();
  await expect((await abrirFila(page, 'Envíos', 'Solo para el equipo inventado')).getByRole('button', { name: 'Publicar en el muro' })).toHaveCount(0);
  await filtrar.getByRole('button', { name: /^En el muro/ }).click();
  await (await abrirFila(page, 'Envíos', PRIVADO.textoMuro)).getByRole('button', { name: 'Quitar del muro' }).click();
  await filtrar.getByRole('button', { name: /^Por revisar/ }).click();
  const otraVez = await abrirFila(page, 'Envíos', PRIVADO.textoMuro);
  await enPublico(false);
  await otraVez.getByRole('button', { name: 'Borrar' }).click();
  await otraVez.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(page.getByText(PRIVADO.textoMuro)).toHaveCount(0);
  expect((await app.api('GET', '/api/v1/muro/equipo', { rol: 'super_admin' })).texto).not.toContain(PRIVADO.textoMuro);
});

test('OPE-13 · Responder una solicitud de datos personales', async ({ page, app, abrir, entrar, vigilante }) => {
  vigilante.permitir(/^422 PATCH \/api\/admin\/lopdp\/arco-requests\//);
  const folio = await crearSolicitudDatos(app);
  await entrar('super_admin');
  const abrirla = async () => {
    await abrir('reportes');
    await page.getByRole('tab', { name: 'Datos personales' }).click();
    return abrirFila(page, 'Solicitudes de derechos', /./);
  };
  const fila = await abrirla();
  await expect(fila).toContainText(PRIVADO.textoDerechos);
  const estado = fila.getByRole('group', { name: `Estado de la solicitud ${folio}` });
  await estado.getByRole('button', { name: 'Respondida' }).click();
  await fila.getByRole('button', { name: 'Guardar' }).click();
  await expect(fila.getByRole('alert').or(fila.locator('.pub-error')).first()).toBeVisible();
  await fila.getByLabel('Qué se hizo').fill('Borramos el pedido inventado y avisamos por correo.');
  await fila.getByRole('button', { name: 'Guardar' }).click();
  await expect(fila.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await page.reload();
  await page.getByRole('tab', { name: 'Datos personales' }).click();
  const despues = await abrirFila(page, 'Solicitudes de derechos', /./);
  await expect(despues.getByRole('button', { name: 'Respondida', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(despues.getByLabel('Qué se hizo')).toHaveValue(/Borramos el pedido inventado/);
});

test('OPE-14 · Voluntarios', async ({ page, app, abrir, entrar, otraPersona }) => {
  await abrir('voluntarios');
  await page.getByRole('tab', { name: 'Inscribir' }).click();
  await page.getByLabel('Nombre y apellido').fill('Violeta Voluntaria');
  await page.getByLabel('Correo o WhatsApp').fill(PRIVADO.contactoVoluntario);
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await page.getByRole('checkbox', { name: 'Transporte o 4x4' }).check();
  await page.getByLabel(/^Acepto que usen mis datos/).check();
  await page.getByRole('button', { name: 'Inscribir', exact: true }).click();
  const aviso = page.getByText(/Inscripción lista\. El código es VOL-EC-/);
  await expect(aviso).toBeVisible();
  const codigo = (await aviso.innerText()).match(/VOL-EC-[\w-]+\w/)![0];

  await page.getByRole('tab', { name: /^Actividades/ }).click();
  await page.getByRole('button', { name: 'Registrar actividad' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Registrar una actividad' });
  await dialogo.getByLabel('Código de voluntario o alias').fill(codigo);
  await dialogo.getByLabel('Horas').fill('3');
  await dialogo.getByLabel('Provincia').selectOption('Manabí');
  await dialogo.getByLabel('Resumen').fill('Entrega inventada de doce cajas de agua');
  await dialogo.getByRole('button', { name: 'Registrar' }).click();
  await expect(page.getByText(/Actividad registrada: ACT-EC-/)).toBeVisible();
  const publico = async () => (await app.api('GET', '/api/v1/volunteers')).texto + (await app.api('GET', '/api/v1/volunteers/activities')).texto;
  expect(await publico()).not.toMatch(/Violeta|Entrega inventada/);

  const coordina = await otraPersona();
  await entrar('coordinator', coordina);
  await abrir('voluntarios', coordina);
  await coordina.getByRole('list', { name: 'Actividades' }).getByRole('listitem').filter({ hasText: 'Violeta' }).getByRole('button', { name: 'Validar', exact: true }).click();
  await expect(coordina.getByText('Actividad validada. Las horas ya cuentan.')).toBeVisible();
  await coordina.getByRole('tab', { name: /^Personas/ }).click();
  await coordina.getByRole('list', { name: 'Voluntarios' }).getByRole('listitem').filter({ hasText: 'Violeta' }).getByRole('button', { name: 'Aprobar', exact: true }).click();
  await expect(coordina.getByText(/ya sale en la lista pública\.$/)).toBeVisible();

  await page.reload();
  await page.getByRole('tab', { name: /^Personas/ }).click();
  await expect(page.getByRole('list', { name: 'Voluntarios' })).toContainText('Violeta V.');
  const texto = await publico();
  expect(texto).toContain('Entrega inventada');
  for (const privado of [PRIVADO.contactoVoluntario, 'Violeta Voluntaria']) expect(texto).not.toContain(privado);
});

test('OPE-15 · Buscar a una persona', async ({ page, app, abrir, entrar, otraPersona }) => {
  const reportar = async (nombre: string, menor: boolean) => {
    await abrir('personas');
    await page.getByRole('button', { name: /Busco a alguien/ }).click();
    await page.getByRole('button', { name: 'Reportar a quien busco' }).click();
    await page.getByRole('radio', { name: 'Una persona' }).check({ force: true });
    await page.getByLabel('Edad de la persona').selectOption(menor ? 'minor' : 'adult');
    await page.getByLabel('Nombre o alias').fill(nombre);
    await page.getByLabel('Descripción').fill('Texto inventado: cabello corto y camiseta azul');
    await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
    await page.getByLabel('Cantón').fill('Manta');
    await page.getByLabel('Zona aproximada').fill('Terminal inventada');
    await page.getByLabel('Un detalle secreto').fill(PRIVADO.detalleSecreto);
    await page.getByLabel('Tu nombre').fill('Fabiola Familiar');
    await page.getByLabel('Tu teléfono o correo').fill(PRIVADO.contactoFamiliar);
    if (menor) await page.getByLabel(/^Confirmo que soy representante legal/).check();
    await page.getByLabel(/^Autorizo el tratamiento privado/).check();
    await page.getByRole('button', { name: 'Enviar para revisión' }).click();
    await expect(page.getByRole('heading', { name: 'Guardamos tu reporte' })).toBeVisible();
    expect(await page.locator('.pub-code').innerText()).toMatch(/^REU-/);
  };
  await reportar('Bruno Buscado', false);
  await reportar('Menor Inventado', true);
  const publico = async () => (await app.api('GET', '/api/v2/reunification/cases')).texto;
  expect(await publico()).not.toMatch(/Bruno Buscado|Menor Inventado|M\. I\./);

  const administra = await otraPersona();
  await entrar('super_admin', administra);
  for (const [nombre, boton] of [['Bruno Buscado', 'Aprobar y publicar'], [String.raw`M\. I\. \(menor protegido\)`, 'Activar en privado']]) {
    await abrir('personas', administra);
    await administra.getByRole('button', { name: /Revisión del equipo/ }).click();
    await administra.getByRole('button', { name: new RegExp(nombre) }).first().click();
    await administra.getByRole('button', { name: boton }).click();
    await expect(administra.getByRole('button', { name: boton })).toHaveCount(0);
  }

  await abrir('personas');
  await page.getByRole('button', { name: /Encontré a alguien/ }).click();
  await expect(page.getByRole('list', { name: 'Reportes' })).toContainText('Bruno B.');
  await expect(main(page)).not.toContainText(/Menor Inventado|M\. I\./);
  const texto = await publico();
  expect(texto).toContain('Bruno B.');
  for (const privado of ['Bruno Buscado', 'Menor Inventado', 'M. I.', PRIVADO.contactoFamiliar, PRIVADO.detalleSecreto, 'Fabiola']) expect(texto).not.toContain(privado);
});

test('OPE-16 · Verificar una noticia', async ({ page, abrir, entrar, otraPersona }) => {
  const titular = 'Audio inventado sobre una represa';
  await entrar('official_media');
  await abrir('verificacion');
  await page.getByRole('tab', { name: 'Noticias y rumores' }).click();
  await page.getByRole('button', { name: 'Agregar verificación' }).click();
  await page.getByLabel('Título corto').fill(titular);
  await page.getByLabel('¿Qué afirma?').fill('Dice que una represa inventada se rompió esta mañana.');
  await page.getByLabel('Enlace', { exact: true }).fill('https://example.com/rumor');
  await page.getByRole('main').locator('form button[type="submit"]').click();
  const fila = await abrirFila(page, 'Verificaciones', new RegExp(titular));
  await fila.getByRole('button', { name: /(Dar|Cambiar) veredicto/ }).click();
  await fila.getByLabel('Veredicto', { exact: true }).selectOption({ index: 1 });
  const veredicto = (await fila.getByLabel('Veredicto', { exact: true }).locator('option:checked').innerText()).trim();
  await fila.getByLabel('Cómo lo comprobaste').fill('Texto inventado: la entidad a cargo lo desmintió.');
  await fila.getByLabel('Enlace de la fuente').fill('https://example.com/desmentido');
  await fila.getByRole('button', { name: 'Publicar veredicto' }).click();
  await expect(fila.getByRole('button', { name: 'Publicar veredicto' })).toHaveCount(0);

  const visitante = await otraPersona();
  await abrir('verificacion', visitante);
  await visitante.getByRole('tab', { name: 'Noticias y rumores' }).click();
  const publica = await abrirFila(visitante, 'Verificaciones', new RegExp(titular));
  await expect(publica).toContainText(veredicto);
  await expect(publica).toContainText('la entidad a cargo lo desmintió');
});

test('OPE-17 · Validar una emergencia', async ({ page, abrir, entrar, otraPersona }) => {
  const nombre = 'Desborde inventado del río';
  const abrirEmergencias = async (donde: Page) => {
    await abrir('verificacion', donde);
    await donde.getByRole('tab', { name: 'Noticias y rumores' }).click();
    await donde.getByRole('group', { name: 'Verificación' }).getByRole('button', { name: /^Emergencias/ }).click();
  };
  await abrirEmergencias(page);
  await page.getByRole('button', { name: 'Registrar emergencia' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill(nombre);
  await page.getByRole('group', { name: /^Provincias afectadas/ }).getByRole('button', { name: 'Manabí' }).click();
  await page.getByLabel('Qué está pasando').fill('Texto inventado: el agua llegó a las casas de la orilla.');
  await page.getByLabel('Quién lo informa').fill('Municipio Inventado');
  await page.getByLabel('Enlace de la fuente').fill('https://example.com/boletin');
  await page.getByRole('button', { name: 'Enviar a validación' }).click();
  await expect(page.getByText(/espera de validación/).first()).toBeVisible();
  const visitante = await otraPersona();
  await abrir('alertas', visitante);
  await visitante.waitForLoadState('networkidle');
  await expect(main(visitante)).not.toContainText(nombre);

  const medio = await otraPersona();
  await entrar('official_media', medio);
  await abrirEmergencias(medio);
  await (await abrirFila(medio, 'Emergencias', new RegExp(nombre))).getByRole('button', { name: 'Validar como activa' }).click();
  await expect(medio.getByRole('button', { name: 'Validar como activa' })).toHaveCount(0);
  await visitante.reload();
  await expect(main(visitante)).toContainText(nombre);
});

test('OPE-18 · Publicar dónde se entrega ayuda', async ({ page, app, abrir, entrar, otraPersona, vigilante }) => {
  vigilante.permitir(new RegExp(`^422 PATCH /api/v1/centers/`));
  const slug = await crearCentro(app);
  const visitante = await otraPersona();
  const enPublico = async (sale: boolean) => {
    await abrir('donde-hay-ayuda', visitante);
    await visitante.waitForLoadState('networkidle');
    await expect(main(visitante).getByRole('listitem').filter({ hasText: NOMBRE_CENTRO })).toHaveCount(sale ? 1 : 0);
  };
  await enPublico(false);

  await abrir('panel');
  await entrar('coordinator');
  const abrirCentro = async () => {
    await abrir('solicitudes');
    await page.getByRole('button', { name: 'Actualizar un centro' }).click();
    await page.getByLabel('Centro', { exact: true }).selectOption(slug);
  };
  await abrirCentro();
  await expect(page.getByText('Este centro no sale como lugar para recibir ayuda.')).toBeVisible();
  const publicar = page.getByRole('button', { name: 'Publicar', exact: true });
  await expect(publicar).toBeDisabled();
  await page.getByRole('group', { name: 'Aquí se entrega' }).getByRole('checkbox', { name: 'Agua' }).check();
  await page.getByLabel('A qué hora se entrega').fill('De 9:00 a 13:00');
  await page.getByLabel('Qué hay que saber (opcional)').fill(`Pregunta al ${PRIVADO.telefono}`);
  await publicar.click();
  await expect(page.getByText('Quita los teléfonos y correos: este texto lo ve cualquiera.')).toBeVisible();
  await enPublico(false);
  await page.getByLabel('Qué hay que saber (opcional)').fill('Lleva tu botellón');
  await publicar.click();
  await expect(page.getByText('Publicado: ya sale en «Dónde hay ayuda».')).toBeVisible();
  await expect(page.getByText('Se ve en público', { exact: true })).toBeVisible();
  await enPublico(true);

  // Como si hubieran pasado dos días sin que nadie lo confirme.
  const { help } = (await app.api('GET', `/api/v1/centers/${slug}/help`, { rol: 'coordinator' })).body;
  const vencida = { ...help, current: false, confirmed_at: new Date(Date.now() - 48 * 3_600_000).toISOString() };
  await page.route(`**/api/v1/centers/${slug}/help`, (route) => route.fulfill({ json: { help: vencida } }));
  await abrirCentro();
  await expect(page.getByText('No se ve en público', { exact: true })).toBeVisible();
  await page.unroute(`**/api/v1/centers/${slug}/help`);
  await page.getByRole('button', { name: 'Sigue igual' }).click();
  await expect(page.getByText('Confirmado: vuelve a salir en «Dónde hay ayuda».')).toBeVisible();
  await expect(page.getByText('Se ve en público', { exact: true })).toBeVisible();

  await page.getByRole('group', { name: 'Estado del centro' }).getByRole('button', { name: 'Cerrado por ahora' }).click();
  await expect(page.getByText(/El centro está cerrado: vuelve a salir cuando lo abras\./)).toBeVisible();
  await enPublico(false);
  await page.getByRole('group', { name: 'Estado del centro' }).getByRole('button', { name: 'Activo' }).click();
  await expect(page.getByText('Guardado: activo.')).toBeVisible();
  await enPublico(true);
  await page.getByRole('button', { name: 'Ya no se entrega' }).click();
  await expect(page.getByText('Listo: ya no sale en «Dónde hay ayuda».')).toBeVisible();
  await enPublico(false);
});

test('OPE-26 · Confirmar la ayuda antes de que venza', async ({ page, app, entrar, abrir }) => {
  const slug = await crearCentro(app);
  const help = await publicarAyudaPorVencer(app, slug);
  await page.clock.install();
  await entrar('coordinator');
  await abrir('panel');
  const task = page.getByRole('list', { name: 'Por atender' }).getByRole('button', { name: /Confirmar la ayuda/ });
  await expect(task).toContainText(NOMBRE_CENTRO);
  await task.click();
  await expect(page.getByLabel('Centro', { exact: true })).toHaveValue(slug);
  const warning = page.getByText('La publicación está por vencer', { exact: true });
  await expect(warning).toBeVisible();
  const hours = page.getByLabel('A qué hora se entrega');
  await hours.fill('Otro horario sin guardar');
  await page.clock.fastForward(11 * 60_000);
  await expect(page.getByText('No se ve en público', { exact: true })).toBeVisible();
  await expect(warning).toHaveCount(0);
  await expect(hours).toHaveValue('Otro horario sin guardar');
  await page.getByRole('button', { name: 'Sigue igual' }).click();
  await expect(page.getByText('Se ve en público', { exact: true })).toBeVisible();
  await expect(warning).toHaveCount(0);
  await expect(hours).toHaveValue('Otro horario sin guardar');
  expect((await app.api('GET', `/api/v1/centers/${slug}/help`, { rol: 'coordinator' })).body.help.hours).toBe(help.hours);
  await abrir('panel');
  await expect(page.getByRole('list', { name: 'Por atender' })).toBeVisible();
  await expect(task).toHaveCount(0);
});

test('OPE-19 · Pedidos por cantón', async ({ page, app, abrir, entrar }) => {
  await crearPedido(app, { province: '', place: '', latitude: -0.95, longitude: -80.72 });
  await crearPedido(app, { topic: 'rescate', province: 'Manabí', place: 'Esquina inventada', latitude: -2.19, longitude: -79.89 });
  await crearPedido(app, { topic: 'medicina' });
  const fuera: string[] = [];
  page.on('request', (r) => { if (/80\.72|79\.89/.test(r.url() + (r.postData() ?? ''))) fuera.push(r.url()); });
  await entrar('coordinator');
  await abrir('reportes');

  const zona = page.getByLabel('Cantón', { exact: true });
  await expect(zona.getByRole('option')).toHaveText(['Todos (3)', 'Guayaquil, Guayas (1)', 'Manta, Manabí (1)', 'Sin cantón conocido (1)']);
  await zona.selectOption({ label: 'Manta, Manabí (1)' });
  await expect(bandeja(page).getByRole('listitem').filter({ hasText: 'Pide ayuda' })).toHaveCount(1);
  const deManta = await abrirFila(page, 'Pedidos y reportes', /Agua o comida/);
  await expect(deManta).toContainText('Cantón Manta, Manabí');
  await deManta.getByRole('button', { name: 'Resuelto' }).click();
  await expect(page.getByText('No hay pedidos pendientes en esta zona')).toBeVisible();

  await zona.selectOption({ label: 'Guayaquil, Guayas (1)' });
  const deGuayaquil = await abrirFila(page, 'Pedidos y reportes', /Rescate/);
  await expect(deGuayaquil).toContainText('Escribió Manabí, pero el punto del mapa cae en Guayas');
  await zona.selectOption({ label: 'Sin cantón conocido (1)' });
  await expect(await abrirFila(page, 'Pedidos y reportes', /Medicinas/)).not.toContainText('Zona según el mapa');
  // La ubicación de una familia no sale del panel
  expect(fuera).toEqual([]);
});

test('OPE-20 · Ver y quitar el punto antes de aprobar', async ({ page, app, abrir, entrar }) => {
  const titulo = 'Acopio inventado con punto en Manta';
  const created = await app.api('POST', '/api/v1/intake', {
    body: {
      raw_input: titulo, category: 'acopio', province: 'Pichincha', city: 'Quito',
      address_or_ref: 'Calle Inventada 13', source_url: 'https://example.org/acopio-punto-en-manta',
      latitude: -0.95, longitude: -80.73,
    },
  });
  expect(created.status, created.texto).toBe(201);
  const codigo = created.body.item.code as string;
  await entrar('coordinator');
  await abrir('reportes');
  await page.getByRole('tab', { name: /^Por revisar/ }).click();
  const fila = await abrirFila(page, 'Información por revisar', titulo);
  await expect(fila.getByText('Punto en el mapa', { exact: true })).toBeVisible();
  await expect(fila.getByRole('link', { name: /Ver el punto en el mapa/ })).toHaveAttribute(
    'href',
    'https://www.google.com/maps/search/?api=1&query=-0.95,-80.73',
  );
  await expect(fila.getByRole('button', { name: 'Aprobar y publicar' })).toBeVisible();

  await fila.getByRole('button', { name: 'Quitar punto' }).click();
  await expect(page.getByText(`Quitamos el punto de ${codigo}.`)).toBeVisible();
  const despues = await abrirFila(page, 'Información por revisar', titulo);
  await expect(despues.getByText('Punto en el mapa', { exact: true })).toHaveCount(0);
  await expect(despues.getByRole('link', { name: /Ver el punto en el mapa/ })).toHaveCount(0);
  const { body } = await app.api('GET', '/api/v1/intake?curation_state=en_cola', { rol: 'coordinator' });
  const item = body.items.find((i: { id: string }) => i.id === created.body.item.id);
  expect([item.latitude, item.longitude]).toEqual([null, null]);
});

/** Un PDF de una página con cada texto en su lugar, como la tabla del informe. */
function pdfDePrueba(textos: [x: number, y: number, texto: string][]): Buffer {
  const dibujo = textos.map(([x, y, t]) => `BT /F1 8 Tf 1 0 0 1 ${x} ${600 - y} Tm (${t}) Tj ET`).join('\n');
  const partes = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 800 600]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
    `<</Length ${dibujo.length}>>\nstream\n${dibujo}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const lugares = partes.map((parte, i) => {
    const lugar = pdf.length;
    pdf += `${i + 1} 0 obj\n${parte}\nendobj\n`;
    return `${String(lugar).padStart(10, '0')} 00000 n \n`;
  });
  const tabla = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${lugares.join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${tabla}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

test('OPE-21 · Leer un boletín en PDF', async ({ page, app, abrir, entrar }) => {
  const fila = (y: number, n: number, lugar: string, nombre: string, resto: string): [number, number, string][] =>
    [[20, y, String(n)], [40, y, lugar], [260, y, 'Albergue temporal'], [360, y, nombre], [560, y, '2026-12-24'], [640, y, resto]];
  const boletin = pdfDePrueba([
    [20, 40, 'Se han activado 4 alojamientos temporales'],
    [20, 60, 'Alojamientos temporales abiertos'],
    ...fila(80, 1, 'Guayas Milagro Milagro', 'U.E. 17 de Septiembre', '80 243'),
    ...fila(100, 2, 'Manabí Chone Convento', 'Escuela Inventada Aurora', '5 21'),
    ...fila(120, 3, 'Los Ríos Vinces Antonio Sotomayor', 'Casa Inventada Horizonte', '3 9'),
    [20, 160, 'Alojamientos temporales cerrados'],
    ...fila(180, 1, 'Guayas Balzar Balzar', 'Albergue Dauvin', '2026-12-26'),
  ]);
  const enviado: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST') enviado.push(`${new URL(r.url()).pathname} ${r.postData() ?? ''}`); });

  await entrar('coordinator');
  await abrir('reportes');
  await page.getByRole('tab', { name: 'Agregar' }).click();
  await page.getByLabel('Boletín en PDF', { exact: true }).setInputFiles({ name: 'informe.pdf', mimeType: 'application/pdf', buffer: boletin });

  // Anuncia 4 y trae 3: lo dice en vez de darlo por completo
  await expect(page.getByText('El boletín dice 4 albergues abiertos y leímos 3')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Cerraron y siguen publicados' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('list', { name: 'Cerraron y siguen publicados' })).toContainText('Albergue Dauvin');
  const faltan = page.getByRole('group', { name: 'Abiertos que no están publicados' });
  await expect(faltan.getByRole('checkbox')).toHaveCount(2);
  await expect(faltan).toContainText('Convento, Chone, Manabí. 21 personas');
  expect(enviado.filter((r) => !r.includes('/auth/'))).toEqual([]);

  await faltan.getByRole('checkbox', { name: /Horizonte/ }).uncheck();
  await faltan.getByRole('button', { name: 'Enviar 1 a revisión' }).click();
  await expect(page.getByText('Pega el enlace del boletín. Cada dato lleva su fuente.')).toBeVisible();
  await faltan.getByLabel('Enlace del boletín').fill('https://example.org/informe.pdf');
  await faltan.getByRole('button', { name: 'Enviar 1 a revisión' }).click();
  await expect(page.getByText('Enviamos 1 albergue a «Por revisar».')).toBeVisible();
  await expect(faltan.getByRole('checkbox')).toHaveCount(1);

  const { body } = await app.api('GET', '/api/v1/intake?curation_state=en_cola', { rol: 'coordinator' });
  const nuevos = body.items.filter((i: { title: string }) => /Inventada (Aurora|Horizonte)/.test(i.title));
  expect(nuevos).toHaveLength(1);
  expect(nuevos[0]).toMatchObject({
    category: 'albergue', province: 'Manabí', city: 'Chone', curation_state: 'en_cola',
    raw_text: 'Albergue: Escuela Inventada Aurora\nAbierto desde el 2026-12-24, según el boletín. Acogía a 21 personas de 5 familias.',
    sources: [{ url: 'https://example.org/informe.pdf#page=1&fila=2' }],
  });
});

test('OPE-22 · Leer el texto de la foto de un afiche', async ({ page, app, abrir, entrar }) => {
  const foto = async (html: string) => {
    const hoja = await page.context().newPage();
    await hoja.setViewportSize({ width: 1000, height: 700 });
    await hoja.setContent(`<body style="margin:60px;font:44px/1.5 sans-serif;color:#111;background:#fff">${html}</body>`);
    const buffer = await hoja.screenshot({ type: 'png' });
    await hoja.close();
    return { name: 'afiche.png', mimeType: 'image/png', buffer };
  };
  const fuera: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST') fuera.push(new URL(r.url()).pathname); });
  const conPermiso = new Set<string>();
  const sinPermiso = new Set<string>();
  page.context().on('response', (r) => {
    const { pathname } = new URL(r.url());
    (r.headers()['content-security-policy']?.includes('wasm-unsafe-eval') ? conPermiso : sinPermiso).add(pathname);
  });

  const elegir = page.locator('input[type=file][accept^="image/jpeg"]');
  await entrar('coordinator');
  await abrir('reportes');
  await page.getByRole('tab', { name: 'Agregar' }).click();
  await elegir.setInputFiles(await foto('Centro de acopio en Portoviejo<br>Reciben agua y frazadas<br>De ocho a cinco de la tarde'));
  await page.getByRole('button', { name: 'Leer el texto de la foto' }).click();
  const texto = page.getByLabel('Lo que dice el afiche', { exact: true });
  await expect(texto).toHaveValue(/Centro de acopio en Portoviejo\nReciben agua y frazadas/, { timeout: 30_000 });
  await expect(page.getByText('Revisa «Lo que dice el afiche»')).toBeVisible();
  // El permiso para ejecutar el lector va solo en su archivo, nunca en la página
  expect([...conPermiso]).toEqual([expect.stringMatching(/^\/assets\/worker\.min-[\w-]+\.js$/)]);
  expect(sinPermiso).toContain('/');
  expect(fuera.filter((r) => !r.includes('/auth/'))).toEqual([]);

  await page.getByLabel('Enlace, mensaje o lugar').fill('Acopio inventado del afiche');
  await page.getByRole('button', { name: 'Enviar a revisión', exact: true }).click();
  await expect.poll(async () => {
    const { body } = await app.api('GET', '/api/v1/intake?curation_state=en_cola', { rol: 'coordinator' });
    return body.items.find((i: { title: string }) => i.title === 'Acopio inventado del afiche')?.ocr_text ?? '';
  }).toContain('Reciben agua y frazadas');

  // Una foto sin letras no llena nada
  await page.getByRole('tab', { name: 'Agregar' }).click();
  await elegir.setInputFiles(await foto(''));
  await page.getByRole('button', { name: 'Leer el texto de la foto' }).click();
  await expect(page.getByText('No encontramos texto en la foto')).toBeVisible({ timeout: 30_000 });
  await expect(texto).toHaveValue('');
});
