import { expect, test, type Page } from './soporte/base.ts';

/** En la computadora el mapa sale junto a la lista; en el celular se elige «Mapa». */
const verMapa = async (page: Page, celular: boolean) => {
  if (celular) await page.getByRole('group', { name: 'Forma de ver los centros' }).getByRole('button', { name: 'Mapa' }).click();
  await expect(page.getByRole('application', { name: 'Mapa de centros verificados con OpenStreetMap' })).toBeVisible();
  await page.waitForLoadState('networkidle');
};

test('MAP-01 · Límites de la provincia elegida', async ({ page, abrir }, info) => {
  const celular = info.project.name === 'celular';
  const geo: string[] = [];
  page.on('request', (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith('/geo/')) geo.push(pathname);
  });
  const limites = page.locator('.leaflet-limites-pane canvas');
  const boton = page.getByRole('button', { name: 'Límites de cantones y parroquias' });
  const provincia = page.getByLabel('Provincia', { exact: true });

  await abrir('centros');
  await verMapa(page, celular);
  await expect(boton).toHaveAttribute('aria-pressed', 'true');
  expect(geo, 'al abrir no se pide ningún archivo de límites').toEqual([]);
  await expect(limites).toHaveCount(0);

  await provincia.selectOption('Manabí');
  await expect(limites).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  expect(geo, 'se pide un solo archivo, el de la provincia').toEqual(['/geo/provincias/13.geojson']);

  // Apagados, se quitan y no se pide nada más.
  await boton.click();
  await expect(boton).toHaveAttribute('aria-pressed', 'false');
  await expect(limites).toHaveCount(0);
  await provincia.selectOption('Guayas');
  await page.waitForLoadState('networkidle');
  await expect(limites).toHaveCount(0);
  expect(geo).toEqual(['/geo/provincias/13.geojson']);

  // El navegador recuerda que se apagaron.
  geo.length = 0;
  await page.reload();
  await verMapa(page, celular);
  await expect(boton).toHaveAttribute('aria-pressed', 'false');
  await provincia.selectOption('Loja');
  await page.waitForLoadState('networkidle');
  expect(geo).toEqual([]);

  // Encendidos de nuevo, se dibuja la provincia elegida.
  await boton.click();
  await expect(limites).toHaveCount(1);
  await expect.poll(() => geo).toEqual(['/geo/provincias/11.geojson']);
});
