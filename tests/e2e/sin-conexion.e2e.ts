import { LOPDP_CONSENT_VERSION } from '../../src/types/consent.ts';
import { expect, test, type Page } from './soporte/base.ts';
import { crearCentro, llenarPedido, NOMBRE_CENTRO, pedidos, PRIVADO, publicarAyuda, subirFoto } from './soporte/datos.ts';

const espera = (page: Page) => page.getByRole('region', { name: 'Lo que enviaste' });
const resultado = (page: Page) => page.locator('.pub-prose').filter({ has: page.getByRole('heading', { level: 1 }) });
const ENVIOS = '**/api/v1/quick-reports';

/** Lo que hay de verdad en el teléfono, sin pasar por la app. */
const enElTelefono = (page: Page) => page.evaluate(() => new Promise<Record<string, unknown>[]>((resolve, reject) => {
  const abrir = indexedDB.open('ayudaec-pendientes');
  abrir.onerror = () => reject(abrir.error);
  abrir.onsuccess = () => {
    const todos = abrir.result.transaction('pedidos').objectStore('pedidos').getAll();
    todos.onsuccess = () => {
      abrir.result.close();
      resolve(todos.result.map((r) => ({ key: r.key, cifrado: Boolean(r.sealed), enClaro: Boolean(r.payload), codigo: r.sent?.id })));
    };
  };
}));

async function pedirSinSenal(page: Page) {
  await page.context().setOffline(true);
  await llenarPedido(page, PRIVADO.detalle);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lo guardamos en tu teléfono' })).toBeVisible();
  await expect(espera(page)).toContainText('Falta confirmar la entrega de tu pedido de ayuda');
  // El resultado y el aviso lo dicen igual de claro, y los dos permiten borrar ahí mismo.
  for (const donde of [resultado(page), espera(page)]) {
    await expect(donde).toContainText(/Una copia quedó en este teléfono/i);
    await expect(donde).toContainText(/enviará cuando vuelva la señal/);
    await expect(donde).toContainText('Cualquiera que use este navegador puede abrir esa copia.');
    await expect(donde.getByRole('button', { name: 'Borrar' })).toBeVisible();
  }
  await expect(page.getByRole('checkbox')).toHaveCount(0);
}

test('SIN-01 · Un pedido sin señal espera y sale solo', async ({ page, context, app, abrir }) => {
  // Se escribe con dos horas de atraso, como quien pasó ese rato sin señal
  const escrito = Date.now() - 2 * 3_600_000;
  await page.clock.install({ time: escrito });
  await abrir('ayuda');
  await pedirSinSenal(page);
  await expect(page.getByText('Sin conexión. Ves lo último que se guardó.')).toBeVisible();
  expect(await pedidos(app)).toHaveLength(0);
  expect(await enElTelefono(page)).toMatchObject([{ cifrado: true, enClaro: false }]);

  await context.setOffline(false);
  await expect(page.getByRole('heading', { level: 1, name: 'Listo, ya lo recibimos' })).toBeVisible();
  await expect(espera(page)).toContainText('Tu pedido de ayuda ya llegó');
  const [pedido, ...otros] = await pedidos(app);
  expect(otros).toHaveLength(0);
  await expect(espera(page)).toContainText(pedido.id);
  expect(pedido).toMatchObject({ details: PRIVADO.detalle, phone: PRIVADO.telefono, consent: { version: LOPDP_CONSENT_VERSION } });
  expect(Math.abs(Date.parse(pedido.written_at) - escrito), 'el equipo ve cuándo se escribió').toBeLessThan(60_000);
  await espera(page).getByRole('button', { name: 'Ya lo anoté' }).click();
  await expect(espera(page)).toBeHidden();
  await page.getByRole('button', { name: 'Mostrar mi clave' }).click();
  const clave = await page.getByLabel('Clave privada para anotar').inputValue();
  await page.getByRole('link', { name: 'Consultar mi pedido' }).click();
  await page.getByLabel('Código del pedido', { exact: true }).fill(pedido.id);
  await page.getByLabel('Clave privada', { exact: true }).fill(clave);
  await page.getByRole('button', { name: 'Consultar estado' }).click();
  await expect(page.getByRole('region', { name: 'Estado del pedido' })).toContainText('Recibido');
});

test('SIN-02 · No se duplican pedidos', async ({ page, app, abrir }) => {
  await abrir('ayuda');
  // El servidor lo recibe, pero la respuesta se pierde en el camino
  let perdidas = 0;
  const enviados: { idempotency_key: string; written_at?: string; tracking_hash?: string }[] = [];
  await page.route(ENVIOS, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    enviados.push(route.request().postDataJSON());
    if (perdidas) return route.fallback();
    perdidas++;
    await route.fetch();
    await route.abort('connectionreset');
  });
  await llenarPedido(page, 'Primer pedido inventado');
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(espera(page)).toBeVisible();
  // Se puede enviar solo antes de llegar al botón: vale cualquiera de los dos caminos
  const ahora = espera(page).getByRole('button', { name: 'Enviar ahora' });
  const llego = espera(page).getByText('Tu pedido de ayuda ya llegó');
  await expect(ahora.or(llego)).toBeVisible();
  // El botón puede desaparecer justo antes del toque, si el envío automático se adelanta. Entonces no hay
  // nada que tocar y el pedido tiene que llegar solo: eso lo comprueba la línea siguiente.
  await ahora.click({ timeout: 2_000 }).catch(() => {});
  await expect(llego).toBeVisible();
  expect(perdidas).toBe(1);
  expect(await pedidos(app)).toHaveLength(1);
  expect(enviados.length).toBeGreaterThanOrEqual(2);
  expect(enviados[0].idempotency_key).toBeTruthy();
  expect(enviados[0].tracking_hash).toMatch(/^[a-f0-9]{64}$/);
  for (const envio of enviados) {
    expect(envio).toMatchObject({
      tracking_hash: enviados[0].tracking_hash, lopdp_consent_accepted: true, lopdp_consent_version: LOPDP_CONSENT_VERSION,
    });
  }
  // Solo la copia guardada lleva la hora del teléfono: lo que llega enseguida no debe parecer atrasado.
  expect(enviados[0].written_at).toBeUndefined();
  expect(enviados[1].written_at).toBeTruthy();
  for (const enviado of enviados.slice(1)) {
    expect(enviado).toMatchObject({ idempotency_key: enviados[0].idempotency_key, written_at: enviados[1].written_at });
  }
  await espera(page).getByRole('button', { name: 'Ya lo anoté' }).click();

  await abrir();
  await abrir('ayuda');
  await llenarPedido(page, 'Segundo pedido inventado');
  await page.getByRole('button', { name: 'Pedir ayuda' }).dblclick();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  expect((await pedidos(app)).map((p) => p.details).sort()).toEqual(['Primer pedido inventado', 'Segundo pedido inventado']);
});

test('SIN-03 · Borrar un pedido que espera', async ({ page, context, app, abrir }) => {
  for (const donde of [espera(page), resultado(page)]) {
    await abrir();
    await abrir('ayuda');
    await pedirSinSenal(page);
    await donde.getByRole('button', { name: 'Borrar' }).click();
    await donde.getByRole('button', { name: 'No borrar' }).click();
    await donde.getByRole('button', { name: 'Borrar' }).click();
    await donde.getByRole('button', { name: 'Sí, borrar y detener reintentos' }).click();
    await expect(espera(page)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Este envío ya no está guardado' })).toBeVisible();
    expect(await enElTelefono(page)).toEqual([]);
    await context.setOffline(false);
    await expect(page.getByText('Sin conexión. Ves lo último que se guardó.')).toBeHidden();
  }
  await abrir();
  await expect(espera(page)).toBeHidden();
  expect(await pedidos(app)).toHaveLength(0);
});

test('SIN-15 · Un pedido de la versión anterior se envía solo', async ({ page, app, abrir }) => {
  const saved_at = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const payload = {
    kind: 'ayuda', topic: 'agua_comida', province: 'Manabí', place: PRIVADO.lugar, details: PRIVADO.detalle, phone: PRIVADO.telefono,
    photos: [], lopdp_consent_accepted: true, idempotency_key: 'clave-de-antes', written_at: saved_at,
  };
  // Lo que dejaba la versión anterior: la base en su versión 1 y el pedido sin cifrar.
  await page.route('**/antes.html', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>antes</h1>' }));
  await page.goto('/antes.html');
  await page.evaluate((item) => new Promise<void>((resolve, reject) => {
    const abrirla = indexedDB.open('ayudaec-pendientes', 1);
    abrirla.onupgradeneeded = () => abrirla.result.createObjectStore('pedidos', { keyPath: 'key' });
    abrirla.onerror = () => reject(abrirla.error);
    abrirla.onsuccess = () => {
      const tx = abrirla.result.transaction('pedidos', 'readwrite');
      tx.objectStore('pedidos').put(item);
      tx.oncomplete = () => { abrirla.result.close(); resolve(); };
    };
  }), { key: payload.idempotency_key, kind: 'ayuda', saved_at, payload });

  await page.route(ENVIOS, (route) => (route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.fallback()));
  await abrir();
  await expect(espera(page)).toContainText('Falta confirmar la entrega de tu pedido de ayuda');
  await expect(espera(page).getByRole('button', { name: /[Aa]utoriz/ })).toHaveCount(0);
  await expect.poll(() => enElTelefono(page)).toEqual([{ key: 'clave-de-antes', cifrado: true, enClaro: false }]);
  expect(await pedidos(app)).toHaveLength(0);

  await page.unroute(ENVIOS);
  await page.reload();
  await expect(espera(page)).toContainText('Tu pedido de ayuda ya llegó');
  const [pedido, ...otros] = await pedidos(app);
  expect(otros).toHaveLength(0);
  expect(pedido).toMatchObject({ idempotency_key: 'clave-de-antes', written_at: saved_at, details: PRIVADO.detalle });
  expect(pedido.consent.version).toBe('desconocida');
});

test('SIN-16 · El teléfono no puede guardar la copia', async ({ page, app, abrir }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.add = () => { throw new DOMException('Sin espacio', 'QuotaExceededError'); };
  });
  await abrir('ayuda');
  // El peor caso: el servidor sí lo recibió, pero el teléfono no lo sabe ni puede guardarlo.
  await page.route(ENVIOS, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch();
    await route.abort('connectionreset');
  });
  await llenarPedido(page, PRIVADO.detalle);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'este teléfono no pudo guardar una copia. No cierres esta página' })).toBeVisible();
  await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue(PRIVADO.detalle);
  await expect(espera(page)).toBeHidden();
  await page.unroute(ENVIOS);
  await page.getByRole('button', { name: 'Intentar otra vez' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  expect(await pedidos(app), 'el segundo intento usa la misma clave').toHaveLength(1);
});

test('SIN-17 · Corregir un pedido rechazado', async ({ page, context, app, abrir, vigilante }) => {
  vigilante.permitir(/^422 POST \/api\/v1\/quick-reports$/);
  await abrir('ayuda');
  await pedirSinSenal(page);
  await page.route(ENVIOS, (route) => (route.request().method() === 'POST'
    ? route.fulfill({ status: 422, json: { error: 'Revisa el teléfono: le faltan o le sobran números.' } }) : route.fallback()));
  await context.setOffline(false);
  const rechazado = espera(page).getByText('No se pudo enviar tu pedido de ayuda');
  await expect(rechazado).toBeVisible();
  await espera(page).getByRole('button', { name: 'Corregir' }).click();
  await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue(PRIVADO.detalle);

  // Si la persona lo deja a medias, la copia sigue ahí.
  await abrir();
  await expect(rechazado).toBeVisible();
  await page.unroute(ENVIOS);
  await abrir('ayuda');
  await page.getByLabel('Cuéntanos más (opcional)').fill('Pedido inventado y corregido');
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  await expect(espera(page)).toBeHidden();
  expect((await pedidos(app)).map((p) => p.details)).toEqual(['Pedido inventado y corregido']);
});

test('SIN-18 · Un pedido con señal no parece atrasado', async ({ page, app, abrir, entrar, otraPersona }) => {
  // El reloj del teléfono va dos días atrasado.
  await page.clock.install({ time: Date.now() - 2 * 86_400_000 });
  await abrir('ayuda');
  await llenarPedido(page, PRIVADO.detalle);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  const [pedido] = await pedidos(app);
  expect(pedido.written_at).toBeUndefined();

  const equipo = await otraPersona();
  await entrar('coordinator', equipo);
  await abrir('reportes', equipo);
  const fila = equipo.getByRole('list', { name: 'Pedidos y reportes' }).getByRole('listitem').first();
  await expect(fila).toContainText(PRIVADO.detalle);
  await expect(fila).not.toContainText(/escrito el|Se escribió el/);
});

/** Espera a que el teléfono quede listo para abrir la web sin señal y para cerrar pedidos. */
const lista = (page: Page) => page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller && localStorage.getItem('ayudaec_relevo_llave')));
const lleva = (page: Page) => page.getByRole('region', { name: 'Pedidos que llevas' });

/** Lo que leería la cámara de otro teléfono. */
async function mostrarCodigo(page: Page): Promise<string> {
  await espera(page).getByRole('button', { name: 'Que otra persona lo lleve' }).click();
  await expect(page.getByRole('heading', { name: 'Pide que escaneen este código' })).toBeVisible();
  return (await page.getByRole('img', { name: 'Código QR de tu pedido' }).getAttribute('data-link'))!;
}

test('SIN-07 · Lleva un pedido quien nunca había abierto la web', async ({ page, app, abrir, otraPersona }) => {
  await abrir('ayuda');
  await page.waitForLoadState('networkidle');
  await pedirSinSenal(page);
  // Sin la app instalada, lo que dibuja el código tuvo que descargarse antes de perder la señal
  const codigo = await mostrarCodigo(page);

  const lancha = await otraPersona();
  await lancha.context().setOffline(true);
  await lancha.goto(codigo).catch(() => {});
  await lancha.context().setOffline(false);
  // La pestaña conserva el enlace: basta cargarla otra vez con señal
  await lancha.goto(codigo);
  await lancha.getByRole('button', { name: 'Llevar el pedido' }).click();
  await expect(lleva(lancha)).toContainText('Entregaste 1 pedido de ayuda');
  expect(await pedidos(app)).toHaveLength(1);
});

test('SIN-08 · Dejar de llevar un pedido', async ({ page, app, abrir, otraPersona }) => {
  await abrir('ayuda');
  await page.waitForLoadState('networkidle');
  await pedirSinSenal(page);
  const codigo = await mostrarCodigo(page);

  const vecina = await otraPersona();
  await abrir('', vecina);
  // Un código cortado se nota en el momento, cuando todavía se puede escanear otra vez
  await abrir(codigo.split('#')[1].slice(0, -20), vecina);
  await expect(vecina.getByRole('heading', { level: 1, name: 'El código está incompleto' })).toBeVisible();

  await abrir(codigo.split('#')[1], vecina);
  await vecina.context().setOffline(true);
  await vecina.getByRole('button', { name: 'Llevar el pedido' }).click();
  await expect(lleva(vecina)).toContainText('Llevas 1 pedido de ayuda de otra persona');
  await lleva(vecina).getByRole('button', { name: 'Dejar de llevar' }).click();
  await lleva(vecina).getByRole('button', { name: 'Seguir llevando' }).click();
  await lleva(vecina).getByRole('button', { name: 'Dejar de llevar' }).click();
  await lleva(vecina).getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(lleva(vecina)).toBeHidden();
  await vecina.context().setOffline(false);
  await abrir('', vecina);
  await expect(lleva(vecina)).toBeHidden();
  expect(await pedidos(app)).toHaveLength(0);
});

test.describe('con el relevo sin configurar', () => {
  test.use({ entorno: { RELAY_PRIVATE_KEY: '' } });

  test('SIN-09 · Sin configurar, el relevo no se ofrece', async ({ page, abrir }) => {
    const llave = page.waitForResponse((r) => r.url().endsWith('/api/v1/relevo'));
    await abrir('ayuda');
    await llave;
    await expect(page.getByText('¿Sin señal?')).toHaveCount(0);
    await pedirSinSenal(page);
    await expect(espera(page).getByRole('button', { name: 'Enviar ahora' })).toBeVisible();
    await expect(espera(page).getByRole('button', { name: 'Que otra persona lo lleve' })).toBeHidden();
    await page.context().setOffline(false);
    await abrir('relevo');
    await expect(page.getByText('Todavía no está disponible')).toBeVisible();
    await expect(page.getByRole('main').getByRole('list')).toHaveCount(0);
    await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Llevar pedidos desde zonas sin señal' })).toBeHidden();
  });
});

test.describe('con el servidor sin espacio para fotos', () => {
  test.use({ entorno: { UPLOADS_MAX_MB: '0.00001' } });

  test('SIN-25 · El equipo sabe qué fotos no se pudieron guardar', async ({ page, context, app, abrir, entrar, otraPersona }) => {
    const vecina = await otraPersona();
    await abrir('ayuda');
    await page.waitForLoadState('networkidle');
    await context.setOffline(true);
    await llenarPedido(page, PRIVADO.detalle);
    await subirFoto(page);
    await expect(page.getByRole('img', { name: /Foto 1/ })).toBeVisible();
    await page.getByRole('button', { name: 'Pedir ayuda' }).click();
    await vecina.goto(await mostrarCodigo(page));
    await vecina.getByRole('button', { name: 'Llevar el pedido' }).click();
    await expect(lleva(vecina)).toContainText('Entregaste 1 pedido de ayuda');

    const equipo = await otraPersona();
    await entrar('coordinator', equipo);
    await abrir('reportes', equipo);
    const bandeja = equipo.getByRole('main');
    await expect(bandeja).toContainText('Falta 1 foto: se completará si el teléfono original recupera la señal.');

    // El teléfono original recupera la señal y envía la foto, pero no hay dónde guardarla.
    await context.setOffline(false);
    await expect(espera(page)).toContainText('Tu pedido de ayuda ya llegó');
    expect((await pedidos(app))[0].photos).toHaveLength(0);
    await equipo.reload();
    await expect(bandeja).toContainText('Falta 1 foto: llegó, pero no se pudo guardar. Pídela al llamar.');
    await expect(bandeja).not.toContainText('se completará');
    await expect(bandeja).toContainText('Llegó el texto completo, pero no las fotos');
  });
});

test('SIN-26 · Otra persona lleva un pedido que salió de un borrador', async ({ page, context, app, abrir, otraPersona }) => {
  const vecina = await otraPersona();
  await abrir('ayuda');
  await page.waitForLoadState('networkidle');
  await llenarPedido(page, PRIVADO.detalle);
  await subirFoto(page);
  await expect(page.getByRole('img', { name: /Foto 1/ })).toBeVisible();
  await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Continuar borrador' }).click();
  await expect(page.getByRole('img', { name: /Foto 1/ })).toBeVisible();
  await page.getByRole('checkbox', { name: /^Acepto que usen mis datos/ }).check();
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lo guardamos en tu teléfono' })).toBeVisible();
  await page.getByRole('button', { name: 'Mostrar mi clave' }).click();
  const clave = await page.getByLabel('Clave privada para anotar').inputValue();

  await vecina.goto(await mostrarCodigo(page));
  await vecina.getByRole('button', { name: 'Llevar el pedido' }).click();
  await expect(lleva(vecina)).toContainText('Entregaste 1 pedido de ayuda');
  const [traido, ...otros] = await pedidos(app);
  expect(otros).toHaveLength(0);
  expect(traido).toMatchObject({
    idempotency_key: expect.stringMatching(/^borrador-[0-9a-f]{64}$/), place: PRIVADO.lugar, phone: PRIVADO.telefono, details: PRIVADO.detalle,
    consent: { version: LOPDP_CONSENT_VERSION }, relayed: { photos: 1, cut: false }, photos: [],
  });

  await context.setOffline(false);
  await expect(espera(page)).toContainText('Tu pedido de ayuda ya llegó');
  const [completo, ...mas] = await pedidos(app);
  expect(mas).toHaveLength(0);
  expect(completo).toMatchObject({ id: traido.id, consent: traido.consent });
  expect(completo.photos).toHaveLength(1);
  expect(completo.relayed).toBeUndefined();
  await abrir('seguimiento');
  await page.getByLabel('Código del pedido', { exact: true }).fill(traido.id);
  await page.getByLabel('Clave privada', { exact: true }).fill(clave);
  await page.getByRole('button', { name: 'Consultar estado' }).click();
  await expect(page.getByRole('region', { name: 'Estado del pedido' })).toContainText('Recibido');
});

test('SIN-11 · Saber cómo pedir ayuda sin señal', async ({ page, context, abrir }) => {
  const explica = page.getByRole('group').filter({ hasText: 'Otra persona puede llevar tu pedido' });
  const pasos = explica.getByRole('listitem');
  await abrir('reportar');
  await expect(page.getByRole('heading', { level: 1, name: 'Reportar' })).toBeVisible();
  await expect(explica).toHaveCount(0);

  // Con señal sale plegada: no aleja el formulario.
  await abrir('ayuda');
  await expect(explica).toBeVisible();
  await expect(pasos.first()).toBeHidden();
  await page.getByText('¿Sin señal? Otra persona puede llevar tu pedido').click();
  await expect(pasos).toHaveText([/«Pedir ayuda»/, /«Que otra persona lo lleve»/, /le toma una foto.*va dentro del código/, /cuando tenga internet.*Si no entra, no se envía/]);
  await expect(explica).toContainText('no puede leer tu pedido');
  await expect(explica).toContainText('Esto no crea señal');

  // Quien entra sin señal la ve abierta. Lo que dice tiene que pasar de verdad, con los mismos nombres.
  await abrir();
  // Sin la app instalada, lo que dibuja el QR tiene que bajar antes de perder la señal.
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByRole('navigation', { name: 'Qué quieres hacer' }).getByRole('link', { name: /^Necesito ayuda/ }).click();
  await expect(pasos.first()).toBeVisible();
  await pedirSinSenal(page);
  await mostrarCodigo(page);
  await expect(page.getByText('Tu pedido va dentro del código, aunque nadie tenga internet')).toBeVisible();
  await context.setOffline(false);

  // Quien lo va a llevar también sabe hasta dónde sirve y que tiene que entrar para enviarlo.
  await abrir('relevo');
  await expect(page.getByRole('listitem').filter({ hasText: 'Al volver,' })).toContainText('entra a esta página con internet');
  const alcance = page.getByRole('region', { name: 'Qué hace y qué no hace' });
  await expect(alcance.getByRole('listitem')).toHaveText([/sin internet/, /No crea señal/, /fotos adjuntas/, /ECU 911/]);
});

test.describe('con la app instalada en el teléfono', () => {
  test.use({ serviceWorkers: 'allow' });

  test('SIN-06 · Otra persona saca un pedido de una zona sin señal', async ({ page, context, app, abrir, entrar, otraPersona }) => {
    const largo = `${PRIVADO.detalle}. ${'Somos varias familias en la casa comunal. '.repeat(22)}Fin del texto.`;
    const vecina = await otraPersona({ instalada: true });
    await abrir('relevo', vecina);
    await expect(vecina.getByRole('heading', { level: 1, name: 'Lleva pedidos de ayuda' })).toBeVisible();
    await abrir();
    await Promise.all([lista(page), lista(vecina)]);

    // Las dos se quedan sin señal. Una escribe; la otra escanea el código y se lo lleva.
    await vecina.context().setOffline(true);
    await context.setOffline(true);
    await abrir('ayuda');
    await llenarPedido(page, largo);
    await subirFoto(page);
    await expect(page.getByRole('img', { name: /Foto 1/ })).toBeVisible();
    await page.getByRole('button', { name: 'Pedir ayuda' }).click();
    await expect(espera(page)).toContainText('Falta confirmar la entrega de tu pedido de ayuda');
    const codigo = await mostrarCodigo(page);
    expect(await enElTelefono(page), 'la copia sigue cifrada').toMatchObject([{ cifrado: true, enClaro: false }]);
    await expect(page.getByText('En el código no caben las fotos ni una parte de lo que escribiste.')).toBeVisible();

    await vecina.goto(codigo);
    await expect(vecina.getByRole('heading', { level: 1, name: '¿Llevas este pedido de ayuda?' })).toBeVisible();
    await vecina.getByRole('button', { name: 'Llevar el pedido' }).click();
    await expect(lleva(vecina)).toContainText('Llevas 1 pedido de ayuda de otra persona');
    expect(vecina.url(), 'el pedido no queda en la dirección').toMatch(/#relevo$/);
    const guardado = await vecina.evaluate(() => JSON.stringify(localStorage) + document.body.innerText);
    for (const privado of [PRIVADO.telefono, PRIVADO.lugar, PRIVADO.detalle]) expect(guardado).not.toContain(privado);
    expect(await pedidos(app)).toHaveLength(0);

    // Cierra la web, viaja y la abre otra vez donde hay señal.
    await vecina.goto('about:blank');
    await vecina.context().setOffline(false);
    await abrir('', vecina);
    await expect(lleva(vecina)).toContainText('Entregaste 1 pedido de ayuda');
    const [corto, ...otros] = await pedidos(app);
    expect(otros).toHaveLength(0);
    expect(corto).toMatchObject({ phone: PRIVADO.telefono, place: PRIVADO.lugar, relayed: { photos: 1, cut: true }, photos: [] });
    await expect(lleva(vecina)).not.toContainText(corto.id);
    await lleva(vecina).getByRole('button', { name: 'Entendido' }).click();
    await expect(lleva(vecina)).toBeHidden();

    // El equipo ve que lo trajo otra persona y qué falta.
    const equipo = await otraPersona();
    await entrar('coordinator', equipo);
    await abrir('reportes', equipo);
    await expect(equipo.getByRole('main')).toContainText('Lo trajo otra persona en su teléfono. Falta 1 foto y el texto está recortado');

    // Días después, el teléfono original recupera la señal: completa el mismo pedido.
    await context.setOffline(false);
    await expect(espera(page)).toContainText('Tu pedido de ayuda ya llegó');
    await expect(espera(page)).toContainText(corto.id);
    const [completo, ...mas] = await pedidos(app);
    expect(mas).toHaveLength(0);
    expect(completo).toMatchObject({ id: corto.id, details: largo });
    expect(completo.photos).toHaveLength(1);
    expect(completo.relayed).toBeUndefined();
  });

  test('SIN-05 · Abrir la web sin señal', async ({ page, context, abrir }) => {
    await abrir();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: '¿Qué necesitas?' })).toBeVisible();
    await expect(page.getByText('Sin conexión. Ves lo último que se guardó.')).toBeVisible();
    await page.getByRole('navigation', { name: 'Qué quieres hacer' }).getByRole('link', { name: /^Necesito ayuda/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Necesito ayuda' })).toBeVisible();
  });

  test('SIN-04 · El pedido sigue ahí días después', async ({ page, context, app, abrir, entrar, otraPersona }) => {
    const escrito = Date.now() - 5 * 86_400_000;
    await context.clock.install({ time: escrito });
    await abrir('ayuda');
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await pedirSinSenal(page);
    await page.close();

    // Cinco días después, todavía sin señal.
    await context.clock.setSystemTime(Date.now());
    const nueva = await context.newPage();
    await abrir('', nueva);
    expect(Math.abs(await nueva.evaluate(() => Date.now()) - Date.now()), 'el teléfono está en la fecha de hoy').toBeLessThan(60_000);
    await expect(espera(nueva)).toContainText('Falta confirmar la entrega de tu pedido de ayuda');
    expect(await enElTelefono(nueva)).toMatchObject([{ cifrado: true, enClaro: false }]);
    expect(await pedidos(app)).toHaveLength(0);

    await context.setOffline(false);
    await expect(espera(nueva)).toContainText('Tu pedido de ayuda ya llegó');
    const [pedido, ...otros] = await pedidos(app);
    expect(otros).toHaveLength(0);
    expect(pedido).toMatchObject({ details: PRIVADO.detalle, phone: PRIVADO.telefono, consent: { version: LOPDP_CONSENT_VERSION } });
    expect(Math.abs(Date.parse(pedido.written_at) - escrito)).toBeLessThan(120_000);
    expect(await enElTelefono(nueva), 'del contenido no queda copia').toMatchObject([{ cifrado: false, enClaro: false, codigo: pedido.id }]);
    // El código sigue ahí tres días después, hasta que la persona lo anota.
    await context.clock.setSystemTime(Date.now() + 3 * 86_400_000);
    await abrir('', nueva);
    await expect(espera(nueva)).toContainText(pedido.id);
    await espera(nueva).getByRole('button', { name: 'Ya lo anoté' }).click();
    await expect(espera(nueva)).toBeHidden();
    expect(await enElTelefono(nueva)).toEqual([]);

    const equipo = await otraPersona();
    await entrar('coordinator', equipo);
    await abrir('reportes', equipo);
    const fila = equipo.getByRole('list', { name: 'Pedidos y reportes' }).getByRole('listitem').first();
    // Sin abrir la fila ya se ve que no es de hoy.
    await expect(fila.locator('.adm-row__head').first()).toContainText(/, escrito el \d+ /);
    await expect(fila).toContainText('Llegó después: confirma si todavía hace falta.');
  });

  test('SIN-10 · Ver dónde hay ayuda sin señal', async ({ page, context, app, abrir }) => {
    await publicarAyuda(app, await crearCentro(app));
    await abrir();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await abrir('donde-hay-ayuda');
    const lugar = page.getByRole('main').getByRole('listitem').filter({ hasText: NOMBRE_CENTRO });
    await expect(lugar).toBeVisible();
    await expect(page.getByText(/^Última descarga de albergues: /)).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const raw = localStorage.getItem('ayudaecuador:public-reviewed:v1');
      if (!raw) return null;
      try {
        const copy = JSON.parse(raw);
        return copy?.version === 1 && Array.isArray(copy.albergues) && Array.isArray(copy.necesidades) ? copy : null;
      } catch { return null; }
    })).not.toBeNull();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('Sin conexión. Ves lo último que se guardó.')).toBeVisible();
    await lugar.getByRole('button').click();
    await expect(lugar).toContainText('Todos los días, de 9:00 a 13:00');
    await expect(lugar.getByRole('link', { name: /^Cómo llegar/ })).toBeVisible();
    // Los albergues también se guardan en el teléfono: la lista está completa.
    await expect(page.getByText('Ves la última lista disponible')).toBeVisible();
    await expect(page.getByText('No pudimos cargar todos los lugares')).toBeHidden();
  });

  test('SIN-13 · Ver los albergues guardados en «Dónde hay ayuda»', async ({ page, context, app, abrir }, info) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: -0.95, longitude: -80.72, accuracy: 20 });
    await publicarAyuda(app, await crearCentro(app));
    await abrir();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await abrir('donde-hay-ayuda');
    const elegir = (que: string) => page.getByRole('group', { name: 'Qué necesitas' }).locator('label', { hasText: que }).click();
    const albergues = page.getByRole('region', { name: 'Dónde dormir' }).getByRole('listitem');
    const filas = async () => (await albergues.locator('.pub-item__title').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    const aviso = page.getByText('Ves la última lista disponible');
    const buscarCerca = async () => {
      await elegir('Dónde dormir');
      await page.getByRole('button', { name: 'Cerca de mí' }).click();
      await expect(albergues.filter({ hasText: / km/ }).first()).toBeVisible();
    };
    await buscarCerca();
    const conSenal = await filas();
    await albergues.first().getByRole('button').click();
    await expect(albergues.first().getByRole('link', { name: /^Buscar en Google Maps/ })).toBeVisible();
    await expect(aviso).toBeHidden();

    // Se corta la señal con la página abierta: se quitan los enlaces que ya no abren.
    await context.setOffline(true);
    await expect(aviso).toBeVisible();
    await expect(albergues.first().getByRole('link')).toHaveCount(0);

    await page.reload();
    await expect(page.getByText('Sin conexión. Ves lo último que se guardó.')).toBeVisible();
    // La copia sirve para llegar: los mismos albergues, en el mismo orden, con su dirección, su distancia y su fecha.
    await buscarCerca();
    expect(await filas()).toEqual(conSenal);
    // Sin detalle que abrir, la dirección completa va en la fila
    await expect(albergues.first()).toContainText(', Manabí');
    await expect(albergues.first()).toContainText(/ km/);
    await expect(albergues.locator('time')).toHaveCount(conSenal.length);
    await expect(albergues.getByRole('button')).toHaveCount(0);
    await expect(aviso).toBeVisible();
    await expect(page.getByText(/^Última descarga de albergues: Hoy, /)).toBeVisible();
    await expect(page.getByText('No pudimos cargar todos los lugares')).toBeHidden();
    if (info.project.name === 'celular') await page.getByRole('button', { name: 'Ver mapa' }).click();
    await expect(page.getByRole('region', { name: 'Mapa: dónde hay ayuda' }).locator('.pub-pin--center').first()).toBeVisible();
    await elegir('Salud');
    await expect(page.getByRole('region', { name: 'Dónde hay atención de salud' }).getByRole('listitem').first()).toContainText('Albergue.');
    // Sin albergues en una provincia no se afirma que no los hay: solo que la copia no los tiene.
    await elegir('Dónde dormir');
    await page.getByLabel('Provincia', { exact: true }).selectOption('Carchi');
    await expect(page.getByText('La copia disponible no tiene lugares confirmados donde dormir en Carchi.')).toBeVisible();

    await page.getByRole('main').getByRole('link', { name: 'Pedir ayuda' }).click();
    await page.getByRole('radio', { name: 'Un lugar donde dormir' }).check({ force: true });
    const cerca = page.getByRole('region', { name: 'Albergues que conocemos' });
    await expect(cerca.getByRole('listitem').first()).toBeVisible();
    await expect(cerca.getByRole('listitem').getByRole('button')).toHaveCount(0);
    await expect(cerca).toContainText('Ves la última lista disponible');
    await page.getByLabel('Provincia', { exact: true }).selectOption('Carchi');
    await expect(page.getByText('La copia disponible no tiene albergues registrados en Carchi. Puede haber registros nuevos que aún no descargaste. Envía tu pedido igual.')).toBeVisible();

    // Mientras no había señal, el equipo marcó como lleno el primer albergue de la lista.
    await abrir('donde-hay-ayuda');
    await buscarCerca();
    const { body } = await app.api('GET', '/api/public/reviewed');
    const lleno = body.items.find((i: { category: string; title: string }) => i.category === 'albergue' && i.title.replace(/\s*\([^)]*\)$/, '').toLowerCase().endsWith(conSenal[0].toLowerCase()));
    const cambio = await app.api('POST', `/api/v1/intake/${lleno.id}/action`, {
      rol: 'coordinator', body: { action: 'update_status', operational_status: 'saturado', double_confirmed: true },
    });
    expect(cambio.status, cambio.texto).toBe(200);
    expect(await filas(), 'sin señal sigue la lista anterior').toEqual(conSenal);

    // Vuelve la señal: la lista se actualiza sola, y la copia también.
    await context.setOffline(false);
    await expect.poll(async () => (await filas())[0]).toBe(conSenal[1]);
    await expect(aviso).toBeHidden();
    await expect(albergues.first().getByRole('button')).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await buscarCerca();
    expect((await filas())[0]).toBe(conSenal[1]);
  });

  test('SIN-14 · No mostrar albergues de una copia vencida', async ({ page, context, abrir }) => {
    await page.clock.install();
    await abrir();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await abrir('donde-hay-ayuda');
    const lugares = page.getByRole('region', { name: 'Lugares a donde puedes ir' }).locator('tbody tr, li');
    const faltan = page.getByText('No pudimos cargar todos los lugares');
    await expect(lugares.first()).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText('Ves la última lista disponible')).toBeVisible();

    // Pasan más de 72 horas, primero con la página abierta y después al volver a abrirla.
    await page.clock.fastForward(73 * 3_600_000);
    for (const abierta of [true, false]) {
      if (!abierta) await page.reload();
      await expect(faltan).toBeVisible();
      await expect(lugares).toHaveCount(0);
      await expect(page.getByText('Ves la última lista disponible')).toBeHidden();
      await expect(page.getByText('Todavía no tenemos lugares confirmados')).toBeHidden();
      await expect(page.getByRole('main').getByRole('link', { name: 'Pedir ayuda' })).toBeVisible();
    }

    await context.setOffline(false);
    await expect(lugares.first()).toBeVisible();
    await expect(faltan).toBeHidden();
  });

  test('SIN-12 · Consultar albergues y necesidades sin señal', async ({ page, context, abrir }) => {
    await abrir('albergues');
    const albergue = page.getByRole('region', { name: 'Albergues', exact: true }).getByRole('listitem').first();
    await expect(albergue).toBeVisible();
    const nombre = await albergue.locator('.pub-item__title').innerText();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('Sin conexión. Ves lo último que se guardó.')).toBeVisible();
    await expect(albergue).toBeVisible();
    await expect(albergue.locator('.pub-item__title')).toHaveText(nombre, { useInnerText: true });
    await expect(albergue.getByRole('button')).toHaveCount(0);

    await page.evaluate(() => { window.location.hash = 'necesidades'; });
    const necesidad = page.getByRole('region', { name: 'Lo que se necesita', exact: true }).getByRole('listitem').first();
    await expect(necesidad).toBeVisible();
    await expect(necesidad.getByRole('button')).toHaveCount(0);
  });

  test('SIN-27 · La app instalada y sus archivos siguen igual', async ({ page, context, abrir }) => {
    await abrir();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const manifest = await page.evaluate(async () => (await (await fetch('/manifest.webmanifest')).json()) as { start_url: string });
    expect(manifest.start_url).toBe('/');
    const origin = new URL(page.url()).origin;
    for (const file of ['/sw.js', '/registerSW.js', '/icon.svg', '/pwa-192x192.png']) {
      const response = await page.request.get(`${origin}${file}`);
      expect(response.status(), file).toBe(200);
    }
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: '¿Qué necesitas?' })).toBeVisible();
    await expect(page.getByText('Sin conexión. Ves lo último que se guardó.')).toBeVisible();
    await page.getByRole('navigation', { name: 'Qué quieres hacer' }).getByRole('link', { name: /^Necesito ayuda/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Necesito ayuda' })).toBeVisible();
    await context.setOffline(false);
  });

  test('SIN-28 · El estado de la donación se actualiza al volver la señal', async ({ app, page, context, abrir }) => {
    await abrir();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await abrir('mi-donacion');
    await page.getByRole('radio', { name: 'Agua segura' }).check();
    await page.getByLabel('¿Qué va en la caja?').fill('Agua de prueba');
    await page.getByLabel('¿Cuánto?').fill('2 cajas');
    await page.getByLabel('¿De qué provincia sale?').selectOption('Pichincha');
    await page.getByLabel('¿En qué provincia está el centro?').selectOption('Azuay');
    await page.getByLabel('¿A qué centro la llevas?').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Crear mi QR' }).click();
    const ficha = page.getByRole('listitem', { name: /^Donación DON-EC-/ });
    await expect(ficha.getByText('Todavía no llega')).toBeVisible();
    const folio = (await ficha.getAttribute('aria-label'))!.replace('Donación ', '');
    const qr = ficha.getByRole('img', { name: `Código QR de ${folio}` });
    const ruta = `/api/v1/donations/${folio}`;
    await page.waitForFunction(async path => !!(await caches.match(path)), ruta + '/qr');
    await context.setOffline(true);
    await page.reload();
    await expect(qr).toBeVisible();
    const recibido = await app.api('POST', ruta + '/confirm-qr', {
      rol: 'coordinator', body: { receiver_name: 'Bodega de prueba' },
    });
    expect(recibido.status).toBe(200);
    await context.setOffline(false);
    await expect(ficha.getByText('¡Llegó!')).toBeVisible();
    await expect(qr).toBeVisible();

    // El teléfono tiene señal, pero el servidor no responde al volver a la pestaña.
    await app.detener();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(ficha.getByText(/Último estado guardado/)).toBeVisible();
    await expect(qr).toBeVisible();
    await app.iniciar();
    const entrega = await app.api('PATCH', ruta + '/status', { rol: 'super_admin', body: { status: 'entregado' } });
    expect(entrega.status).toBe(200);
    await ficha.getByRole('button', { name: 'Volver a intentar' }).click();
    await expect(ficha.getByText('¡Ya se entregó!')).toBeVisible();
    await expect(ficha.getByText(/Último estado guardado/)).toHaveCount(0);
  });
});
