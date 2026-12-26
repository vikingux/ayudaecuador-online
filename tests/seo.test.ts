import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { robotsTxt, sitemapXml } from '../server/seo.ts';
import { isAppPath, isPanelHash } from '../src/lib/appRoutes.ts';
import { PUBLIC_ORIGIN, PUBLIC_SITE_URL } from '../src/lib/publicSite.ts';
import { startTestServer, type StartedServer } from './helpers.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('SEO público', () => {
  let server: StartedServer;
  let indexHtml = '';

  before(async () => {
    server = await startTestServer();
    indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
      .replaceAll('%PUBLIC_ORIGIN%', PUBLIC_ORIGIN);
  });
  after(async () => { await server.stop(); });

  it('robots.txt es real, permite la web y solo anuncia el sitemap: no señala panel ni API', async () => {
    const res = await fetch(`${server.baseUrl}/robots.txt`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^text\/plain/);
    const body = await res.text();
    assert.equal(body, robotsTxt());
    assert.match(body, /^User-agent: \*\nAllow: \/\n\nSitemap: https:\/\/app\.ayudaecuador\.online\/sitemap\.xml\n$/);
    assert.doesNotMatch(body, /\/(?:api|panel|auth|r\/)/i);
  });

  it('sitemap.xml solo lista la portada pública con la dirección completa', async () => {
    const res = await fetch(`${server.baseUrl}/sitemap.xml`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^application\/xml/);
    const body = await res.text();
    assert.equal(body, sitemapXml());
    assert.match(body, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.equal((body.match(/<url>/g) ?? []).length, 1);
    assert.equal(body.match(/<loc>([^<]+)<\/loc>/)?.[1], PUBLIC_SITE_URL);
    assert.doesNotMatch(body, /\/api\/|\/panel|#/);
  });

  it('mantiene rutas que ya funcionaban fuera del 404 y de la API', async () => {
    const api404 = await fetch(`${server.baseUrl}/api/ruta-que-no-existe`);
    assert.equal(api404.status, 404);
    assert.match(api404.headers.get('content-type') ?? '', /json/);
    assert.deepEqual(await api404.json(), { error: 'Ruta no encontrada.' });

    const qr404 = await fetch(`${server.baseUrl}/r/CODIGO-QUE-NO-EXISTE`);
    assert.equal(qr404.status, 404);
    assert.match(qr404.headers.get('content-type') ?? '', /^text\/html/);
    assert.match(await qr404.text(), /Enlace de verificación no encontrado/);

    const auth = await fetch(`${server.baseUrl}/api/auth/login?volver=panel`, { redirect: 'manual' });
    assert.equal(auth.status, 302);
    assert.equal(auth.headers.get('location'), '/?entrar=no-disponible#panel');
  });

  it('un QR /r/:code válido sigue llevando a su lote', async () => {
    const created = await fetch(`${server.baseUrl}/api/v1/donations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        donor_name: 'Donante de prueba', donor_contact: 'prueba@example.invalid',
        category: 'agua', item_description: 'Agua embotellada', quantity: '10 cajas',
        target_center_slug: 'mtdh-pichincha-quito-norte',
      }),
    });
    assert.equal(created.status, 201);
    const { donation } = await created.json() as { donation: { folio: string } };
    const label = await (await fetch(`${server.baseUrl}/api/v1/donations/${donation.folio}/qr`)).json() as { short_url: string };
    const shortPath = new URL(label.short_url).pathname;
    const res = await fetch(`${server.baseUrl}${shortPath}`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(new URL(res.headers.get('location') ?? '', server.baseUrl).href, `${server.baseUrl}/#lote-${donation.folio}`);
  });

  it('los enlaces directos del panel y los alias siguen reconocidos y lo desconocido no', () => {
    assert.equal(isAppPath('/'), true);
    assert.equal(isAppPath('/index.html'), true);
    assert.equal(isAppPath('/ruta-que-no-existe'), false);
    for (const hash of ['centro-a-01', 'lote-DON-EC-20261224-ABCD', 'fuente-AN-2026-0001', 'panel', 'solicitudes', 'ucan', 'ontology', 'noticias']) {
      assert.equal(isPanelHash(hash), true, hash);
    }
    assert.equal(isPanelHash('ruta-que-no-existe'), false);
  });

  it('la portada conserva el título y la descripción que acompañan a la imagen', () => {
    for (const text of [
      'ayudaecuador.online | Pide ayuda, dona o reporta',
      'Pide ayuda, encuentra dónde donar y mira las vías cerradas por las inundaciones en Ecuador. Gratis y sin registro.',
    ]) assert.ok(indexHtml.includes(text), text);
  });
});
