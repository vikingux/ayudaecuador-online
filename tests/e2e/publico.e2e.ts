import fs from 'node:fs/promises';
import { readCantonPoints } from '../../server/rainForecast.ts';
import { LOPDP_CONSENT_VERSION } from '../../src/types/consent.ts';
import { PUBLIC_ORIGIN } from '../../src/lib/publicSite.ts';
import { expect, test } from './soporte/base.ts';
import { CENTRO, crearCentro, llenarPedido, NOMBRE_CENTRO, pedidos, PRIVADO, publicarAyuda, subirFoto } from './soporte/datos.ts';

const PAGINAS = {
  '': '¿Qué necesitas?', ayuda: 'Necesito ayuda', seguimiento: 'Consultar mi pedido', 'donde-hay-ayuda': 'Dónde hay ayuda', donar: 'Quiero donar', 'mi-donacion': 'Un QR para tu donación', reportar: 'Reportar', mapa: 'Qué está pasando', datos: 'Datos de la emergencia',
  vias: 'Qué está pasando', lluvia: 'Qué está pasando', albergues: 'Qué está pasando', alertas: 'Qué está pasando', necesidades: 'Dónde hace falta ayuda',
  provincias: 'Tu provincia', 'ya-ayude': 'Ya ayudé', muro: 'Así estamos ayudando', 'quienes-somos': /./, terminos: 'Términos de uso', privacidad: 'Política de privacidad',
} as const;

test('PUB-01 · Portada', async ({ page, abrir }, info) => {
  await abrir();
  const opciones = page.getByRole('navigation', { name: 'Qué quieres hacer' });
  for (const [enlace, titulo] of [
    [opciones.getByRole('link', { name: /^Necesito ayuda/ }), 'Necesito ayuda'],
    [opciones.getByRole('link', { name: /^Quiero donar/ }), 'Quiero donar'],
    [opciones.getByRole('link', { name: /^Reportar/ }), 'Reportar'],
    [page.getByRole('main').getByRole('link', { name: /^Consultar mi pedido/ }), 'Consultar mi pedido'],
    [page.getByRole('main').getByRole('link', { name: /^Dónde hay ayuda/ }), 'Dónde hay ayuda'],
    // En el teléfono está en el menú de abajo; en pantalla grande, en el de arriba
    [page.getByRole('link', { name: 'Información', exact: true }), 'Qué está pasando'],
  ] as const) {
    await enlace.click();
    await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('link', { name: /911/ })).toHaveAttribute('href', 'tel:911');
    await page.getByRole('banner').getByRole('link', { name: /^ayudaecuador/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: '¿Qué necesitas?' })).toBeVisible();
  }
  // El menú de abajo es solo del teléfono, y se quita al llenar un formulario
  const menu = page.getByRole('navigation', { name: 'Menú' });
  await expect(menu).toBeVisible({ visible: info.project.name === 'celular' });
  if (info.project.name === 'celular') await expect(menu.getByRole('link', { name: 'Ayuda' })).toHaveAttribute('aria-current', 'page');
  // La portada tiene las dos partes del menú, con los mismos nombres
  await expect(page.getByRole('region', { name: 'Ayuda', exact: true })).toBeVisible();
  const situacion = page.getByRole('region', { name: 'Información' });
  await situacion.scrollIntoViewIfNeeded();
  await expect(situacion.getByText('Cargando…')).toHaveCount(0);
  await expect(situacion.getByRole('link').first()).toBeVisible();
  await opciones.getByRole('link', { name: /^Necesito ayuda/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Necesito ayuda' })).toBeVisible();
  await expect(menu).toBeHidden();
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
  expect(reporte).toMatchObject({ kind: 'reporte', topic: 'via_cerrada', consent: { version: LOPDP_CONSENT_VERSION } });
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
    ['mapa', 'Vías afectadas'], ['albergues', 'Albergues'], ['alertas', 'Alertas'], ['necesidades', 'Lo que se necesita'], ['vias', 'Vías afectadas'],
  ] as const) {
    await abrir(hash);
    await expect(page.getByRole('radio', { name: capa.split(' afectadas')[0] })).toBeChecked();
    await expect(page.getByRole('region', { name: capa }).getByRole('listitem').first()).toBeVisible();
    // La lista sale antes que el mapa: sin esperar, a veces se cambia de página antes de que pida el dibujo
    if (hash === 'alertas') await expect.poll(() => pedidas).toContain('cantones-dibujo.json');
  }
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(page.getByRole('region', { name: 'Vías afectadas en Manabí' }).getByRole('listitem').first()).toBeVisible();

  // En el teléfono el mapa ya está abierto y se ve sin bajar, con lo que significa cada punto
  await expect(page.locator('.leaflet-container')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Puntos clave' }).getByRole('row', { name: /^Cerradas \d+$/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Qué significa cada punto' })).toHaveText(/Cerrada.*Con problemas/);
  if (info.project.name === 'celular') {
    await page.evaluate(() => window.scrollTo(0, 0));
    expect((await page.locator('.leaflet-container').boundingBox())!.y).toBeLessThan(page.viewportSize()!.height / 2);
  }
  // Lo que no tiene punto se avisa encima del mapa, y el aviso lleva a la lista
  await page.getByLabel('Provincia', { exact: true }).selectOption('');
  const faltan = page.getByText(/^\d+ de \d+ no salen en el mapa \(\d+ cerradas?\)\.$/);
  await expect(faltan).toBeVisible();
  expect((await faltan.boundingBox())!.y).toBeLessThan((await page.locator('.leaflet-container').boundingBox())!.y);
  await page.getByRole('button', { name: 'Mira la lista' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Vías afectadas' })).toBeFocused();
  await expect(page).toHaveURL(/#vias$/);
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(page.locator('.leaflet-tile-loaded').first()).toBeAttached();

  // Los límites: solo los de la provincia elegida
  const limites = page.locator('.leaflet-limites-pane path');
  await expect(limites.first()).toBeAttached();
  // «Alertas» baja el dibujo de todo el país una sola vez
  expect(pedidas).toEqual(['cantones-dibujo.json', '13.geojson']);
  const lienzo = (await page.locator('.leaflet-container').boundingBox())!;
  await page.locator('.leaflet-container').click({ position: { x: lienzo.width / 2, y: lienzo.height * 0.6 } });
  await expect(page.locator('.pub-map-place')).toHaveText(/^Cantón .+(Parroquia|cabecera)/);
  await page.getByLabel('Provincia', { exact: true }).selectOption('');
  await expect(limites).toHaveCount(0);
  await expect(page.locator('.leaflet-container')).toBeVisible();

  // La zona de una alerta: el cantón que nombra la fuente, o la provincia entera si no nombra ninguno
  await page.getByRole('radio', { name: 'Alertas' }).check({ force: true });
  await expect(page.locator('.leaflet-alertas-pane path').first()).toBeAttached();
  const zona = page.locator('.leaflet-zona-pane path');
  const alerta = async (titulo: RegExp) => {
    const fila = page.getByRole('button', { name: titulo });
    // Las más viejas quedan más abajo: se toca «Ver más» hasta llegar
    while (!await fila.count()) await page.getByRole('button', { name: /^Ver más/ }).click();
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
    // Quien ahorra datos decide si lo abre
    await page.evaluate(() => localStorage.setItem('ayudaec_data_saver', 'on'));
    await abrir('vias');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Ver mapa' })).toBeVisible();
    await expect(page.locator('.leaflet-container')).toHaveCount(0);
  }
});

test('PUB-26 · El mapa se encuadra aunque tarde en tener tamaño', async ({ page, abrir }) => {
  await abrir();
  // Como en un teléfono lento: el mapa se crea antes de tener dónde dibujarse
  const tapado = await page.addStyleTag({ content: '.pub-map__canvas { display: none !important; }' });
  await page.evaluate(() => { window.location.hash = 'vias'; });
  await expect(page.locator('.leaflet-container')).toBeAttached();
  await expect(page.getByRole('region', { name: 'Vías afectadas' }).getByRole('listitem').first()).toBeVisible();
  await tapado.evaluate((estilo) => (estilo as HTMLStyleElement).remove());

  const dentro = () => page.evaluate(() => {
    const mapa = document.querySelector('.leaflet-container')!.getBoundingClientRect();
    return [...document.querySelectorAll('.leaflet-marker-icon')].filter((punto) => {
      const p = punto.getBoundingClientRect();
      return p.right > mapa.left && p.left < mapa.right && p.bottom > mapa.top && p.top < mapa.bottom;
    }).length;
  });
  await expect.poll(dentro, { message: 'los puntos quedan dentro del mapa' }).toBeGreaterThan(2);
});

test('PUB-19 · Ver la zona de una alerta del registro', async ({ page, abrir }) => {
  const pedidas: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/geo/parroquias/')) pedidas.push(r.url().split('/').at(-1)!); });
  await abrir('alertas');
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

test('PUB-29 · El mapa de alertas nunca queda vacío', async ({ page, abrir }, info) => {
  await abrir('alertas');
  const mapa = page.locator('.leaflet-container');
  const pintados = page.locator('.leaflet-alertas-pane path');
  await expect(pintados.first()).toBeAttached();
  const enElPais = await pintados.count();
  expect(enElPais).toBeGreaterThan(20);
  await expect(page.getByRole('list', { name: 'Qué significa cada color' })).toBeVisible();
  // Nada tapa los botones de acercar
  await page.getByRole('button', { name: 'Zoom in' }).click({ trial: true });

  // Una provincia: el mapa sigue, solo con sus cantones
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(mapa).toBeVisible();
  await expect.poll(() => pintados.count()).toBeLessThan(enElPais);
  await expect(pintados.first()).toBeAttached();

  // Tocar un cantón dice sus alertas; al elegir una se ve su zona y se puede volver
  await expect(page.locator('.leaflet-limites-pane path').first()).toBeAttached();
  const caja = (await mapa.boundingBox())!;
  await mapa.click({ position: { x: caja.width / 2, y: caja.height * 0.6 } });
  const ficha = page.locator('.pub-map-alerts');
  await expect(ficha).toContainText(/^Cantón /);
  await ficha.getByRole('button').first().click();
  await expect(page.locator('.leaflet-zona-pane path').first()).toBeAttached();
  await expect(pintados).toHaveCount(0);
  await expect(mapa).toBeVisible();
  await page.getByRole('button', { name: 'Ver todas las alertas' }).click();
  await expect(pintados.first()).toBeAttached();

  // Una provincia sin alertas o sin puntos también conserva el mapa, en todos los temas
  await page.getByLabel('Provincia', { exact: true }).selectOption('Galápagos');
  for (const tema of ['Alertas', 'Albergues', 'Vías']) {
    // Arriba: con la página bajada, el encabezado fijo tapa los temas
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('radio', { name: tema }).check({ force: true });
    await expect(mapa, tema).toBeVisible();
    if (info.project.name === 'celular') {
      const lista = (await page.locator('#mapa-lista').boundingBox())!;
      expect((await mapa.boundingBox())!.y, tema).toBeLessThan(lista.y);
    }
  }
});

test('PUB-30 · Los albergues se ven por cantón, con o sin punto exacto', async ({ page, abrir }, info) => {
  await abrir('mapa');
  await page.getByRole('radio', { name: 'Albergues' }).check({ force: true });
  const mapa = page.locator('.leaflet-container');
  const pintados = page.locator('.leaflet-alertas-pane path');
  await expect(pintados.first()).toBeAttached();
  const enElPais = await pintados.count();
  expect(enElPais).toBeGreaterThan(20);
  await expect(page.getByRole('list', { name: 'Qué significa cada color' })).toContainText('1 albergue');
  await expect(page.locator('.pub-map .pub-pin')).toHaveCount(0);

  await page.getByLabel('Provincia', { exact: true }).selectOption('Los Ríos');
  await expect.poll(() => pintados.count()).toBeLessThan(enElPais);
  await expect(page.locator('.leaflet-limites-pane path').first()).toBeAttached();
  await expect(page.locator('.pub-map .pub-pin--trouble')).toHaveCount(0);
  await expect(page.locator('.pub-map .pub-pin--center').first()).toBeVisible();
  const puntos = await page.locator('.pub-map .pub-pin').count();

  // Un cantón pintado, cerca del centro de la provincia
  const caja = (await mapa.boundingBox())!;
  await mapa.click({ position: { x: caja.width / 2, y: caja.height * 0.6 } });
  const ficha = page.locator('.pub-map-alerts');
  await expect(ficha).toContainText(/^Cantón /);
  await ficha.getByRole('button').first().click();
  if (info.project.name === 'celular') await expect(page.locator('.pub-map__card')).toContainText('Los Ríos');
  expect(await page.locator('.pub-map .pub-pin').count()).toBeLessThanOrEqual(puntos);
  await expect(mapa).toBeVisible();
});

test('PUB-21 · Ver una alerta del INAMHI con su zona', async ({ page, abrir }) => {
  const cuadro = (lat: number, lng: number, lado: number) => [[[lat, lng], [lat + lado, lng], [lat + lado, lng + lado], [lat, lng + lado], [lat, lng]]];
  const hora = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  const aviso = {
    id: 'inamhi-prueba', title: 'Lluvias de prueba', severity: 'Extreme', sent_at: hora(-72), starts_at: hora(-48), expires_at: hora(5),
    description: '• Costa: lluvias fuertes.\n• Sierra: lluvias ligeras.', instruction: 'No cruces ríos crecidos.', url: 'https://example.com/aviso.xml', provinces: ['Manabí'],
    zones: [{ name: 'Zona amplia', severity: 'Moderate', polygons: cuadro(-2, -80.5, 2) }, { name: 'Zona del litoral', severity: 'Extreme', polygons: cuadro(-1.2, -80.4, 0.5) }],
  };
  const vencido = { ...aviso, id: 'inamhi-vencido', title: 'Aviso vencido de prueba', expires_at: hora(-1) };
  await page.route('**/api/public/inamhi', (r) => r.fulfill({ json: { source: 'INAMHI', checked_at: hora(0), notices: [aviso, vencido] } }));
  await abrir('alertas');
  await expect(page.locator('.leaflet-container')).toBeVisible();

  const fila = page.getByRole('button', { name: /Lluvias de prueba/ });
  await expect(fila).toContainText('Severidad extrema');
  await expect(fila).toContainText('Vigente hasta');
  await expect(page.getByText('Aviso vencido de prueba')).toHaveCount(0);
  await fila.click();
  await expect(page.locator('.leaflet-zona-pane path')).toHaveCount(2);
  const ficha = page.locator('.pub-map__card');
  await expect(ficha).toContainText('Extrema: Zona del litoral');
  await expect(ficha).toContainText('Moderada: Zona amplia');
  await expect(page.getByText('No cruces ríos crecidos.')).toBeVisible();
  // Tiene tres días, pero sigue vigente: no se anuncia como dato viejo
  await expect(page.locator('#item-inamhi-prueba')).not.toContainText('Puede haber cambiado');

  // Al cerrar la alerta, su zona se quita. Con otra provincia, la alerta no sale
  await fila.click();
  await expect(page.locator('.leaflet-zona-pane path')).toHaveCount(0);
  await page.getByLabel('Provincia', { exact: true }).selectOption('Loja');
  await expect(fila).toHaveCount(0);
});

test('PUB-22 · Ver la lluvia prevista en mi provincia', async ({ page, abrir }) => {
  const hora = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
  const fecha = (dias: number) => new Date(Date.now() - 5 * 3_600_000 + dias * 86_400_000).toISOString().slice(0, 10);
  const canton = (province: string, nombre: string, mm: number, level: string | null) => ({ province, canton: nombre, mm, level });
  const pronostico = {
    fetched_at: hora(-1), valid_until: hora(3),
    days: [
      { date: fecha(0), cantons: [canton('Manabí', 'Chone', 45, 'muy_alto'), canton('Manabí', 'Jama', 20, 'alto'), canton('Manabí', 'Manta', 0, null), canton('Loja', 'Loja', 3, null)] },
      { date: fecha(1), cantons: [canton('Manabí', 'Chone', 4, null), canton('Manabí', 'Jama', 3, null), canton('Manabí', 'Manta', 0, null), canton('Loja', 'Loja', 9, 'medio')] },
    ],
  };
  const aviso = {
    id: 'inamhi-lluvia', title: 'Lluvias de prueba', severity: 'Severe', sent_at: hora(-10), starts_at: hora(-9), expires_at: hora(5),
    description: 'Lluvias fuertes.', instruction: '', url: 'https://example.com/aviso.xml', provinces: ['Manabí'], zones: [],
  };
  let datos: object = pronostico;
  await page.route('**/api/public/rain-forecast', (r) => r.fulfill({ json: datos }));
  await page.route('**/api/public/inamhi', (r) => r.fulfill({ json: { source: 'INAMHI', checked_at: hora(0), notices: [aviso] } }));

  await abrir('provincias');
  const titulo = page.getByRole('heading', { name: /^Lluvia prevista/ });
  // Sin provincia elegida no hay pronóstico
  await expect(titulo).toHaveCount(0);
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  const seccion = page.getByRole('region', { name: 'Lluvia prevista en Manabí' });
  const etiqueta = seccion.getByText('Es un pronóstico, no una alerta oficial.');
  await expect(etiqueta).toBeVisible();
  await expect(seccion.getByText('Que se espere poca lluvia no significa que no haya peligro')).toBeVisible();
  await expect(seccion.getByRole('heading', { name: /^Hoy, / })).toBeVisible();
  await expect(seccion.getByRole('heading', { name: /^Mañana, / })).toBeVisible();
  await expect(seccion.getByRole('listitem').filter({ hasText: 'Lluvia muy alta: 42 mm o más' })).toContainText('Chone');
  await expect(seccion.getByRole('listitem').filter({ hasText: /^Lluvia alta/ })).toContainText('de 19 a 41 mm');
  await seccion.getByText('Ver el cantón por debajo del nivel medio').click();
  await expect(seccion.getByText('Manta', { exact: true })).toBeVisible();
  await expect(seccion.getByText('Ningún cantón llega al nivel medio. Ver los cantones')).toBeVisible();
  await expect(seccion.getByRole('link', { name: /^Open-Meteo/ })).toHaveAttribute('href', 'https://open-meteo.com/');
  await expect(seccion.getByRole('link', { name: /^CC BY 4.0/ })).toBeVisible();

  // Con un cantón sin dato no hay mapa: solo queda la lista
  const mapas = page.getByRole('img', { name: /^Mapa de la lluvia prevista/ });
  await expect(mapas).toHaveCount(0);

  // La alerta oficial va antes que el pronóstico, y en otra provincia no sale
  const oficial = seccion.getByText('Primero, la alerta oficial del INAMHI');
  await expect(oficial).toBeVisible();
  expect((await oficial.boundingBox())!.y).toBeLessThan((await etiqueta.boundingBox())!.y);
  await page.getByLabel('Provincia', { exact: true }).selectOption('Loja');
  await expect(page.getByRole('region', { name: 'Lluvia prevista en Loja' })).toContainText('Lluvia media: de 8 a 11 mm');
  await expect(oficial).toHaveCount(0);

  // Un dato vencido, o ninguno, no deja ni el título
  for (const sinDato of [{ ...pronostico, valid_until: hora(-1) }, { fetched_at: null, valid_until: null, days: [] }]) {
    datos = sinDato;
    const llega = page.waitForResponse('**/api/public/rain-forecast');
    await page.reload();
    await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
    await llega;
    await expect(page.getByRole('heading', { name: 'Zonas expuestas a El Niño en Manabí' })).toBeVisible();
    await expect(titulo).toHaveCount(0);
  }

  // Con todos los cantones, cada día trae su mapa encima de la lista
  const manabi = readCantonPoints('public/geo/cantones.geojson').filter((c) => c.province === 'Manabí');
  const dia = (n: number, nivel: (nombre: string) => string | null) => ({ date: fecha(n), cantons: manabi.map((c) => canton('Manabí', c.name, 0, nivel(c.name))) });
  datos = { ...pronostico, days: [dia(0, (n) => (n === 'Chone' ? 'muy_alto' : n === 'Jama' ? 'alto' : null)), dia(1, () => 'medio')] };
  await page.reload();
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(mapas).toHaveCount(2);
  const hoy = page.getByRole('img', { name: 'Mapa de la lluvia prevista en Manabí, hoy: muy alta en 1 cantón, alta en 1 cantón. La lista de abajo dice cuáles.' });
  await expect(hoy).toBeVisible();
  await expect(hoy.locator('.pub-rain--muy_alto')).toHaveCount(1);
  await expect(seccion.getByText('En gris, los cantones por debajo del nivel medio.')).toHaveCount(1);
  expect((await hoy.boundingBox())!.y).toBeLessThan((await seccion.getByText(/^Lluvia muy alta/).boundingBox())!.y);

  // Sin los límites de la provincia queda la lista
  await page.route('**/geo/parroquias/**', (r) => r.abort());
  await page.reload();
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(seccion.getByText(/^Lluvia muy alta/)).toBeVisible();
  await expect(mapas).toHaveCount(0);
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
  // El pie va por grupos, cada uno con su nombre
  for (const [grupo, ...enlaces] of [
    ['Personas y ayuda', 'Busco a una persona', 'Así estamos ayudando'],
    ['Sobre la red', 'Quiénes somos', 'Datos para medios', 'Panel del equipo'],
    ['Tus derechos', 'Tus datos y derechos', 'Privacidad', 'Términos de uso'],
  ]) {
    const lista = pie.getByRole('list', { name: grupo });
    for (const enlace of enlaces) await expect(lista.getByText(enlace, { exact: true })).toBeVisible();
  }
  await pie.getByRole('link', { name: 'Así estamos ayudando' }).click();
  await titulo('Así estamos ayudando');
  await page.getByRole('link', { name: 'Información', exact: true }).click();
  await titulo('Qué está pasando');
  await page.goBack();
  await titulo('Así estamos ayudando');
  await page.goBack();
  await titulo('¿Qué necesitas?');
  await page.goForward();
  await titulo('Así estamos ayudando');
});

test('PUB-25 · Ver dónde va a llover', async ({ page, abrir }, info) => {
  const cantones = readCantonPoints('public/geo/cantones.geojson');
  const dia = (h: number) => new Date(Date.now() + (h - 5) * 3_600_000).toISOString().slice(0, 10);
  const nivel = (nombre: string, fuerte: string) => (nombre === fuerte ? { mm: 60, level: 'muy_alto', parts: [0, 5, 45, 10] } : { mm: 0, level: null, parts: [0, 0, 0, 0] });
  const cuadro = (fuerte: string) => cantones.map((c) => ({ province: c.province, canton: c.name, ...nivel(c.name, fuerte) }));
  await page.route('**/api/public/rain-forecast', (r) => r.fulfill({ json: {
    fetched_at: new Date().toISOString(), valid_until: new Date(Date.now() + 3_600_000).toISOString(),
    days: [{ date: dia(0), cantons: cuadro('Muisne') }, { date: dia(24), cantons: cuadro('Chone') }],
  } }));
  await page.route('**/api/public/inamhi', (r) => r.fulfill({ json: { source: 'INAMHI', checked_at: new Date().toISOString(), notices: [] } }));

  // Desde la portada: la fila lo dice en una frase y lleva al mapa
  await abrir();
  const fila = page.getByRole('link', { name: /^Lluvia/ });
  await fila.scrollIntoViewIfNeeded();
  await expect(fila).toContainText('Hoy se espera lluvia muy alta en 1 cantón.');
  await fila.click();
  await expect(page.getByRole('radio', { name: 'Lluvia' })).toBeChecked();
  const mapa = page.getByRole('img', { name: /^Mapa de la lluvia prevista en Ecuador, hoy/ });
  await expect(mapa).toBeVisible();
  if (info.project.name === 'celular') expect((await mapa.boundingBox())!.y).toBeLessThan(page.viewportSize()!.height / 2);
  const lista = page.getByRole('region', { name: 'Lluvia prevista' });
  // Debajo del mapa, lo que hay que saber
  const claves = lista.getByRole('table', { name: 'Puntos clave' });
  await expect(claves.getByRole('row', { name: /^Lluvia muy alta 1 cantón\. Más en Esmeraldas \(1\)/ })).toBeVisible();
  await expect(claves.getByText(/^Es un pronóstico, no una alerta oficial/)).toBeVisible();
  // El detalle va plegado
  await lista.locator('summary', { hasText: 'Lluvia muy alta' }).click();
  await expect(lista.getByRole('listitem').filter({ hasText: 'Muisne' })).toHaveText('Esmeraldas: Muisne');

  await page.getByRole('radio', { name: 'Mañana' }).check({ force: true });
  await expect(lista.getByRole('listitem').filter({ hasText: 'Chone' })).toHaveText('Manabí: Chone');
  await expect(lista.getByText('Muisne')).toBeHidden();

  // Tocar el mapa lo acerca a esa provincia y dice qué cantón es
  const chone = page.locator('.pub-rainland path.pub-rain--muy_alto');
  await chone.scrollIntoViewIfNeeded();
  // El centro de su recuadro cae en el cantón vecino: se busca un punto dentro de Chone, lejos del borde
  const dentro = await chone.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const toca = (x: number, y: number) => document.elementFromPoint(left + x, top + y) === el;
    for (let y = 4; y < height; y += 2) for (let x = 4; x < width; x += 2) {
      if ([[0, 0], [-3, 0], [3, 0], [0, -3], [0, 3]].every(([dx, dy]) => toca(x + dx, y + dy))) return { x: left + x, y: top + y };
    }
    return null;
  });
  expect(dentro).not.toBeNull();
  await page.mouse.click(dentro!.x, dentro!.y);
  await expect(page.getByRole('img', { name: /^Mapa de la lluvia prevista en Manabí, mañana/ })).toBeVisible();
  await expect(page.getByText('Chone: lluvia muy alta. Más fuerte en la tarde.')).toBeVisible();
  // Y en qué parte del día se espera más
  const cuando = page.getByRole('region', { name: 'Más fuerte en la tarde' });
  await expect(cuando).toContainText('Chone. Hora aproximada.');
  await expect(cuando.getByRole('listitem')).toHaveText([/^Madrugada/, /^Mañana/, /^Tarde12 a 18 h/, /^Noche/]);
  await page.getByRole('button', { name: 'Ver todo el país' }).click();
  await expect(page.getByRole('img', { name: /^Mapa de la lluvia prevista en Ecuador, mañana/ })).toBeVisible();
  await lista.getByText('Donde se espera menos lluvia').click();
  await expect(lista.getByRole('listitem').filter({ hasText: /^Esmeraldas:/ })).toContainText('Muisne');

  // La provincia elegida se conserva al cambiar de tema
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(page.getByRole('img', { name: /^Mapa de la lluvia prevista en Manabí, mañana/ })).toBeVisible();
  await page.getByRole('radio', { name: 'Vías' }).check({ force: true });
  await expect(page.getByRole('heading', { level: 2, name: 'Vías afectadas en Manabí' })).toBeVisible();
  await page.getByRole('link', { name: 'Ver y compartir todo lo de Manabí' }).click();
  await expect(page.getByRole('list', { name: 'Resumen de Manabí' })).toBeVisible();
});

test('PUB-28 · Saber qué ha pasado, día por día', async ({ page, abrir }) => {
  const hecho = (id: string, at: string, title: string, province: string, extra = {}) => ({ id, at, category: 'via', change: 'registro', title, province, source: { name: 'El Diario', url: 'https://example.org/nota' }, ...extra });
  await page.route('**/api/public/history', (r) => r.fulfill({ json: { generated_at: new Date().toISOString(), events: [
    hecho('c', '2026-12-25T16:00:00-05:00', 'Canoa – Jama', 'Manabí', { change: 'reabierta', source: null }),
    hecho('b', '2026-12-25T10:00:00-05:00', 'Río desbordado en Cube', 'Esmeraldas', { category: 'alerta' }),
    hecho('a', '2026-12-24T09:00:00-05:00', 'Vía cerrada: Canoa – Jama', 'Manabí'),
  ] } }));
  await abrir('vias');
  await page.getByRole('link', { name: 'Qué ha pasado, día por día' }).click();
  await expect.poll(() => new URL(page.url()).hash).toBe('#dia-por-dia');
  await expect(page.getByRole('heading', { level: 1, name: 'Día por día' })).toBeVisible();
  const viernes = page.getByRole('region', { name: 'Viernes, 25 de diciembre' });
  await expect(viernes.getByRole('listitem')).toHaveCount(2);
  await expect(viernes.getByRole('listitem').first()).toContainText('Ya hay paso: Canoa – Jama');
  await expect(viernes.getByRole('listitem').first()).toContainText('Lo confirmó el equipo.');
  const jueves = page.getByRole('region', { name: 'Jueves, 24 de diciembre' });
  await expect(jueves).toBeHidden();
  await page.getByRole('button', { name: 'Ver el día anterior' }).click();
  await expect(jueves.getByRole('link', { name: /^El Diario/ })).toHaveAttribute('href', 'https://example.org/nota');

  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(page.getByRole('heading', { level: 1, name: 'Día por día: Manabí' })).toBeVisible();
  await expect(page.getByText('Río desbordado en Cube')).toBeHidden();
  await expect(jueves).toBeVisible();
  await page.getByLabel('Provincia', { exact: true }).selectOption('Loja');
  await expect(page.getByText('Eso no significa que no haya pasado nada.')).toBeVisible();
});

test('PUB-27 · Saber qué vía ya se abrió', async ({ page, abrir }) => {
  const via = (id: string, province: string, lugar: string, extra = {}) => ({
    id, category: 'via', operational_status: 'habilitada', curation_state: 'aprobado', title: `Vía cerrada: ${lugar}`, summary: 'No hay paso.',
    city: '', province, address_or_ref: lugar, latitude: null, longitude: null, verification_tier: 'medio',
    last_confirmed_at: new Date(Date.now() - 3_600_000).toISOString(), ttl_hours: 6, sources: [], ...extra,
  });
  await page.route('**/api/public/reviewed', async (r) => {
    const body = await (await r.fetch()).json();
    body.items.push(via('in_a', 'Manabí', 'Canoa – Jama', { sources: [{ url: 'https://example.org/abierta' }] }), via('in_b', 'Guayas', 'Naranjal – Balao'));
    await r.fulfill({ json: body });
  });
  await abrir('vias');
  await expect(page.getByRole('table', { name: 'Puntos clave' }).getByRole('row', { name: /^Reabiertas 2 en los últimos dos días$/ })).toBeVisible();
  const abiertas = page.getByRole('list', { name: 'Vías reabiertas' });
  await expect(abiertas).toBeHidden();
  await page.getByText('Ya se puede pasar').click();
  await expect(abiertas.getByRole('listitem')).toHaveCount(2);
  await expect(abiertas.getByRole('listitem').filter({ hasText: 'Naranjal' })).toContainText('Lo confirmó el equipo.');
  await expect(abiertas).not.toContainText('Vía cerrada');
  await expect(page.getByText('Puede volver a cerrarse si sigue lloviendo.')).toBeVisible();

  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(abiertas.getByRole('listitem')).toHaveCount(1);
  await expect(abiertas.getByRole('link', { name: /^Ver la fuente/ })).toHaveAttribute('href', 'https://example.org/abierta');
});

test('PUB-12 · Información para todos', async ({ page, abrir }) => {
  await abrir('provincias');
  await expect(page.getByRole('list', { name: 'Resumen de Ecuador' })).toBeVisible();
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  await expect(page.getByRole('list', { name: 'Resumen de Manabí' })).toBeVisible();
  // Las vías y alertas que revisó el equipo también cuentan, aunque no tengan un punto en el mapa
  await page.getByLabel('Provincia', { exact: true }).selectOption('Esmeraldas');
  // La tabla agrupa; al tocar una fila salen sus vías y, al tocar una vía, su detalle
  const roads = page.getByRole('table', { name: 'Vías y puentes afectados' });
  await expect(roads.getByRole('listitem')).toHaveCount(0);
  await roads.getByRole('button', { name: 'Cerradas' }).click();
  const camarones = roads.getByRole('listitem').filter({ has: page.getByRole('heading', { name: /Camarones/ }) }).first();
  await expect(camarones.getByRole('heading')).toBeVisible();
  await expect(camarones.getByRole('link', { name: /otra pestaña/ })).toBeHidden();
  await camarones.getByRole('heading').click();
  await expect(camarones.getByRole('link', { name: /otra pestaña/ })).toBeVisible();
  await roads.getByRole('button', { name: 'Cerradas' }).click();
  await expect(roads.getByRole('listitem')).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Alertas activas' }).getByRole('button', { name: 'Ríos desbordados' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Resumen de Esmeraldas' }).getByText(/^\d+ vías afectadas$/)).toBeVisible();
  await expect(page.getByText(/no salen? en este mapa porque la fuente no da el lugar exacto/)).toBeVisible();
  await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
  // La lista oficial de zonas expuestas dice también a qué parroquias se refiere
  await expect(page.getByRole('heading', { name: 'Zonas expuestas a El Niño en Manabí' })).toBeVisible();
  await page.getByText('Ver los 22 cantones y sus parroquias').click();
  await expect(page.getByText(/^San Vicente:/)).toBeVisible();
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

  for (const consent of [true, 'lopdp-ec-2026.2']) {
    await page.evaluate((draft) => {
      sessionStorage.setItem('ayudaec_borrador_ayuda', JSON.stringify(draft));
    }, { details: PRIVADO.detalle, consent });
    await page.reload();
    await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue(PRIVADO.detalle);
    await expect(page.getByRole('checkbox', { name: /^Acepto que usen mis datos/ })).not.toBeChecked();
  }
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
  // Otro grupo cercano puede quedar encima según el orden de la lista, que cambia con la hora; el toque se
  // entrega al grupo del centro aunque esté tapado, y se sigue comprobando que acerca hasta su punto.
  const pin = mapa.getByTitle(NOMBRE_CENTRO, { exact: true });
  const grupo = mapa.getByTitle(new RegExp(`^\\d+ lugares: .*${NOMBRE_CENTRO}`));
  for (let i = 0; i < 3 && !(await pin.isVisible()); i++) {
    await expect(pin.or(grupo)).toBeVisible();
    if (await grupo.isVisible()) await grupo.dispatchEvent('click');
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

test('PUB-31 · Saber si un albergue sigue abierto', async ({ page, abrir }) => {
  const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const albergue = (id: string, title: string, h: number) => ({
    id, title, category: 'albergue', operational_status: 'activo', curation_state: 'aprobado', province: 'Manabí', city: 'Manta', address_or_ref: `Calle de ${title}`,
    summary: 'Texto inventado.', latitude: null, longitude: null, sources: [], created_at: hace(h), last_confirmed_at: hace(h), ttl_hours: 48, help_types: ['techo'], verification_tier: 'oficial',
  });
  await page.route('**/api/public/reviewed', (r) => r.fulfill({ json: { generated_at: hace(0), items: [albergue('p-nuevo', 'Refugio Reciente', 3), albergue('p-viejo', 'Refugio Antiguo', 100)] } }));
  for (const ruta of ['donde-hay-ayuda', 'albergues']) {
    await abrir(ruta);
    await expect(page.getByText('Refugio Reciente').first(), ruta).toBeVisible();
    await expect(page.getByText('Refugio Antiguo').first(), ruta).toBeHidden();
    await page.getByText('1 albergue sin confirmar en los últimos 2 días').click();
    await expect(page.getByText('Refugio Antiguo').first(), ruta).toBeVisible();
    await expect(page.getByText('pueden seguir así, pero nadie lo ha vuelto a confirmar')).toBeVisible();
  }
  await abrir('donde-hay-ayuda');
  await expect(page.getByText(/^Abierto al \d+ de \w+$/)).toBeVisible();

  // Con muchos en el país, primero se elige la provincia
  const muchos = Array.from({ length: 12 }, (_, n) => ({ ...albergue(`p-${n}`, `Refugio ${n}`, 3), ...(n < 4 ? { province: 'Guayas', city: 'Milagro' } : {}) }));
  await page.route('**/api/public/reviewed', (r) => r.fulfill({ json: { generated_at: hace(0), items: muchos } }));
  await page.reload();
  const tabla = page.getByRole('table', { name: 'Albergues por provincia' });
  await expect(tabla.getByRole('row').nth(1)).toContainText('Manabí');
  await expect(page.getByText('Refugio 1', { exact: true })).toHaveCount(0);
  await tabla.getByRole('button', { name: /^Guayas/ }).click();
  await expect(page.getByRole('heading', { name: 'Lugares a donde puedes ir en Guayas' })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Lugares a donde puedes ir en Guayas' }).getByRole('listitem')).toHaveCount(4);
  await page.getByLabel('Provincia', { exact: true }).selectOption('');
  await expect(tabla).toBeVisible();
});

test('PUB-20 · Consultar mi pedido en privado', async ({ page, abrir, context, vigilante }) => {
  await abrir('ayuda');
  await llenarPedido(page, PRIVADO.detalle);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  const codigo = (await page.locator('.pub-code').innerText()).trim();
  await page.getByRole('button', { name: 'Mostrar mi clave' }).click();
  const clave = await page.getByLabel('Clave privada para anotar').inputValue();
  await page.getByRole('link', { name: 'Consultar mi pedido' }).click();
  await expect(page).toHaveURL(/\/#seguimiento$/);

  const campo = page.getByLabel('Clave privada', { exact: true });
  const identificador = page.getByLabel('Código del pedido', { exact: true });
  const consultar = page.getByRole('button', { name: 'Consultar estado' });
  const estado = page.getByRole('region', { name: 'Estado del pedido' });
  await identificador.fill(codigo);
  await campo.fill((clave[0] === '0' ? '1' : '0') + clave.slice(1));
  vigilante.permitir(/^404 POST \/api\/v1\/quick-reports\/status$/);
  await consultar.click();
  await expect(page.getByRole('alert')).toContainText('No encontramos');
  await expect(estado).toBeHidden();

  await campo.fill(clave);
  await consultar.click();
  await expect(estado).toContainText('Recibido');
  await expect(estado.locator('time').first()).toBeVisible();
  for (const dato of [PRIVADO.telefono, PRIVADO.lugar, PRIVADO.detalle]) await expect(page.locator('body')).not.toContainText(dato);
  await estado.getByRole('button', { name: /Guardar este estado/ }).click();
  const borrar = page.getByRole('button', { name: 'Borrar copia guardada' });
  await expect(borrar).toBeVisible();
  await borrar.click();
  await expect(page.getByText('Copia borrada de este dispositivo.')).toBeVisible();
  await estado.getByRole('button', { name: /Guardar este estado/ }).click();
  await expect(borrar).toBeVisible();
  await expect(page.getByText(/No pudimos borrar/)).toBeHidden();
  await page.getByRole('button', { name: 'Limpiar consulta' }).click();
  await expect(campo).toHaveValue('');
  await expect(identificador).toHaveValue('');
  await expect(estado).toBeHidden();

  await context.setOffline(true);
  await identificador.fill(codigo);
  await campo.fill(clave);
  await consultar.click();
  await expect(estado).toContainText('Copia guardada');
  await expect(estado).toContainText('Recibido');
  await borrar.click();
  await expect(estado).toBeHidden();
  await expect(borrar).toBeHidden();
  await context.setOffline(false);
});

test('PUB-34 · Confirmar una entrega en privado', async ({ page, app, abrir, entrar, context, otraPersona }) => {
  await abrir('ayuda');
  await llenarPedido(page, PRIVADO.detalle);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  const codigo = (await page.locator('.pub-code').innerText()).trim();
  await page.getByRole('button', { name: 'Mostrar mi clave' }).click();
  const clave = await page.getByLabel('Clave privada para anotar').inputValue();
  await abrir('seguimiento');
  await page.getByLabel('Código del pedido', { exact: true }).fill(codigo);
  await page.getByLabel('Clave privada', { exact: true }).fill(clave);
  const consultar = page.getByRole('button', { name: 'Consultar estado' });
  const estado = page.getByRole('region', { name: 'Estado del pedido' });
  const pregunta = estado.getByRole('group', { name: '¿Te llegó la ayuda?' });
  await consultar.click();
  await expect(estado).toContainText('Recibido');
  await expect(pregunta).toHaveCount(0);
  expect((await app.api('PATCH', `/api/v1/quick-reports/${codigo}`, { rol: 'coordinator', body: { status: 'resuelto' } })).status).toBe(200);
  await consultar.click();
  await expect(pregunta).toBeVisible();
  await estado.getByRole('button', { name: /Guardar este estado/ }).click();
  await expect(page.getByRole('button', { name: 'Borrar copia guardada' })).toBeVisible();
  await context.setOffline(true);
  await consultar.click();
  await expect(estado).toContainText('Copia guardada, sin confirmar ahora');
  await expect(pregunta).toHaveCount(0);
  await context.setOffline(false);
  await consultar.click();
  const equipo = await otraPersona();
  await equipo.clock.install();
  await entrar('coordinator', equipo);
  await abrir('panel', equipo);
  const campana = equipo.getByRole('banner').getByRole('button', { name: /pedidos de ayuda sin atender/i });
  await expect(campana).toHaveAccessibleName('No hay pedidos de ayuda sin atender');
  const enviar = estado.getByRole('button', { name: 'Enviar respuesta' });
  await expect(enviar).toBeDisabled();
  await pregunta.getByRole('radio', { name: 'Recibí una parte' }).check();
  await estado.getByRole('checkbox', { name: 'Alimentos' }).check();
  await enviar.click();
  await expect(estado).toContainText('Tu respuesta quedó pendiente de revisión');
  await consultar.click();
  await expect(estado).toContainText('Tu respuesta quedó pendiente de revisión');
  await expect(pregunta).toHaveCount(0);
  await expect(estado).not.toContainText('Alimentos');
  await equipo.clock.runFor(31_000);
  await expect(campana).toHaveAccessibleName('Pedidos de ayuda sin atender: 1');
  await expect(equipo.getByRole('alert')).toContainText('Una entrega necesita revisión');
  const tarea = equipo.getByRole('list', { name: 'Por atender' }).getByRole('button', { name: /Entregas por revisar/ });
  await tarea.click();
  const fila = equipo.getByRole('list', { name: 'Pedidos y reportes' });
  await expect(fila).toContainText('Revisar entrega');
  await expect(fila).toContainText('Falta por recibir · Alimentos');
  const acciones = fila.getByRole('group', { name: `Estado del reporte ${codigo}` });
  await expect(acciones.getByRole('button', { name: 'Resuelto' })).toHaveAttribute('aria-pressed', 'true');
  await acciones.getByRole('button', { name: 'En atención' }).click();
  await expect(campana).toHaveAccessibleName('No hay pedidos de ayuda sin atender');
  await acciones.getByRole('button', { name: 'Resuelto' }).click();
  await expect(fila).toHaveCount(0);
  await consultar.click();
  await pregunta.getByRole('radio', { name: 'Recibí todo' }).check();
  await enviar.click();
  await expect(estado).toContainText('Confirmaste que recibiste todo');
  const lista = await pedidos(app);
  expect(lista).toHaveLength(1);
  expect(lista[0].id).toBe(codigo);
  expect(lista[0].history.at(-1).action).toBe('recibio_todo');
  expect((await app.api('GET', '/api/v1/quick-reports/summary', { rol: 'coordinator' })).body.waiting).toBe(0);
  await expect(estado).not.toContainText('Este estado no confirma una entrega');
  for (const status of ['en_atencion', 'resuelto']) {
    expect((await app.api('PATCH', `/api/v1/quick-reports/${codigo}`, { rol: 'coordinator', body: { status } })).status).toBe(200);
  }
  await consultar.click();
  await pregunta.getByRole('radio', { name: 'Sigo esperando' }).check();
  await expect(estado.getByRole('checkbox')).toHaveCount(0);
  await enviar.click();
  await expect(estado).toContainText('Tu respuesta quedó pendiente de revisión');
  expect((await pedidos(app))[0].delivery).toMatchObject({ answer: 'sigue_esperando', missing: [] });
  expect((await app.api('GET', '/api/v1/quick-reports/summary', { rol: 'coordinator' })).body.waiting).toBe(1);
});

test('PUB-18 · Ver la carretera de una vía', async ({ page, abrir }) => {
  const pedidas: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/geo/rutas/')) pedidas.push(r.url().split('/').at(-1)!); });
  const elegir = async () => {
    await page.getByLabel('Provincia', { exact: true }).selectOption('Esmeraldas');
    const lista = page.getByRole('region', { name: 'Vías afectadas en Esmeraldas' });
    // Los cierres van primero: con muchos, esta vía queda más abajo
    const fila = lista.getByRole('button', { name: /Esmeraldas.+Quinindé \(E20\)/ });
    await expect(lista.getByRole('listitem').first()).toBeVisible();
    while (!await fila.count()) await lista.getByRole('button', { name: /^Ver más/ }).click();
    await fila.click();
    await expect(lista.locator('p', { hasText: 'Carretera:' })).toHaveText('Carretera: E20');
    await expect(page.locator('.leaflet-container')).toBeVisible();
  };
  const troncal = page.locator('.leaflet-rutas-pane path');
  const leyenda = page.getByText('Carretera E20 (OpenStreetMap)');

  // Sin el archivo de la provincia, la vía sigue en la lista con su número, y nada falla
  await page.route('**/geo/rutas/**', (route) => route.abort());
  await abrir('vias');
  await elegir();
  await expect.poll(() => pedidas.length).toBeGreaterThan(0);
  await expect(leyenda).toHaveCount(0);
  await expect(troncal).toHaveCount(0);

  // Con señal, se baja solo la provincia de la vía y la carretera se dibuja con su leyenda
  await page.unroute('**/geo/rutas/**');
  pedidas.length = 0;
  await abrir('vias');
  await elegir();
  await expect(leyenda).toBeVisible();
  await expect(troncal).toHaveCount(1);
  expect([...new Set(pedidas)]).toEqual(['08.geojson']);
  await expect(page.getByText('Dice qué carretera es. El tramo afectado está en la lista.')).toBeVisible();
});

test('PUB-23 · Página no encontrada', async ({ page, app, vigilante }) => {
  vigilante.permitir(/^404 GET \/esta-pagina-no-existe$/);
  const response = await page.goto(`${app.url}/esta-pagina-no-existe`);
  expect(response?.status()).toBe(404);
  expect(response?.headers()['x-robots-tag']).toBe('noindex, follow');
  await expect(page.getByRole('heading', { level: 1, name: 'No encontramos esta página' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: /911/ })).toHaveAttribute('href', 'tel:911');
  await expect(page.getByRole('link', { name: /^Pedir ayuda/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ver el mapa de la emergencia' })).toBeVisible();

  await page.getByRole('link', { name: /^Pedir ayuda/ }).click();
  await expect(page).toHaveURL(`${app.url}/#ayuda`);
  await expect(page.getByRole('heading', { level: 1, name: 'Necesito ayuda' })).toBeVisible();

  await page.goto(`${app.url}/#ruta-que-no-existe`);
  await expect(page.getByRole('heading', { level: 1, name: 'No encontramos esta página' })).toBeVisible();
  await page.getByRole('link', { name: 'Ver el mapa de la emergencia' }).click();
  await expect(page).toHaveURL(`${app.url}/#mapa`);
  await expect(page.getByRole('heading', { level: 1, name: 'Qué está pasando' })).toBeVisible();
});

test('PUB-24 · Archivos para Google', async ({ app }) => {
  const robots = await fetch(`${app.url}/robots.txt`);
  expect(robots.status).toBe(200);
  expect(robots.headers.get('content-type')).toMatch(/^text\/plain/);
  const robotsBody = await robots.text();
  expect(robotsBody).toContain('User-agent: *');
  expect(robotsBody).toContain('Allow: /');
  expect(robotsBody).toContain(`Sitemap: ${PUBLIC_ORIGIN}/sitemap.xml`);
  expect(robotsBody).not.toMatch(/\/(?:api|panel|auth|r\/)/i);

  const sitemap = await fetch(`${app.url}/sitemap.xml`);
  expect(sitemap.status).toBe(200);
  expect(sitemap.headers.get('content-type')).toMatch(/^application\/xml/);
  const sitemapBody = await sitemap.text();
  expect(sitemapBody.match(/<loc>([^<]+)<\/loc>/g)).toEqual([`<loc>${PUBLIC_ORIGIN}/</loc>`]);
  expect(sitemapBody).not.toMatch(/\/api\/|\/panel|#/);

  const home = await fetch(`${app.url}/`);
  expect(home.status).toBe(200);
  expect(home.headers.get('x-robots-tag')).toBeNull();
  const html = await home.text();
  expect(html).toContain(`<link rel="canonical" href="${PUBLIC_ORIGIN}/" />`);
  expect(html).toContain(`<meta property="og:url" content="${PUBLIC_ORIGIN}/" />`);
  expect(html).not.toContain('content="noindex');
});

test('PUB-32 · Poner un QR en mi donación', async ({ page, app, abrir, otraPersona }) => {
  await abrir('donar');
  await page.getByRole('link', { name: 'Crear mi QR' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Un QR para tu donación' })).toBeVisible();
  await page.getByRole('button', { name: 'Crear mi QR' }).click();
  await expect(page.getByText('Elige qué llevas.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /correo|teléfono|WhatsApp/i })).toHaveCount(0);

  await page.getByRole('radio', { name: 'Agua segura' }).check();
  await page.getByLabel('¿Qué va en la caja?').fill('Botellones inventados');
  await page.getByLabel('¿Cuánto?').fill('3 cajas');
  await page.getByLabel('¿De qué provincia sale?').selectOption('Pichincha');
  await page.getByLabel('¿En qué provincia está el centro?').selectOption('Azuay');
  await page.getByLabel('¿A qué centro la llevas?').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Crear mi QR' }).click();

  const mia = page.getByRole('listitem', { name: /^Donación DON-EC-/ });
  await expect(mia.getByText('Todavía no llega')).toBeVisible();
  const folio = (await mia.getAttribute('aria-label'))!.replace('Donación ', '');
  await expect(mia.getByRole('img', { name: `Código QR de ${folio}` })).toBeVisible();
  await page.reload();
  await expect(mia.getByRole('img', { name: `Código QR de ${folio}` })).toBeVisible();

  // En el papel salen solo las etiquetas
  await page.evaluate(() => { window.print = () => {}; });
  await mia.getByRole('button', { name: 'Imprimir etiquetas' }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.pub-labels__one').filter({ visible: true })).toHaveCount(6);
  await expect(page.locator('main')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });

  const escanea = await otraPersona();
  await abrir(`lote-${folio}`, escanea);
  await expect(escanea.getByText('Todavía no llega')).toBeVisible();
  await expect(escanea.getByRole('main')).not.toContainText('Botellones inventados');

  const recibido = await app.api('POST', `/api/v1/donations/${folio}/confirm-qr`, { rol: 'super_admin', body: { receiver_name: 'Bodega Inventada' } });
  expect(recibido.status).toBe(200);
  await page.reload();
  await expect(mia.getByText('¡Llegó!')).toBeVisible();
  await expect(mia).not.toContainText('Bodega Inventada');
  await escanea.reload();
  await expect(escanea.getByText('¡Llegó!')).toBeVisible();

  await mia.getByRole('button', { name: /^Quitar de este teléfono/ }).click();
  await page.reload();
  await expect(mia).toHaveCount(0);
});
