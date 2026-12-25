import { expect, test, type Page } from './soporte/base.ts';
import { PERSONAS } from './soporte/authentik.ts';
import { CENTRO, crearDonacion, crearPedido, PRIVADO } from './soporte/datos.ts';
import { ROLES } from './soporte/servidor.ts';

const SECCIONES = {
  reportes: 'Reportes por atender', timeline: 'Cronología', centros: 'Centros y mapa', danos: 'Vías y alertas', donaciones: 'Donaciones',
  voluntarios: 'Voluntarios', verificacion: 'Verificación', paquidermus: 'Aplicaciones y claves', mesh: 'Sin conexión y QR', federado: 'Red entre entidades',
  ontologia: 'Tipos de datos', personas: 'Personas y mascotas', informes: 'Informes .lnd', stack: 'Sistema y documentos', api: 'API y MCP',
  // Otras direcciones de las mismas secciones, que ya circulan en enlaces.
  solicitudes: 'Centros y mapa', noticias: 'Vías y alertas', entidades: 'Vías y alertas', ucan: 'Sin conexión y QR', federated: 'Red entre entidades', ontology: 'Tipos de datos',
};
const PESTANAS: Record<string, [lista: string, pestanas: string[]]> = {
  reportes: ['Reportes', ['Pedidos de ayuda', 'Muro', 'Por revisar', 'Publicados', 'Agregar', 'Datos personales']],
  centros: ['Centros y mapa', ['Centros', 'Solicitudes y avisos', 'Lo que dice la gente']],
  danos: ['Vías, alertas y gobernanza', ['Vías y daños', 'Alertas y noticias', 'Entidades']],
  donaciones: ['Donaciones', ['Registrar', 'Seguimiento', 'Confirmar recepción']],
  voluntarios: ['Voluntarios', ['Actividades', 'Personas', 'Inscribir', 'Tareas desde casa']],
  verificacion: ['Herramientas de verificación', ['Fuentes', 'Noticias y rumores']],
  informes: ['Herramientas de informes y datos', ['Buscar y leer', 'Crear un informe']],
  stack: ['Stack y documentación', ['Sistema', 'Para colaborar', 'Lo que viene']],
  api: ['Secciones de API', ['Direcciones', 'Agentes de IA', 'Conectores', 'Leer una nota']],
  federado: ['Herramientas de la red', ['Cargas', 'Urgencia', 'Radio y SMS', 'Servidores y permisos', 'Instalar un servidor']],
  ontologia: ['Herramientas de tipos de datos', ['Tipos', 'Conexiones', 'Explorar datos', 'Servicios externos']],
  mesh: ['Herramientas sin conexión y QR', ['Crear permiso', 'Comprobar permiso', 'Pasar datos sin internet', 'Enlaces y QR']],
};

/** Espera a que la sección termine de pedir sus datos, para ver también sus errores. */
const cargada = async (page: Page) => {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
};
const enCelular = (page: Page) => page.viewportSize()!.width < 1024;

test('PAN-01 · Entrar y salir con credencial', async ({ page, app, abrir, entrar, vigilante }) => {
  vigilante.permitir(/^401 POST \/api\/v1\/auth\/curator-session$/);
  await crearPedido(app);
  await abrir('panel');
  await page.getByRole('banner').getByRole('button', { name: 'Entrar' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Entrar al panel del equipo' });
  await dialogo.getByLabel('Credencial del equipo').fill('credencial-falsa');
  await dialogo.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(dialogo.getByLabel('Credencial del equipo')).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.press('Escape');

  await entrar('coordinator');
  await expect(page.getByRole('heading', { level: 1, name: 'Por atender' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Por atender' })).toBeVisible();
  await abrir('reportes');
  await page.getByRole('list', { name: 'Pedidos y reportes' }).getByRole('button').first().click();
  await expect(page.getByRole('main')).toContainText(PRIVADO.lugar);

  await page.getByRole('banner').getByRole('button', { name: 'Coordinación' }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByText('Cerraste la sesión.')).toBeVisible();
  await page.keyboard.press('Escape');
  for (const recargar of [false, true]) {
    if (recargar) await page.reload();
    await expect(page.getByText('Los pedidos son privados')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(PRIVADO.lugar);
  }
});

test.describe('con cuentas de Authentik', () => {
  test.use({ cuentas: true });

  test('PAN-02 · Entrar con cuenta propia', async ({ page, abrir, entrarConCuenta }) => {
    const nombres = { super_admin: 'Administración', coordinator: 'Coordinación', official_media: 'Medio oficial', field_reporter: 'Reportero de campo', center_admin: 'Gestor de centro' };
    for (const rol of ROLES) {
      await abrir('panel');
      await entrarConCuenta(rol);
      await page.getByRole('banner').getByRole('button', { name: PERSONAS[rol].nombre }).click();
      const sesion = page.getByRole('dialog', { name: 'Tu sesión' });
      await expect(sesion.getByRole('paragraph').first()).toContainText(nombres[rol]);
      await sesion.getByRole('button', { name: 'Cerrar sesión' }).click();
      await expect(page.getByRole('heading', { name: 'Saliste de Authentik' })).toBeVisible();
    }
    await abrir('panel');
    await expect(page.getByRole('heading', { level: 1, name: 'Panel de información' })).toBeVisible();
  });

  test('PAN-03 · Cuenta sin permisos o entrada cancelada', async ({ page, abrir, entrarConCuenta }) => {
    await abrir('panel');
    await entrarConCuenta('sin_grupo');
    const dialogo = page.getByRole('dialog', { name: 'Entrar al panel del equipo' });
    await expect(dialogo.getByText('Tu cuenta todavía no tiene permisos')).toBeVisible();

    await dialogo.getByRole('button', { name: 'Entrar con mi cuenta' }).click();
    await page.getByRole('link', { name: 'Cancelar' }).click();
    await expect(dialogo.getByText('No terminaste de entrar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Entrar' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Panel de información' })).toBeVisible();
  });
});

for (const rol of ['visitante', ...ROLES] as const) {
  test(`PAN-04 · Cada sección abre sin errores (${rol})`, async ({ page, abrir, entrar, revisarPagina }) => {
    await abrir('panel');
    if (rol !== 'visitante') await entrar(rol);
    await expect(page.getByRole('heading', { level: 1, name: rol === 'visitante' ? 'Panel de información' : 'Por atender' })).toBeVisible();
    for (const [hash, titulo] of Object.entries(SECCIONES)) {
      await test.step(`#${hash}`, async () => {
        await abrir(hash);
        await expect(page.getByRole('heading', { level: 1, name: titulo, exact: true })).toBeVisible();
        await cargada(page);
        await revisarPagina();
      });
    }
  });
}

test('PAN-05 · Cada pestaña abre sin errores', async ({ page, abrir, entrar, revisarPagina }) => {
  await abrir('panel');
  await entrar('super_admin');
  for (const [hash, [lista, pestanas]] of Object.entries(PESTANAS)) {
    await test.step(`#${hash}`, async () => {
      await abrir(hash);
      const tabs = page.getByRole('tablist', { name: lista, exact: true }).getByRole('tab');
      await expect(tabs).toHaveText(pestanas.map((p) => new RegExp(`^${p}( \\(?\\d+\\)?)?$`)));
      for (const [i, nombre] of pestanas.entries()) {
        await tabs.nth(i).click();
        await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
        await cargada(page);
        expect((await page.getByRole('main').innerText()).length, nombre).toBeGreaterThan(80);
        await revisarPagina();
      }
    });
  }
  await abrir(`centro-${CENTRO}`);
  const ficha = page.getByRole('tablist', { name: 'Ficha' });
  await ficha.getByRole('tab', { name: 'Mensaje interno' }).click();
  await expect(ficha.getByRole('tab', { name: 'Mensaje interno' })).toHaveAttribute('aria-selected', 'true');
  await ficha.getByRole('tab', { name: 'Datos' }).click();
  await expect(ficha.getByRole('tab', { name: 'Datos' })).toHaveAttribute('aria-selected', 'true');
});

test('PAN-06 · Moverse por el menú', async ({ page, abrir }) => {
  await abrir('panel');
  const celular = enCelular(page);
  const ir = async (nombre: string, tecnico = false) => {
    if (celular) await page.getByRole('button', { name: 'Abrir el menú' }).click();
    const menu = page.getByRole('navigation', { name: 'Secciones' });
    if (tecnico) {
      await menu.getByText('Técnico', { exact: true }).click();
      await expect(menu.getByRole('link', { name: 'API y MCP' })).toBeVisible();
      await expect(menu.getByRole('link', { name: 'Aplicaciones y claves' })).toHaveCount(0);
    }
    await menu.getByRole('link', { name: nombre, exact: true }).click();
    if (celular) await expect(menu).toBeHidden();
    else await expect(menu.getByRole('link', { name: nombre, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { level: 1, name: nombre, exact: true })).toBeVisible();
  };
  await ir('Centros y mapa');
  await ir('API y MCP', true);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Centros y mapa' })).toBeVisible();
  if (celular) await page.getByRole('button', { name: 'Abrir el menú' }).click();
  await page.getByRole('link', { name: 'Ver el sitio público' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '¿Qué necesitas?' })).toBeVisible();
});

test('PAN-07 · Enlaces directos del panel', async ({ page, app, abrir }) => {
  const centro = (await app.api('GET', '/api/public/centers')).body.centers.find((c: { slug: string }) => c.slug === CENTRO);
  await abrir(`centro-${CENTRO}`);
  await expect(page.getByRole('dialog', { name: centro.name })).toBeVisible();

  const folio = await crearDonacion(app);
  await abrir(`lote-${folio}`);
  await expect(page.getByRole('tab', { name: 'Confirmar recepción' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Folio o enlace de la etiqueta')).toHaveValue(folio);
  const lotes = (await app.api('GET', '/api/v1/donations', { rol: 'super_admin' })).body;
  expect(JSON.stringify(lotes)).toContain(folio);
  expect(JSON.stringify(lotes)).not.toContain('"entregado"');

  const fuente = (await app.api('GET', '/api/v1/sources')).body.sources[0];
  await abrir(`fuente-${fuente.code}`);
  await expect(page.getByRole('dialog', { name: fuente.title })).toBeVisible();

  await page.goto(`/r/${fuente.short_code}`);
  await expect(page).toHaveURL(new RegExp(`#fuente-${fuente.code}$`));
  await expect(page.getByRole('dialog', { name: fuente.title })).toBeVisible();
});

test('PAN-08 · Buscar y ajustar la pantalla', async ({ page, abrir }) => {
  await abrir('panel');
  await page.getByRole('banner').getByRole('button', { name: 'Buscar' }).click();
  const buscador = page.getByRole('dialog', { name: 'Buscar' });
  await buscador.getByLabel('Centro, ciudad, artículo o sección').fill('Cronología');
  await buscador.getByRole('button', { name: 'Cronología' }).click();
  await expect(buscador).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Cronología' })).toBeVisible();

  const fondo = () => page.evaluate(() => getComputedStyle(document.querySelector('main')!.closest('.adm')!).backgroundColor);
  const claro = await fondo();
  await page.getByRole('banner').getByRole('button', { name: 'Pantalla y lectura' }).click();
  const ajustes = page.getByRole('dialog', { name: 'Pantalla y lectura' });
  await ajustes.getByRole('button', { name: 'Oscuro' }).click();
  await ajustes.getByRole('button', { name: 'Listo' }).click();
  await expect.poll(fondo).not.toBe(claro);
  const oscuro = await fondo();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Cronología' })).toBeVisible();
  await expect.poll(fondo).toBe(oscuro);
});

test.describe('sin clave de cifrado', () => {
  test.use({ entorno: { LOPDP_HMAC_KEY: '' } });

  test('PAN-09 · Saber que falta la clave de cifrado', async ({ page, app, abrir, entrar, otraPersona }) => {
    const aviso = (donde: Page) => donde.getByText('Los pedidos de ayuda se guardan sin cifrar');
    const sesion = async (rol?: 'official_media') => (await app.api('GET', '/api/v1/auth/me', { rol })).body;
    await abrir('panel');
    await expect(page.getByRole('heading', { level: 1, name: 'Panel de información' })).toBeVisible();
    await expect(aviso(page)).toHaveCount(0);
    expect(await sesion()).not.toHaveProperty('unencrypted');
    expect(await sesion('official_media')).not.toHaveProperty('unencrypted');

    for (const rol of ['super_admin', 'coordinator', 'official_media'] as const) {
      const persona = await otraPersona();
      await abrir('panel', persona);
      await entrar(rol, persona);
      await expect(persona.getByRole('heading', { level: 1, name: 'Por atender' })).toBeVisible();
      await expect(aviso(persona)).toHaveCount(rol === 'official_media' ? 0 : 1);
    }

    await entrar('super_admin');
    await expect(aviso(page)).toBeVisible();
    await expect(page.getByRole('main')).toContainText('LOPDP_HMAC_KEY');
    app.extra.entorno = { LOPDP_HMAC_KEY: 'b'.repeat(64) };
    await app.reiniciar();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Por atender' })).toBeVisible();
    await expect(aviso(page)).toHaveCount(0);
  });
});
