import { type Express } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { getActiveValidatedEmergencies } from '../editorialStore.ts';
import { escapeCsvCell } from '../flatFileFeeds.ts';
import { listInfrastructureReports } from '../infrastructureStore.ts';
import { ACTIVE_STACK_TABLE, ENV_VARIABLES_CATALOG, stackTableToMarkdown } from '../stackCatalog.ts';

/** Documentos, tabla de componentes y estado del servidor. */

const SAFE_LEAN_FILENAME = /^[a-z0-9][a-z0-9._-]*\.md$/i;

export function registerDocumentFiles(app: Express, root: string): void {
  // Public open-source documentation & license endpoints
  app.get('/docs/DOCUMENTACION_COLABORADORES.md', (_req, res) => {
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.sendFile(path.resolve(root, 'docs', 'DOCUMENTACION_COLABORADORES.md'));
  });

  app.get('/docs/ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md', (_req, res) => {
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.sendFile(path.resolve(root, 'docs', 'ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md'));
  });

  app.get('/docs/ARQUITECTURA_PLUGINS_MCP_RBAC.md', (_req, res) => {
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.sendFile(path.resolve(root, 'docs', 'ARQUITECTURA_PLUGINS_MCP_RBAC.md'));
  });

  app.get('/LICENSE', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.sendFile(path.resolve(root, 'LICENSE'));
  });
}

export function registerSystemRoutes(app: Express, root: string): void {
  // ---------------------------------------------------------------------------
  // 10. Clean Stack & Licenses Table, ENV Variables Catalog & LEAN Markdown Docs
  // ---------------------------------------------------------------------------
  app.get('/api/v1/meta/stack', (req, res) => {
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'json';
    if (format === 'md' || format === 'markdown') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.send(`# Stack Activo y Licencias — ayudaecuador.online\n\n${stackTableToMarkdown()}\n`);
      return;
    }
    if (format === 'csv') {
      const header = ['capa', 'herramienta', 'version', 'licencia', 'url', 'proposito'].map(escapeCsvCell).join(',');
      const rows = ACTIVE_STACK_TABLE.map((r) =>
        [r.layer, r.name, r.version, r.license, r.url, r.purpose].map(escapeCsvCell).join(',')
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ayudaecuador-stack-licencias.csv"');
      res.send([header, ...rows].join('\n'));
      return;
    }
    res.json({
      count: ACTIVE_STACK_TABLE.length,
      cleaned_policy: 'Solo dependencias y servicios activos; sin herramientas descartadas ni datos personales.',
      stack: ACTIVE_STACK_TABLE,
    });
  });

  app.get('/api/v1/meta/env', (_req, res) => {
    res.json({
      count: ENV_VARIABLES_CATALOG.length,
      security_note: 'No se exponen valores ni secretos; solo nombres, ámbitos y explicación de uso.',
      variables: ENV_VARIABLES_CATALOG,
    });
  });

  const LEAN_DOCS_DIR = path.resolve(root, 'docs', 'lean');

  app.get('/api/v1/docs/lean', async (_req, res) => {
    try {
      const entries = await fs.readdir(LEAN_DOCS_DIR, { withFileTypes: true });
      const files: Array<{ filename: string; title: string; bytes: number; lines: number }> = [];
      for (const entry of entries) {
        if (!entry.isFile() || !SAFE_LEAN_FILENAME.test(entry.name)) continue;
        const fullPath = path.resolve(LEAN_DOCS_DIR, entry.name);
        if (!fullPath.startsWith(LEAN_DOCS_DIR + path.sep)) continue;
        const raw = await fs.readFile(fullPath, 'utf8');
        const firstHeading = raw.split(/\r?\n/).find((l) => l.startsWith('# '))?.replace(/^#\s+/, '').trim();
        files.push({
          filename: entry.name,
          title: firstHeading || entry.name,
          bytes: Buffer.byteLength(raw, 'utf8'),
          lines: raw.split(/\r?\n/).length,
        });
      }
      files.sort((a, b) => a.filename.localeCompare(b.filename));
      res.json({ style: 'nanote-lean-markdown', count: files.length, docs: files });
    } catch {
      res.json({ style: 'nanote-lean-markdown', count: 0, docs: [] });
    }
  });

  app.get('/api/v1/docs/lean/:filename', async (req, res) => {
    const name = req.params.filename || '';
    if (!SAFE_LEAN_FILENAME.test(name)) {
      res.status(400).json({ error: 'Nombre de documento LEAN no válido.' });
      return;
    }
    const resolved = path.resolve(LEAN_DOCS_DIR, name);
    if (!resolved.startsWith(LEAN_DOCS_DIR + path.sep)) {
      res.status(403).json({ error: 'Acceso denegado.' });
      return;
    }
    try {
      const raw = await fs.readFile(resolved, 'utf8');
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.send(raw);
    } catch {
      res.status(404).json({ error: 'Documento LEAN no encontrado.' });
    }
  });

  const FULL_DOCS_DIR = path.resolve(root, 'docs', 'full');

  app.get('/api/v1/docs/full', async (_req, res) => {
    try {
      const entries = await fs.readdir(FULL_DOCS_DIR, { withFileTypes: true });
      const files: Array<{ filename: string; title: string; bytes: number; lines: number }> = [];
      for (const entry of entries) {
        if (!entry.isFile() || !SAFE_LEAN_FILENAME.test(entry.name)) continue;
        const fullPath = path.resolve(FULL_DOCS_DIR, entry.name);
        if (!fullPath.startsWith(FULL_DOCS_DIR + path.sep)) continue;
        const raw = await fs.readFile(fullPath, 'utf8');
        const firstHeading = raw.split(/\r?\n/).find((l) => l.startsWith('# '))?.replace(/^#\s+/, '').trim();
        files.push({
          filename: entry.name,
          title: firstHeading || entry.name,
          bytes: Buffer.byteLength(raw, 'utf8'),
          lines: raw.split(/\r?\n/).length,
        });
      }
      files.sort((a, b) => a.filename.localeCompare(b.filename));
      res.json({ style: 'emdash-full-markdown', count: files.length, docs: files });
    } catch {
      res.json({ style: 'emdash-full-markdown', count: 0, docs: [] });
    }
  });

  app.get('/api/v1/docs/full/:filename', async (req, res) => {
    const name = req.params.filename || '';
    if (!SAFE_LEAN_FILENAME.test(name)) {
      res.status(400).json({ error: 'Nombre de documento completo no válido.' });
      return;
    }
    const resolved = path.resolve(FULL_DOCS_DIR, name);
    if (!resolved.startsWith(FULL_DOCS_DIR + path.sep)) {
      res.status(403).json({ error: 'Acceso denegado.' });
      return;
    }
    try {
      const raw = await fs.readFile(resolved, 'utf8');
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.send(raw);
    } catch {
      res.status(404).json({ error: 'Documento completo no encontrado.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 11. Health Alias (Docker / Baremetal) & Zero-Friction Intake + Curation Queue
  // ---------------------------------------------------------------------------
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'ayudaecuador-backend',
      timezone: 'America/Guayaquil',
      verified_official_centers: PUBLIC_ALL_CENTERS.length,
      active_emergencies: getActiveValidatedEmergencies().length,
      roads_tracked: listInfrastructureReports().length,
      ts: new Date().toISOString(),
    });
  });
}
