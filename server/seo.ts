import { PUBLIC_ORIGIN, PUBLIC_SITE_URL } from '../src/lib/publicSite.ts';

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
}[char]!));

/** Solo la portada es una página pública indexable mientras las vistas sigan con #. */
export function robotsTxt(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${PUBLIC_ORIGIN}/sitemap.xml\n`;
}

export function sitemapXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '  <url>',
    `    <loc>${escapeXml(PUBLIC_SITE_URL)}</loc>`,
    '  </url>',
    '</urlset>',
    '',
  ].join('\n');
}
