import { type Express } from 'express';
import path from 'node:path';
import { resolvePublicOrigin } from '../shortLinksStore.ts';

/** Paquetes para llevar la app a otro servidor. */

const CPANEL_PY_ALLOWLIST = new Map<string, string>([
  ['passenger_wsgi.py', 'text/x-python; charset=utf-8'],
  ['app.py', 'text/x-python; charset=utf-8'],
  ['ag2_triage_worker.py', 'text/x-python; charset=utf-8'],
  ['requirements-cpanel.txt', 'text/plain; charset=utf-8'],
  ['requirements-ag2-vps.txt', 'text/plain; charset=utf-8'],
  ['README_CPANEL_PYTHON_AG2.md', 'text/markdown; charset=utf-8'],
]);

export function registerPortableRoutes(app: Express, root: string): void {
  // ---------------------------------------------------------------------------
  // 6I. Portable Emergency Deployment Manifest
  // ---------------------------------------------------------------------------
  app.get('/api/v1/portable/manifest.json', (_req, res) => {
    res.json({
      name: 'ayudaecuador.online — Kit Portable de Emergencias',
      license: 'MITNC-1.0',
      offline_capabilities: [
        'PWA instalable con caché de aplicación y datos verificados (Workbox)',
        'Colas locales idempotentes (Idempotency-Key) para voluntarios, infraestructura y confirmaciones QR',
        'Paquete único verificable LANDDY .lnd 1.1 (/api/v1/public/offline-pack.lnd)',
        'Auditoría inmutable con cadena de hashes SHA-256 (/api/v1/audit/verify)',
      ],
      quick_start_files: [
        '/portable/docker-compose.portable.yml',
        '/portable/start-portable.sh',
        '/portable/README_PORTABLE.md',
      ],
      requirements: ['Docker 24+ (o Node.js 22+)', '512 MB RAM mínimo', 'Sin internet obligatorio para LAN municipal'],
    });
  });

  app.get('/api/v1/architecture/plugins.json', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.json({
      name: 'ayudaecuador.online — Arquitectura Modular & Plugins',
      license: 'MITNC-1.0',
      model: 'wordpress_style_hooks_and_manifest',
      docs_url: `${origin}/docs/ARQUITECTURA_PLUGINS_MCP_RBAC.md`,
      phase2_firewall: {
        isolated: true,
        note: 'Ningún plugin, MCP externo, RSS ni worker AG2 puede acceder a /api/v2/reunification/*.',
      },
      hooks: [
        'onInit',
        'onSourceIngest',
        'onTriageEvaluate',
        'onDonationTransition',
        'onQrScan',
        'onExportLnd',
      ],
      rbac_roles: [
        { id: 'public', label: 'Ciudadano / Donante', verify: false, manage_centers: false, phase2: 'read_sanitized' },
        { id: 'reporter', label: 'Voluntario / Reportero', verify: false, manage_centers: false, phase2: 'submit_sanitized' },
        { id: 'center_admin', label: 'Gestor de Centro', verify: false, manage_centers: true, phase2: 'blocked' },
        { id: 'coordinator', label: 'Coordinador territorial', verify: true, manage_centers: true, phase2: 'blocked' },
        { id: 'official_media', label: 'Periodista / Medio verificado', verify: true, manage_centers: false, phase2: 'human_gate' },
        { id: 'super_admin', label: 'Super Administrador', verify: true, manage_centers: true, phase2: 'human_gate' },
        { id: 'partner_api', label: 'Sistema / ERP / ODBC', verify: false, manage_centers: false, phase2: 'blocked' },
        { id: 'ai_copilot', label: 'Copiloto / Worker AG2 / MCP', verify: false, manage_centers: false, phase2: 'blocked' },
      ],
      external_ecosystem: [
        { id: 'ag2', url: 'https://github.com/ag2ai/ag2', role: 'optional_vps_worker', license: 'Apache-2.0', note: 'AG2 v1.0+ (Python >= 3.11) solo en VPS Easypanel con MCPToolkit de solo lectura.' },
        { id: 'ingot-ui', url: 'https://ingotui.com/templates', role: 'design_reference', license: 'MIT (Loopo) / Pro (otros)', note: 'No almacenar tokens MCP en el repositorio; cuota gratuita diaria limitada.' },
        { id: 'deft-mcp', url: 'https://usedeft.dev/mcp', role: 'dev_only_mcp', license: 'Variable por skill', note: 'Guías SKILL.md para desarrollo; no requerido en runtime.' },
        { id: 'open-ai-index', url: 'https://felixjiashengfu.github.io/open-ai-index/', role: 'benchmark_reference', license: 'Público GitHub', note: 'Catálogo semanal de modelos/plataformas IA para evaluar costos.' },
        { id: 'freesvgicons', url: 'https://freesvgicons.org', role: 'build_time_icons', license: 'Variable por pack', note: 'Verificar licencia por pack; nunca permitir SVG subidos por usuarios en runtime.' },
      ],
    });
  });

  app.get('/api/v1/portable/cpanel-wsgi.json', (req, res) => {
    const origin = resolvePublicOrigin(req);
    res.json({
      verdict: 'stdlib_wsgi_in_cpanel_ag2_in_vps',
      summary: 'Usa passenger_wsgi.py + app.py (stdlib pura, <25 MB RAM) en cPanel compartido. Ejecuta AG2 solo en un VPS/Easypanel separado para no saturar los 30 Entry Processes.',
      cpanel_form_mapping: {
        python_version: '3.11+',
        application_root: 'ayuda_python_bridge',
        application_url: 'py.ayudaecuador.online',
        startup_file: 'passenger_wsgi.py',
        entry_point: 'application',
        environment_variables: [
          'AYUDA_CORE_API_URL',
          'BRIDGE_API_TOKEN',
          'AG2_WORKER_URL (opcional HTTPS)',
          'AG2_WORKER_HMAC_SECRET (opcional)',
        ],
      },
      files: [
        { name: 'passenger_wsgi.py', url: `${origin}/portable/cpanel-python/passenger_wsgi.py` },
        { name: 'app.py', url: `${origin}/portable/cpanel-python/app.py` },
        { name: 'ag2_triage_worker.py', url: `${origin}/portable/cpanel-python/ag2_triage_worker.py` },
        { name: 'requirements-cpanel.txt', url: `${origin}/portable/cpanel-python/requirements-cpanel.txt` },
        { name: 'requirements-ag2-vps.txt', url: `${origin}/portable/cpanel-python/requirements-ag2-vps.txt` },
        { name: 'README_CPANEL_PYTHON_AG2.md', url: `${origin}/portable/cpanel-python/README_CPANEL_PYTHON_AG2.md` },
      ],
    });
  });

  app.get('/portable/cpanel-python/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    const contentType = CPANEL_PY_ALLOWLIST.get(filename);
    if (!contentType) {
      res.status(404).json({ error: 'Archivo no disponible.' });
      return;
    }
    res.setHeader('Content-Type', contentType);
    res.sendFile(path.resolve(root, 'portable', 'cpanel-python', filename));
  });
}
