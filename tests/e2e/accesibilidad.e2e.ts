import { expect, test, type Page } from './soporte/base.ts';
import { pedidos, PRIVADO } from './soporte/datos.ts';

const PUBLICAS = ['', 'ayuda', 'seguimiento', 'donde-hay-ayuda', 'donar', 'reportar', 'mapa', 'datos', 'vias', 'albergues', 'alertas', 'necesidades', 'provincias', 'dia-por-dia', 'ya-ayude', 'muro', 'relevo', 'quienes-somos', 'terminos', 'privacidad'];
const PANEL = ['panel', 'reportes', 'timeline', 'centros', 'solicitudes', 'danos', 'noticias', 'entidades', 'donaciones', 'voluntarios', 'verificacion', 'paquidermus', 'mesh', 'federado', 'ontologia', 'personas', 'informes', 'stack', 'api'];

/** El mapa carga después que la página: sin esperarlo, sus puntos se quedan sin revisar. */
const CON_MAPA = ['mapa', 'centros', 'solicitudes'];

/** Controles e imágenes que un lector de pantalla anunciaría sin nombre, o solo con un signo como «×». */
async function sinNombre(page: Page) {
  const arbol = await page.locator('body').ariaSnapshot();
  return arbol.split('\n').filter((l) => /^\s*- '?(button|link|textbox|searchbox|combobox|listbox|checkbox|radio|switch|slider|spinbutton|tab|img|dialog)(?![\w-])(?! "[^"]*[\p{L}\p{N}])/u.test(l));
}

for (const rol of ['visitante', 'super_admin'] as const) {
  test(`ACC-01 · Todo control tiene nombre (${rol})`, async ({ page, abrir, entrar }) => {
    test.slow();
    if (rol !== 'visitante') await entrar(rol);
    for (const hash of rol === 'visitante' ? [...PUBLICAS, ...PANEL] : PANEL) {
      await test.step(`#${hash}`, async () => {
        await abrir(hash);
        await page.waitForLoadState('networkidle');
        if (CON_MAPA.includes(hash)) {
          // En el celular, el mapa de la emergencia ya sale abierto; en los demás se abre primero la lista.
          if (page.viewportSize()!.width < 1024 && hash !== 'mapa') await page.getByRole('button', { name: /^(Ver mapa|Mapa)$/ }).click();
          await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible();
        }
        expect(await sinNombre(page), `controles sin nombre en #${hash}`).toEqual([]);
        await expect(page.getByRole('heading', { level: 1 }), `títulos principales en #${hash}`).toHaveCount(1);
        await expect(page.locator('html')).toHaveAttribute('lang', /^es/);
      });
    }
  });
}

/** Lo que tiene el foco: si se nota a la vista y qué texto dice. */
const foco = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return null;
  const estilo = getComputedStyle(el);
  const caja = el.getBoundingClientRect();
  return {
    nombre: (el.getAttribute('aria-label') ?? el.innerText ?? '').trim().replace(/\s+/g, ' '),
    seNota: (estilo.outlineStyle !== 'none' && parseFloat(estilo.outlineWidth) > 0) || estilo.boxShadow !== 'none',
    enPantalla: caja.bottom > 0 && caja.top < innerHeight,
  };
});

test('ACC-02 · Usar la web con teclado', async ({ page, app, abrir }) => {
  await abrir();
  await page.keyboard.press('Tab');
  expect((await foco(page))?.nombre).toBe('Ir al contenido');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('main')))).toBe(true);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const recorrido: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const actual = await foco(page);
    if (!actual) break;
    expect(actual, `el foco no se ve en «${actual.nombre}»`).toMatchObject({ seNota: true, enPantalla: true });
    recorrido.push(actual.nombre);
  }
  expect(recorrido.join(' | ')).toMatch(/Necesito ayuda.*Quiero donar.*Reportar/);

  await page.getByRole('navigation', { name: 'Qué quieres hacer' }).getByRole('link', { name: /^Necesito ayuda/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Necesito ayuda' })).toBeFocused();

  const tabHasta = async (selector: string) => {
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate((s) => Boolean(document.activeElement?.matches(s)), selector)) return;
    }
    throw new Error(`con Tab no se llega a ${selector}`);
  };
  await tabHasta('input[name="topic"]');
  await page.keyboard.press('Space');
  await tabHasta('select');
  await page.keyboard.type('Manab');
  await expect(page.getByLabel('Provincia', { exact: true })).toHaveValue('Manabí');
  await tabHasta('input:not([type="file"]):not([type="checkbox"])');
  await page.keyboard.type(PRIVADO.lugar);
  await tabHasta('input[type="tel"]');
  await page.keyboard.type(PRIVADO.telefono);
  await tabHasta('input[type="checkbox"]');
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Pedir ayuda' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Guardamos tu pedido' })).toBeFocused();
  expect((await pedidos(app))[0]).toMatchObject({ place: PRIVADO.lugar, phone: PRIVADO.telefono, province: 'Manabí' });
});

test('ACC-03 · Ventanas y pestañas con teclado', async ({ page, abrir }) => {
  await abrir('centros');
  const entrar = page.getByRole('banner').getByRole('button', { name: 'Entrar' });
  await entrar.focus();
  await page.keyboard.press('Enter');
  const dialogo = page.getByRole('dialog', { name: 'Entrar al panel del equipo' });
  await expect(dialogo.getByLabel('Credencial del equipo')).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    // Entre vuelta y vuelta el foco puede pasar por la barra del navegador, pero nunca por la página de atrás.
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest('dialog')))).toBe(true);
  }
  await dialogo.getByLabel('Credencial del equipo').focus();
  await page.keyboard.press('Escape');
  await expect(dialogo).toBeHidden();
  await expect(entrar).toBeFocused();

  const pestanas = page.getByRole('tablist', { name: 'Centros y mapa' }).getByRole('tab');
  await pestanas.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(pestanas.nth(1)).toBeFocused();
  await expect(pestanas.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(pestanas.first()).toHaveAttribute('aria-selected', 'true');
});

test('ACC-04 · Botones cómodos en el celular', async ({ page, abrir }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const hash of ['', 'ayuda', 'donde-hay-ayuda']) {
    await abrir(hash);
    const chicos = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(
      'header a, nav[aria-label="Qué quieres hacer"] a, main button, main a.pub-btn, main select, main input:not([type="radio"]):not([type="checkbox"]):not([type="file"]), main textarea, main label:has(input[type="radio"])',
    )].filter((el) => el.offsetParent && !el.closest('p'))
      .map((el) => ({ texto: (el.getAttribute('aria-label') ?? el.innerText ?? el.tagName).trim().slice(0, 40), alto: Math.round(el.getBoundingClientRect().height) }))
      .filter((c) => c.alto > 1 && c.alto < 44));
    expect(chicos, `controles de menos de 44 px en #${hash}`).toEqual([]);
  }
});

test('ACC-05 · La barra del panel cabe con poco espacio', async ({ page, abrir, entrar }) => {
  await page.route('**/api/v1/quick-reports/summary', (r) => r.fulfill({ json: { waiting: 120, latest: '' } }));
  await abrir('panel');
  await entrar('super_admin');
  const barra = page.getByRole('banner');
  await expect(barra.getByRole('button', { name: 'Pedidos de ayuda sin atender: 120' })).toBeVisible();
  // Como en los ajustes del navegador: así cambian también los cortes de pantalla que están en rem.
  const navegador = await page.context().newCDPSession(page);

  for (const letra of [16, 24]) {
    await navegador.send('Page.setFontSizes', { fontSizes: { standard: letra } });
    await expect(page.locator('html')).toHaveCSS('font-size', `${letra}px`);
    for (const width of [320, 360, 390, 1024]) {
      await test.step(`${width} px, letra de ${letra} px`, async () => {
        await page.setViewportSize({ width, height: 740 });
        const problemas = await barra.evaluate((el) => {
          const limite = el.getBoundingClientRect();
          const botones = [...el.querySelectorAll('button')].filter((b) => b.getClientRects().length);
          return botones.flatMap((boton, i) => {
            const nombre = boton.getAttribute('aria-label') ?? boton.innerText;
            const caja = boton.getBoundingClientRect();
            // Lo que se ve dentro del botón puede ser más ancho que el botón.
            const partes = [...boton.children].filter((p) => p.getClientRects().length).map((p) => p.getBoundingClientRect().right);
            const siguiente = botones[i + 1]?.getBoundingClientRect();
            return [
              (caja.left < limite.left - 1 || caja.right > limite.right + 1) && `«${nombre}» se sale`,
              Math.min(caja.width, caja.height) < 43.5 && `«${nombre}» mide menos de 44 px`,
              siguiente && siguiente.top < caja.bottom && Math.max(caja.right, ...partes) > siguiente.left + 1 && `«${nombre}» se monta sobre el siguiente`,
            ].filter(Boolean);
          });
        });
        expect(problemas).toEqual([]);
      });
    }
  }

  await page.setViewportSize({ width: 320, height: 740 });
  await barra.getByRole('button', { name: 'Administración' }).click();
  await expect(page.getByRole('dialog', { name: 'Tu sesión' })).toBeVisible();
});
