import { LOPDP_CONSENT_VERSION } from '../../src/types/consent.ts';
import { expect, test, type Page } from './soporte/base.ts';
import { llenarPedido, pedidos, PRIVADO, subirFoto } from './soporte/datos.ts';

const ENVIOS = '/api/v1/quick-reports';
const borrador = (page: Page) => page.getByRole('region', { name: 'Borrador privado' });
const consentimiento = (page: Page) => page.getByRole('checkbox', { name: /^Acepto que usen mis datos/ });

async function comprobarConsulta(page: Page, codigo: string, clave: string) {
  await page.getByLabel('Código del pedido', { exact: true }).fill(codigo);
  await page.getByLabel('Clave privada', { exact: true }).fill(clave);
  await page.getByRole('button', { name: 'Consultar estado' }).click();
  await expect(page.getByRole('region', { name: 'Estado del pedido' })).toContainText('Recibido');
}

const FORMULARIOS = [
  { kind: 'ayuda', hash: 'ayuda', topic: 'Agua o comida', details: 'Cuéntanos más (opcional)', phone: 'Tu teléfono', send: 'Pedir ayuda', done: 'Guardamos tu pedido' },
  { kind: 'reporte', hash: 'reportar', topic: 'Vía cerrada', details: 'Cuenta qué pasa', phone: 'Tu teléfono (opcional)', send: 'Enviar reporte', done: 'Guardamos tu reporte' },
] as const;

test.describe('borradores privados en este navegador', () => {
  test.use({ serviceWorkers: 'allow' });

  for (const form of FORMULARIOS) {
    test(`SIN-19 · Guardar sin señal y continuar con sus fotos (${form.kind})`, async ({ page, context, app, abrir }) => {
      const enviados: unknown[] = [];
      context.on('request', (request) => {
        if (request.method() === 'POST' && new URL(request.url()).pathname === ENVIOS) enviados.push(request.postDataJSON());
      });
      await abrir(form.hash);
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await page.getByRole('radio', { name: form.topic }).check({ force: true });
      await page.getByLabel('Provincia', { exact: true }).selectOption('Manabí');
      await page.getByLabel('Lugar', { exact: true }).fill(PRIVADO.lugar);
      await page.getByLabel(form.details, { exact: true }).fill(PRIVADO.detalle);
      await page.getByLabel(form.phone, { exact: true }).fill(PRIVADO.telefono);
      await subirFoto(page);
      await expect(page.getByRole('img', { name: 'Foto 1', exact: true })).toBeVisible();
      await consentimiento(page).check();
      await context.setOffline(true);
      await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
      await expect(borrador(page)).toContainText('Tienes un borrador guardado');
      await expect(borrador(page)).toContainText('Recuperar la señal solo envía lo que ya pusiste en espera.');
      await expect(borrador(page)).toContainText('Cualquiera que use este navegador puede abrirlo.');
      await expect(page.getByLabel(form.details, { exact: true })).toHaveValue('');
      await expect(page.getByRole('img', { name: 'Foto 1', exact: true })).toHaveCount(0);
      await page.close();

      const nueva = await context.newPage();
      await abrir(form.hash, nueva);
      await expect(borrador(nueva).getByRole('button', { name: 'Continuar borrador' })).toBeVisible();
      await expect(nueva.getByLabel(form.details, { exact: true })).toHaveValue('');
      await expect(nueva.getByLabel(form.phone, { exact: true })).toHaveValue('');
      await expect(nueva.getByRole('region', { name: 'Lo que enviaste' })).toBeHidden();
      await borrador(nueva).getByRole('button', { name: 'Continuar borrador' }).click();
      await expect(nueva.getByLabel(form.details, { exact: true })).toHaveValue(PRIVADO.detalle);
      await expect(nueva.getByLabel(form.phone, { exact: true })).toHaveValue(PRIVADO.telefono);
      await expect(nueva.getByRole('img', { name: 'Foto 1', exact: true })).toBeVisible();
      await expect(consentimiento(nueva)).not.toBeChecked();
      await nueva.getByLabel(form.details, { exact: true }).fill(`${PRIVADO.detalle} editado`);
      const textoEnSesion = await nueva.evaluate(() => Object.values(sessionStorage).join('\n'));
      expect(textoEnSesion).not.toContain(PRIVADO.detalle);
      expect(textoEnSesion).not.toContain(PRIVADO.telefono);
      await context.setOffline(false);
      await expect(nueva.getByText('Sin conexión. Ves lo último que se guardó.')).toBeHidden();
      expect(await pedidos(app)).toHaveLength(0);
      expect(enviados).toHaveLength(0);

      await nueva.getByRole('button', { name: form.send, exact: true }).click();
      await expect(nueva.getByText(form.kind === 'ayuda'
        ? 'Marca que aceptas el uso de tus datos para pedir ayuda.'
        : 'Marca que aceptas el uso de tus datos para enviar el reporte.')).toBeVisible();
      expect(enviados).toHaveLength(0);
      await consentimiento(nueva).check();
      await nueva.getByRole('button', { name: form.send, exact: true }).click();
      await expect(nueva.getByRole('heading', { level: 1, name: form.done })).toBeVisible();
      const [enviado, ...otros] = await pedidos(app);
      expect(otros).toHaveLength(0);
      expect(enviado).toMatchObject({ kind: form.kind, details: `${PRIVADO.detalle} editado`, phone: PRIVADO.telefono });
      expect(enviado.photos).toHaveLength(1);
      expect(enviados).toHaveLength(1);
      expect(enviado.consent.version).toBe(LOPDP_CONSENT_VERSION);
      const mostrar = nueva.getByRole('button', { name: 'Mostrar mi clave' });
      if (form.kind === 'ayuda') {
        await mostrar.click();
        const clave = await nueva.getByLabel('Clave privada para anotar').inputValue();
        await abrir('seguimiento', nueva);
        await comprobarConsulta(nueva, enviado.id, clave);
      } else {
        await expect(mostrar).toHaveCount(0);
      }
      await abrir('', nueva);
      await abrir(form.hash, nueva);
      await expect(borrador(nueva).getByRole('button', { name: 'Continuar borrador' })).toHaveCount(0);
      await expect(nueva.getByLabel(form.details, { exact: true })).toHaveValue('');
      await expect(consentimiento(nueva)).not.toBeChecked();
    });
  }

  test('SIN-20 · Una pestaña no sobrescribe una versión guardada más reciente', async ({ page, context, abrir }) => {
    await abrir('ayuda');
    await page.getByLabel('Cuéntanos más (opcional)').fill('Borrador inicial inventado');
    await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
    await expect(borrador(page)).toContainText('Tienes un borrador guardado');
    const otra = await context.newPage();
    await abrir('ayuda', otra);
    for (const donde of [page, otra]) {
      await borrador(donde).getByRole('button', { name: 'Continuar borrador', exact: true }).click();
      await expect(donde.getByLabel('Cuéntanos más (opcional)')).toHaveValue('Borrador inicial inventado');
    }
    await page.getByLabel('Cuéntanos más (opcional)').fill('Versión más reciente inventada');
    await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
    await expect(borrador(page)).toContainText('Tienes un borrador guardado');
    await otra.getByLabel('Cuéntanos más (opcional)').fill('Cambios de la otra pestaña');
    await otra.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
    await expect(borrador(otra)).toContainText('El borrador guardado cambió en otra pestaña.');
    await expect(otra.getByLabel('Cuéntanos más (opcional)')).toHaveValue('Cambios de la otra pestaña');
    await borrador(otra).getByRole('button', { name: 'Continuar borrador', exact: true }).click();
    await borrador(otra).getByRole('button', { name: 'Sí, continuar borrador', exact: true }).click();
    await expect(otra.getByLabel('Cuéntanos más (opcional)')).toHaveValue('Versión más reciente inventada');
  });

  test('SIN-21 · Guardar incompleto, editar y confirmar antes de descartar', async ({ page, app, abrir }) => {
    await abrir('ayuda');
    const guardar = page.getByRole('button', { name: 'Guardar borrador', exact: true });
    await expect(guardar).toBeDisabled();
    await page.getByLabel('Cuéntanos más (opcional)').fill(PRIVADO.detalle);
    await guardar.click();
    await expect(borrador(page)).toContainText('Tienes un borrador guardado');
    await borrador(page).getByRole('button', { name: 'Continuar borrador' }).click();
    // Abrir el borrador toma un momento: si se escribe antes, el texto guardado tapa el nuevo
    await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue(PRIVADO.detalle);
    await page.getByLabel('Cuéntanos más (opcional)').fill('Borrador incompleto corregido');
    await guardar.click();
    await expect(borrador(page)).toContainText('Tienes un borrador guardado');
    await page.reload();
    await borrador(page).getByRole('button', { name: 'Continuar borrador' }).click();
    await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue('Borrador incompleto corregido');
    await subirFoto(page);
    await expect(page.getByRole('img', { name: 'Foto 1', exact: true })).toBeVisible();
    await consentimiento(page).check();
    await borrador(page).getByRole('button', { name: 'Borrar borrador', exact: true }).click();
    await borrador(page).getByRole('button', { name: 'No borrar', exact: true }).click();
    await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue('Borrador incompleto corregido');
    await expect(page.getByRole('img', { name: 'Foto 1', exact: true })).toBeVisible();
    await expect(consentimiento(page)).toBeChecked();
    await borrador(page).getByRole('button', { name: 'Borrar borrador', exact: true }).click();
    await expect(borrador(page)).toContainText('se vaciarán los datos y fotos');
    await borrador(page).getByRole('button', { name: 'Sí, borrar borrador', exact: true }).click();
    await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue('');
    await expect(page.getByRole('img', { name: 'Foto 1', exact: true })).toHaveCount(0);
    await expect(consentimiento(page)).not.toBeChecked();
    await expect(borrador(page).getByRole('button', { name: 'Continuar borrador' })).toHaveCount(0);
    await page.reload();
    await expect(borrador(page).getByRole('button', { name: 'Continuar borrador' })).toHaveCount(0);
    await expect(page.getByLabel('Cuéntanos más (opcional)')).toHaveValue('');
    expect(await pedidos(app)).toHaveLength(0);
  });

  test('SIN-22 · Un borrador guardado no reemplaza otro formulario sin permiso', async ({ page, abrir }) => {
    await abrir('reportar');
    const texto = page.getByLabel('Cuenta qué pasa', { exact: true });
    await texto.fill('Reporte inventado guardado');
    await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
    await expect(borrador(page)).toContainText('Tienes un borrador guardado');
    await texto.fill('Otro reporte que sigo escribiendo');
    await page.getByRole('button', { name: 'Guardar borrador', exact: true }).click();
    await expect(borrador(page)).toContainText('Continúa o borra el borrador guardado antes de guardar otro.');
    await expect(texto).toHaveValue('Otro reporte que sigo escribiendo');
    await borrador(page).getByRole('button', { name: 'Continuar borrador', exact: true }).click();
    await borrador(page).getByRole('button', { name: 'Seguir escribiendo', exact: true }).click();
    await expect(texto).toHaveValue('Otro reporte que sigo escribiendo');
    await borrador(page).getByRole('button', { name: 'Continuar borrador', exact: true }).click();
    await borrador(page).getByRole('button', { name: 'Sí, continuar borrador', exact: true }).click();
    await expect(texto).toHaveValue('Reporte inventado guardado');
  });
});

async function abrirEnDosPestanas(page: Page, abrir: (hash: string, page?: Page) => Promise<void>) {
  await abrir('ayuda');
  await llenarPedido(page, PRIVADO.detalle);
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(borrador(page)).toContainText('Tienes un borrador guardado');
  const otra = await page.context().newPage();
  await abrir('ayuda', otra);
  for (const vista of [page, otra]) {
    await borrador(vista).getByRole('button', { name: 'Continuar borrador' }).click();
    await expect(vista.getByLabel('Cuéntanos más (opcional)')).toHaveValue(PRIVADO.detalle);
    await consentimiento(vista).check();
  }
  return otra;
}

test('SIN-23 · Dos pestañas envían el mismo borrador sin duplicarlo', async ({ page, context, app, abrir }) => {
  const otra = await abrirEnDosPestanas(page, abrir);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lo guardamos en tu teléfono' })).toBeVisible();
  await page.getByRole('button', { name: 'Mostrar mi clave' }).click();
  const clave = await page.getByLabel('Clave privada para anotar').inputValue();
  await otra.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(borrador(otra)).toContainText('El borrador guardado cambió en otra pestaña.');
  await otra.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(otra.getByRole('heading', { level: 1, name: 'Lo guardamos en tu teléfono' })).toBeVisible();
  await expect(otra.getByRole('button', { name: 'Mostrar mi clave' })).toHaveCount(0);
  await expect(otra.getByRole('region', { name: 'Lo que enviaste' }).getByRole('button', { name: 'Enviar ahora' })).toHaveCount(1);
  expect(await pedidos(app)).toHaveLength(0);
  await page.close();
  await context.setOffline(false);
  await expect(otra.getByRole('heading', { level: 1, name: 'Listo, ya lo recibimos' })).toBeVisible();
  const recibidos = await pedidos(app);
  expect(recibidos).toHaveLength(1);
  await expect(otra.getByRole('button', { name: 'Mostrar mi clave' })).toHaveCount(0);
  await abrir('seguimiento', otra);
  await comprobarConsulta(otra, recibidos[0].id, clave);
});

test('SIN-24 · Un borrador ya enviado en otra pestaña no ofrece una segunda clave', async ({ page, context, app, abrir }) => {
  const otra = await abrirEnDosPestanas(page, abrir);
  await page.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mostrar mi clave' })).toBeVisible();
  await context.setOffline(true);
  await otra.getByRole('button', { name: 'Pedir ayuda' }).click();
  await expect(otra.getByText(/Este borrador se envió, se borró o cambió/)).toBeVisible();
  await expect(otra.getByRole('button', { name: 'Mostrar mi clave' })).toHaveCount(0);
  await expect(otra.getByRole('region', { name: 'Lo que enviaste' })).toBeHidden();
  await context.setOffline(false);
  expect(await pedidos(app)).toHaveLength(1);
});
