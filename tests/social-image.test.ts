import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'node:test';
import { PUBLIC_ORIGIN, PUBLIC_SITE_URL } from '../src/lib/publicSite.ts';

const root = path.resolve(import.meta.dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const html = source.replaceAll('%PUBLIC_ORIGIN%', PUBLIC_ORIGIN);
const meta = (name: string) => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1];
const fileOf = (url: string) => path.join(root, 'public', new URL(url).pathname);

it('la imagen para compartir existe, usa dirección completa y mide lo que se declara', () => {
  const url = meta('og:image') ?? '';
  assert.equal(new URL(url).origin, PUBLIC_ORIGIN);
  assert.equal(new URL(url).pathname, '/compartir.png');
  assert.equal(meta('twitter:image'), url);
  const png = fs.readFileSync(fileOf(url));
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), Number(meta('og:image:width')));
  assert.equal(png.readUInt32BE(20), Number(meta('og:image:height')));
  assert.ok(png.length < 300_000, 'WhatsApp puede omitir imágenes pesadas');
});

it('canonical, og:url y el origen de la app salen de un solo lugar', () => {
  assert.equal(html.match(/<link rel="canonical" href="([^"]+)"/)?.[1], PUBLIC_SITE_URL);
  assert.equal(meta('og:url'), PUBLIC_SITE_URL);
  assert.equal(source.includes(PUBLIC_ORIGIN), false, 'index.html debe usar %PUBLIC_ORIGIN% para el dominio');
  assert.match(source, /%PUBLIC_ORIGIN%\//);
});
