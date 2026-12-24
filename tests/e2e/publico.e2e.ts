import fs from 'node:fs/promises';
import { expect, test } from './soporte/base.ts';
import { CENTRO, crearCentro, llenarPedido, NOMBRE_CENTRO, pedidos, PRIVADO, publicarAyuda, subirFoto } from './soporte/datos.ts';

const PAGINAS = {
  '': '¿Qué necesitas?', ayuda: 'Necesito ayuda', 'donde-hay-ayuda': 'Dónde hay ayuda', donar: 'Quiero donar', reportar: 'Reportar', mapa: 'Mapa de la emergencia', datos: 'Datos de la emergencia',
  vias: 'Mapa de la emergencia', albergues: 'Mapa de la emergencia', alertas: 'Mapa de la emergencia', necesidades: 'Mapa de la emergencia',
  provincias: 'Tu provincia', 'ya-ayude': 'Ya ayudé', muro: 'Así estamos ayudando', 'quienes-somos': /./, terminos: 'Términos de uso', privacidad: 'Política de privacidad',
} as const;

test('PUB-01 · Portada', async ({ page, abrir }) => {
  await abrir();
  const opciones = page.getByRole('navigation', { name: 'Qué quieres hacer' });
  for (const [enlace, titulo] of [
    [opciones.getByRole('link', { name: /^Necesito ayuda/ }), 'Necesito ayuda'],
    [opciones.getByRole('link', { name: /^Quiero donar/ }), 'Quiero donar'],
    [opciones.getByRole('link', { name: /^Reportar/ }), 'Reportar'],
    [page.getByRole('main').getByRole('link', { name: /^Dónde hay ayuda/ }), 'Dónde hay ayuda'],
    [page.getByRole('main').getByRole('link', { name: /^Ver el mapa de la emergencia/ }), 'Mapa de la emergencia'],
  ] as const) {
    await enlace.click();
    await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: /911/ })).toHaveAttribute('href', 'tel:911');
    await page.getByRole('banner').getByRole('link', { name: /^ayudaecuador/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: '¿Qué necesitas?' })).toBeVisible();
  }
  const situacion = page.getByRole('region', { name: 'Cómo está la situación' });
  await situacion.scrollIntoViewIfNeeded();
  await expect(situacion.getByText('Cargando…')).toBeHidden();
  await expect(situacion.getByRole('link').first()).toBeVisible();
});

test('PUB-02 · Pedir ayuda', async ({ page, app, abrir }) => {
  await abrir('ayuda');
  await llenarPedido(page, PRIVADO.detalle);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  const titulo = page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' });
  await expect(titulo).toBeFocused();
  const codigo = (await page.locator('.pub-code').innerText()).trim();
  expect(codigo).toMatch(/^AY-[A-Z0-9]{8}$/);
  const lista = await pedidos(app);
  expect(lista).toHaveLength(1);
  expect(lista[0]).toMatchObject({
    id: codigo, kind: 'ayuda', topic: 'agua_comida', province: 'Manabí', place: PRIVADO.lugar, phone: PRIVADO.telefono, details: PRIVADO.detalle, status: 'nuevo',
  });
});

test('PUB-03 · Errores del formulario de ayuda', async ({ page, app, abrir }) => {
  await abrir('ayuda');
  const enviar = page.getByRole('button', { name: 'Pedir ayuda' });
  await enviar.click();
  for (const error of [
    'Elige una opción.', 'Elige la provincia, o usa tu ubicación.', 'Escribe el barrio, la calle o un lugar conocido.', 'Escribe un teléfono para poder comunicarnos.',
    'Marca que aceptas el uso de tus datos para pedir ayuda.',
  ]) await expect(page.getByText(error)).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('name'))).toBe('topic');

  await page.getByRole('radio', { name: 'Agua o comida' }).check({ force: true });
  await expect(page.getByText('Elige una opción.')).toBeHidden();
  await enviar.click();
  await expect(page.getByLabel('Provincia', { exact: true })).toBeFocused();
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await page.getByLabel('Lugar', { exact: true }).fill(PRIVADO.lugar);
  await page.getByLabel('Tu teléfono', { exact: true }).fill('0990');
  await enviar.click();
  await expect(page.getByText('Revisa el número: le faltan o le sobran dígitos.')).toBeVisible();
  await expect(page.getByLabel('Tu teléfono', { exact: true })).toBeFocused();
  expect(await pedidos(app)).toHaveLength(0);

  await page.getByLabel('Tu teléfono', { exact: true }).fill(PRIVADO.telefono);
  await page.getByRole('checkbox', { name: /^Acepto que usen mis datos para coordinar la ayuda y contactarme,/ }).check();
  await enviar.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  expect(await pedidos(app)).toHaveLength(1);
});

test('PUB-04 · Reportar con foto', async ({ page, app, abrir }) => {
  await abrir('reportar');
  await page.getByRole('radio', { name: 'Vía cerrada' }).check({ force: true });
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await page.getByLabel('Lugar', { exact: true }).fill(PRIVADO.lugar);
  const enviar = page.getByRole('button', { name: 'Enviar reporte' });
  await enviar.click();
  await expect(page.getByText('Escribe qué pasa o sube una foto.')).toBeVisible();
  await subirFoto(page);
  await expect(page.getByRole('main').getByRole('img')).toHaveCount(1);
  await page.getByRole('checkbox', { name: /^Acepto que usen mis datos para confirmar el daño/ }).check();
  await enviar.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu reporte' })).toBeVisible();

  const [reporte] = await pedidos(app);
  expect(reporte).toMatchObject({ kind: 'reporte', topic: 'via_cerrada' });
  expect(reporte.photos).toHaveLength(1);
  const foto = `/api/v1/quick-reports/${reporte.id}/photos/0`;
  expect((await app.api('GET', foto)).status).toBe(401);
  expect((await app.api('GET', foto, { rol: 'coordinator' })).status).toBe(200);
});

test('PUB-05 · Usar mi ubicación', async ({ page, context, app, abrir }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -0.95, longitude: -80.72, accuracy: 20 });
  await abrir('ayuda');
  await page.getByRole('radio', { name: 'Agua o comida' }).check({ force: true });
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  await expect(page.getByText('Tenemos tu ubicación')).toBeVisible();
  await expect(page.getByLabel('Provincia', { exact: true })).toBeHidden();
  await page.getByLabel('Tu teléfono', { exact: true }).fill(PRIVADO.telefono);
  await page.getByRole('checkbox', { name: /^Acepto que usen mis datos para coordinar la ayuda/ }).check();
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  expect((await pedidos(app))[0]).toMatchObject({ latitude: -0.95, longitude: -80.72 });

  await context.clearPermissions();
  await abrir('donar');
  await abrir('ayuda');
  await page.getByRole('button', { name: 'Usar mi ubicación' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Elige la provincia y escribe el lugar.' })).toBeVisible();
  await expect(page.getByLabel('Provincia', { exact: true })).toBeVisible();
});

test('PUB-06 · Peligro y albergues', async ({ page, abrir }) => {
  await abrir('ayuda');
  await page.getByRole('radio', { name: 'Rescate o evacuación' }).check({ force: true });
  const alerta = page.getByRole('alert').filter({ hasText: 'Para un rescate, llama primero al 911' });
  await expect(alerta.getByRole('link', { name: /911/ })).toHaveAttribute('href', 'tel:911');
  await page.getByRole('radio', { name: 'Un lugar donde dormir' }).check({ force: true });
  await expect(alerta).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Albergues que conocemos' })).toBeVisible();
});

test('PUB-07 · Ver a dónde donar', async ({ page, context, app, abrir }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -2.9, longitude: -79.0, accuracy: 20 });
  await abrir('donar');
  await page.getByLabel('O elige tu provincia').selectOption('Manabí');
  const lista = page.getByRole('region', { name: 'Centros en Manabí' });
  await expect(lista).toBeVisible();
  const { body } = await app.api('GET', '/api/public/centers');
  const deManabi = body.centers.filter((c: { province: string }) => c.province === 'Manabí');
  const primeros = await lista.getByRole('list').first().locator(':scope > li').allInnerTexts();
  expect(primeros.length).toBe(Math.min(5, deManabi.length));
  for (const texto of primeros) expect(texto).toContain('Manabí');

  await page.getByLabel('O elige tu provincia').selectOption('');
  await page.getByRole('button', { name: 'Cerca de mí' }).click();
  const cercanos = page.getByRole('region', { name: 'Los más cercanos a ti' });
  await expect(cercanos.getByRole('list').first().locator(':scope > li').first()).toContainText('Azuay');
});

test('PUB-08 · Mapa y sus capas', async ({ page, abrir }, info) => {
  const pedidas: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/geo/')) pedidas.push(r.url().split('/').at(-1)!); });
  for (const [hash, capa] of [
    ['mapa', 'Centros de donación'], ['albergues', 'Albergues'], ['vias', 'Vías afectadas'], ['alertas', 'Alertas'], ['necesidades', 'Lo que se necesita'],
  ] as const) {
    await abrir(hash);
    await expect(page.getByRole('radio', { name: capa })).toBeChecked();
    await expect(page.getByRole('region', { name: capa }).getByRole('listitem').first()).toBeVisible();
  }
  await page.getByRole('radio', { name: 'Vías afectadas' }).check({ force: true });
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(page.getByRole('region', { name: 'Vías afectadas en Manabí' }).getByRole('listitem').first()).toBeVisible();

  if (info.project.name === 'celular') await page.getByRole('button', { name: /^Ver (el )?mapa/ }).click();
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeAttached();

  // Los límites: solo los de la provincia elegida
  const limites = page.locator('.leaflet-limites-pane path');
  await expect(limites.first()).toBeAttached();
  expect(pedidas).toEqual(['13.geojson']);
  const lienzo = (await page.locator('.leaflet-container').boundingBox())!;
  await page.locator('.leaflet-container').click({ position: { x: lienzo.width / 2, y: lienzo.height * 0.6 } });
  await expect(page.locator('.pub-map-place')).toHaveText(/^Cantón .+(Parroquia|cabecera)/);
  await page.getByLabel('Provincia', { exact: true }).selectOption('');
  await expect(limites).toHaveCount(0);
  await expect(page.locator('.leaflet-container')).toBeVisible();

  // La zona de una alerta: el cantón que nombra la fuente, o la provincia entera si no nombra ninguno
  await page.getByRole('radio', { name: 'Alertas' }).check({ force: true });
  await expect(page.getByText('Elige una alerta de la lista para ver su zona.')).toBeVisible();
  const zona = page.locator('.leaflet-zona-pane path');
  const alerta = async (titulo: RegExp) => {
    const fila = page.getByRole('button', { name: titulo });
    if (!await fila.count()) await page.getByRole('button', { name: /^Ver más/ }).click();
    await fila.click();
  };
  await alerta(/Desbordamiento del río Burro/);
  await expect(page.getByText(/^En color: Cantón Manta\. Lo que queda sin color/)).toBeVisible();
  await expect(zona).toHaveCount(2);
  await alerta(/COE Nacional: lluvias intensas/);
  await expect(page.getByText(/La fuente no nombra cantones/)).toBeVisible();
  await alerta(/COE Nacional: lluvias intensas/);
  await expect(zona).toHaveCount(0);
  if (info.project.name === 'celular') {
    await page.getByRole('button', { name: /^Ocultar (el )?mapa/ }).click();
    await expect(page.locator('.leaflet-container')).toBeHidden();
  }
});

test('PUB-19 · Ver la zona de una alerta del registro', async ({ page, abrir }, info) => {
  const pedidas: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/geo/parroquias/')) pedidas.push(r.url().split('/').at(-1)!); });
  await abrir('alertas');
  if (info.project.name === 'celular') await page.getByRole('button', { name: /^Ver (el )?mapa/ }).click();
  await expect(page.locator('.leaflet-container')).toBeVisible();
  const zona = page.locator('.leaflet-zona-pane path');
  const alerta = async (titulo: RegExp) => {
    const fila = page.getByRole('button', { name: titulo });
    while (!await fila.count()) await page.getByRole('button', { name: /^Ver más/ }).click();
    await fila.click();
  };

  // La ciudad del registro es un cantón: se pinta ese cantón y solo se baja su provincia
  await alerta(/Inundación del terminal y techos dañados en Babahoyo/);
  await expect(page.getByText(/^En color: Cantón Babahoyo\. Lo que queda sin color/)).toBeVisible();
  await expect(zona.first()).toBeAttached();
  expect(pedidas).toEqual(['12.geojson']);

  // Nombra lugares de dos provincias y el registro tiene una: no se pinta una parte como si fuera todo
  await alerta(/Evacuación y conectividad en Esmeraldas y Santo Domingo/);
  await expect(zona).toHaveCount(0);
  await expect(page.getByText('Lee en la lista a qué lugares se refiere esta alerta.')).toBeVisible();
});

test('PUB-09 · Contar que ayudé', async ({ page, app, abrir }) => {
  await abrir('ya-ayude');
  const enviar = page.getByRole('button', { name: 'Enviar', exact: true });
  await enviar.click();
  for (const error of ['Elige una opción.', 'Cuenta qué entregaste.', 'Elige la provincia.', 'Sube al menos una foto de la entrega.', 'Marca que aceptas el uso de tus datos para enviar tu publicación.']) {
    await expect(page.getByText(error)).toBeVisible();
  }
  await page.getByRole('radio', { name: 'Ayudé directo a la gente' }).check({ force: true });
  await page.getByLabel('¿Qué entregaste?').fill(PRIVADO.textoMuro);
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await subirFoto(page);
  await enviar.click();
  await expect(page.getByText('Marca esta casilla para poder enviar las fotos.')).toBeVisible();
  await page.getByRole('checkbox', { name: /Las personas que salen están de acuerdo/ }).check();
  await page.getByRole('checkbox', { name: /^Acepto que usen mis datos para mostrar cómo se está ayudando/ }).check();
  await expect(page.getByText('Marca que aceptas el uso de tus datos para enviar tu publicación.')).toBeHidden();
  await enviar.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gracias por ayudar' })).toBeVisible();

  await abrir('muro');
  await expect(page.getByText('Todavía no hay nada publicado')).toBeVisible();
  const { body } = await app.api('GET', '/api/v1/muro/equipo', { rol: 'coordinator' });
  expect(body.posts).toHaveLength(1);
});

test('PUB-10 · Términos y privacidad', async ({ page, context, abrir }) => {
  for (const hash of ['terminos', 'privacidad']) {
    await abrir(hash);
    const indice = page.getByRole('region', { name: 'Índice' }).getByRole('button');
    const ultimo = indice.last();
    const titulo = (await ultimo.innerText()).trim();
    await ultimo.click();
    const parte = page.getByRole('heading', { level: 2, name: titulo });
    await expect(parte).toBeFocused();
    await expect(parte).toBeInViewport();
    expect(new URL(page.url()).hash).toBe(`#${hash}`);
  }
  await abrir('ayuda');
  await page.getByLabel('Lugar', { exact: true }).fill(PRIVADO.lugar);
  const [otra] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('main').getByRole('link', { name: 'Términos de uso' }).click(),
  ]);
  await expect(otra.getByRole('heading', { level: 1, name: 'Términos de uso' })).toBeVisible();
  await expect(page.getByLabel('Lugar', { exact: true })).toHaveValue(PRIVADO.lugar);
});

test('PUB-11 · Enlaces directos y botón Atrás', async ({ page, abrir }) => {
  const pestanas = new Set<string>();
  for (const [hash, titulo] of Object.entries(PAGINAS)) {
    // Desde otra página, para que sea una apertura directa y no un cambio de vista
    await page.goto('about:blank');
    await abrir(hash);
    await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
    pestanas.add(await page.title());
  }
  expect(pestanas.size, 'cada página tiene su propio título en la pestaña').toBe(Object.keys(PAGINAS).length);

  const titulo = (name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const pie = page.getByRole('contentinfo');
  await abrir();
  await pie.getByRole('link', { name: 'Así estamos ayudando' }).click();
  await titulo('Así estamos ayudando');
  await pie.getByRole('link', { name: 'Tu provincia' }).click();
  await titulo('Tu provincia');
  await page.goBack();
  await titulo('Así estamos ayudando');
  await page.goBack();
  await titulo('¿Qué necesitas?');
  await page.goForward();
  await titulo('Así estamos ayudando');
});

test('PUB-12 · Información para todos', async ({ page, abrir }) => {
  await abrir('provincias');
  await expect(page.getByRole('list', { name: 'Resumen de Ecuador' })).toBeVisible();
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(page.getByRole('list', { name: 'Resumen de Manabí' })).toBeVisible();
  if (test.info().project.name === 'celular') {
    const mapa = page.getByRole('region', { name: 'Mapa de provincias' });
    const alertas = page.getByRole('heading', { name: /^Alertas activas/ });
    expect((await alertas.boundingBox())!.y).toBeLessThan((await mapa.boundingBox())!.y);
    await page.getByRole('link', { name: 'Ver en el mapa' }).click();
    await expect(mapa).toBeInViewport();
    await expect(mapa).toBeFocused();
  }

  await abrir('datos');
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar todo (CSV)' }).click()]);
  expect(descarga.suggestedFilename()).toMatch(/\.csv$/);
  const filas = (await fs.readFile((await descarga.path())!, 'utf8')).trim().split('\n');
  expect(filas.length).toBeGreaterThan(50);

  await abrir('quienes-somos');
  await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible();
});

test('PUB-13 · Pedir mis datos personales', async ({ page, app, abrir }) => {
  await abrir();
  await page.getByRole('button', { name: 'Tus datos y derechos' }).click();
  const ventana = page.getByRole('dialog', { name: 'Privacidad de datos' });
  await ventana.getByLabel('Nombre completo').fill('Tito Titular');
  await ventana.getByLabel('Correo para responderte').fill(PRIVADO.correoDerechos);
  await ventana.getByLabel('Explica tu solicitud').fill(PRIVADO.textoDerechos);
  await ventana.getByRole('checkbox', { name: /Los datos son míos/ }).check();
  await ventana.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(ventana.getByText(/Tu código es ARCO-EC-\d{8}-/)).toBeVisible();
  const { body } = await app.api('GET', '/api/admin/lopdp/arco-requests', { rol: 'super_admin' });
  expect(body.requests).toHaveLength(1);
  expect(body.requests[0].requester_email).toBe(PRIVADO.correoDerechos);
});

test('PUB-14 · El borrador no se pierde', async ({ page, abrir }) => {
  await abrir('ayuda');
  await llenarPedido(page, PRIVADO.detalle);
  const inicio = page.getByRole('heading', { level: 1, name: '¿Qué necesitas?' });
  await page.getByRole('banner').getByRole('link', { name: /^ayudaecuador/ }).click();
  await expect(inicio).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue(PRIVADO.detalle);
  await expect(page.getByLabel('Tu teléfono', { exact: true })).toHaveValue(PRIVADO.telefono);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  await page.getByRole('link', { name: 'Volver al inicio' }).click();
  await expect(inicio).toBeVisible();
  await abrir('ayuda');
  await expect(page.getByLabel('Tu teléfono', { exact: true })).toHaveValue('');
});

test('PUB-15 · Saber dónde hay ayuda', async ({ page, context, app, abrir }, info) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -0.1, longitude: -78.48, accuracy: 20 });
  await publicarAyuda(app, await crearCentro(app));
  await publicarAyuda(app, CENTRO, { types: ['salud'], notes: '' });
  await crearCentro(app, 'Centro Inventado que solo recibe');

  await abrir('donde-hay-ayuda');
  const elegir = (que: string) => page.getByRole('group', { name: 'Qué necesitas' }).locator('label', { hasText: que }).click();
  const lista = (nombre: string | RegExp) => page.getByRole('region', { name: nombre }).getByRole('listitem');
  await expect(lista('Lugares a donde puedes ir').filter({ hasText: NOMBRE_CENTRO })).toHaveCount(1);
  await expect(page.getByRole('main')).not.toContainText('Centro Inventado que solo recibe');

  await elegir('Agua');
  await expect(lista('Dónde hay agua')).toHaveCount(1);
  await lista('Dónde hay agua').getByRole('button').click();
  const lugar = lista('Dónde hay agua').first();
  for (const texto of ['Agua y comida', 'Calle Inventada 13', 'Todos los días, de 9:00 a 13:00', 'Lleva tu botellón inventado.', 'hace menos de 1 hora']) await expect(lugar).toContainText(texto);
  await expect(lugar.getByRole('link', { name: /^Cómo llegar/ })).toHaveAttribute('href', /google\.com\/maps\/dir/);

  await elegir('Todo');
  await page.getByRole('button', { name: 'Cerca de mí' }).click();
  await expect(lista(/cerca de ti$/).first()).toContainText('Quito');
  if (info.project.name === 'celular') await page.getByRole('button', { name: 'Ver mapa' }).click();
  const mapa = page.getByRole('region', { name: 'Mapa: dónde hay ayuda' });
  // Hay albergues reales en Manta: el centro de prueba puede salir dentro de un grupo, que se toca para acercar.
  const pin = mapa.getByTitle(NOMBRE_CENTRO, { exact: true });
  const grupo = mapa.getByTitle(new RegExp(`^\\d+ lugares: .*${NOMBRE_CENTRO}`));
  for (let i = 0; i < 3 && !(await pin.isVisible()); i++) {
    await expect(pin.or(grupo)).toBeVisible();
    if (await grupo.isVisible()) await grupo.click();
  }
  await pin.click();
  // En el celular lo dice la tarjeta del mapa; en la computadora se abre su fila, al lado.
  const elegido = info.project.name === 'celular' ? mapa.getByRole('status') : lista(/cerca de ti$/).filter({ hasText: NOMBRE_CENTRO });
  for (const texto of ['Agua y comida', 'Todos los días, de 9:00 a 13:00']) await expect(elegido).toContainText(texto);

  await page.getByLabel('Provincia', { exact: true }).selectOption('Loja');
  await elegir('Salud');
  await expect(page.getByText('Todavía no tenemos lugares confirmados con atención de salud en Loja.')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Necesito ayuda' })).toBeVisible();
});

test('PUB-16 · Ver lugares antes de pedir ayuda', async ({ page, app, abrir }) => {
  await publicarAyuda(app, await crearCentro(app));
  await abrir('ayuda');
  await llenarPedido(page);
  const cerca = page.getByRole('region', { name: 'Dónde hay agua o comida' });
  await expect(cerca.getByRole('listitem')).toHaveCount(1);
  await cerca.getByRole('button', { name: new RegExp(NOMBRE_CENTRO) }).click();
  await expect(cerca).toContainText('Todos los días, de 9:00 a 13:00');

  await page.getByLabel('Provincia', { exact: true }).selectOption('Loja');
  await expect(cerca).toBeHidden();
  await expect(page.getByText('No tenemos lugares confirmados con agua o comida en Loja. Envía tu pedido igual.')).toBeVisible();
  await page.getByRole('radio', { name: 'Medicinas o salud' }).check();
  await expect(page.getByText('No tenemos lugares confirmados con atención de salud en Loja. Envía tu pedido igual.')).toBeVisible();

  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  expect((await pedidos(app))[0]).toMatchObject({ topic: 'medicina', province: 'Loja' });
});

test('PUB-17 · Saber cómo funciona «Dónde hay ayuda»', async ({ page, app, abrir }) => {
  await publicarAyuda(app, await crearCentro(app));
  await abrir('donde-hay-ayuda');
  const explica = page.getByRole('region', { name: 'Cómo funciona esta lista' });
  await expect(explica).toContainText('No los publica cualquiera');
  await expect(explica).toContainText('36 horas');
  const agregar = page.getByRole('region', { name: '¿Tu centro entrega ayuda?' });
  await expect(agregar.getByRole('listitem')).toHaveCount(3);
  // El paso 3 se llama igual en el panel.
  await expect(agregar).toContainText('Qué entrega a la gente');
  await agregar.getByRole('link', { name: 'Registrar mi centro' }).click();
  await expect(page.getByRole('heading', { name: 'Registrar un centro' })).toBeVisible();
  await expect(page.getByLabel('Nombre del centro')).toBeVisible();
});
