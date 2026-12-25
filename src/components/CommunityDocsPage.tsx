import { useState } from 'react';
import { Copy, Download } from 'lucide-react';
import {
  Actions, Button, ButtonLink, DataTable, List, More, OutLink, Page, Row, Section,
} from './ui/admin';

interface CommunityDocsPageProps {
  onOpenApiTab: () => void;
  onJumpToView: (view: 'help' | 'verification' | 'reunification' | 'reports') => void;
  onOpenPrivacy: () => void;
}

const PRE = 'bg-[var(--pub-sunken)] p-4 rounded-lg overflow-auto text-sm';

const CONTRIBUTION_TRACKS: Array<{
  id: string;
  role: string;
  title: string;
  summary: string;
  actions: string[];
  ctaLabel: string;
  targetView: 'help' | 'verification' | 'reunification' | 'reports' | 'api';
}> = [
  {
    id: 'ciudadania',
    role: 'Ciudadanos y voluntarios',
    title: 'Reporta datos reales y ayuda en terreno',
    summary:
      'Ayuda a mantener vivo el directorio verificando horarios, necesidades urgentes y ubicaciones de centros de acopio en tu cantón.',
    actions: [
      'Comparte emergencias únicamente con un enlace HTTPS verificable.',
      'Señala noticias o videos dudosos para que un periodista los contraste.',
      'Comparte el QR de seguimiento al entregar donaciones en un centro.',
    ],
    ctaLabel: 'Ir al directorio de ayuda',
    targetView: 'help',
  },
  {
    id: 'periodistas',
    role: 'Periodistas y verificadores',
    title: 'Protege a la población contra la desinformación',
    summary:
      'Utiliza la mesa editorial para evaluar enlaces de redes sociales, fotos, capturas y documentos PDF con huella digital SHA-256.',
    actions: [
      'Detecta archivos o cadenas recicladas mediante duplicados automáticos.',
      'Publica veredictos claros respaldados con fuentes públicas de contraste.',
      'Valida, monitorea o cierra emergencias reales desde el registro oficial.',
    ],
    ctaLabel: 'Abrir mesa de verificación',
    targetView: 'verification',
  },
  {
    id: 'empresas',
    role: 'Empresas y donantes',
    title: 'Canaliza aportes con trazabilidad y monitoreo abierto',
    summary:
      'Prioriza entregas según urgencia real y emergencias validadas, sigue cada caja con QR y consulta el feed abierto RSS + .lnd.',
    actions: [
      'Filtra entidades activas por provincia y tipo de insumo aceptado.',
      'Genera folios DON-EC con etiquetas QR imprimibles para bodega y transporte.',
      'Integra alertas a tus equipos mediante informes .lnd o webhooks firmados.',
    ],
    ctaLabel: 'Crear informe a la medida',
    targetView: 'reports',
  },
  {
    id: 'dev',
    role: 'Desarrolladores y DevOps',
    title: 'Mejora el código, la seguridad y los conectores',
    summary:
      'El proyecto es auditable y modular (React 19, TypeScript, Tailwind v4, Express, OpenAPI 3.1 y MCP). Necesitamos apoyo en persistencia, PWA y pruebas.',
    actions: [
      'Conecta almacenes de memoria a MariaDB o PostgreSQL manteniendo las mismas interfaces.',
      'Añade soporte sin conexión (PWA), accesibilidad y pruebas automatizadas.',
      'Crea plantillas n8n, bots informativos de solo lectura o capas GIS cantonales.',
    ],
    ctaLabel: 'Explorar API y MCP',
    targetView: 'api',
  },
];

const GUIDE = [
  {
    title: 'Ayuda y directorio verificado',
    text: 'Filtra centros activos por provincia e insumo aceptado. Antes de movilizar donaciones pesadas, confirma horarios y urgencias en la ficha de la entidad. En riesgo vital inmediato llama siempre al ECU 911.',
  },
  {
    title: 'Donaciones con priorizador y QR de seguimiento',
    text: 'Registra tu aporte indicando si donas como persona, empresa u organización. El sistema prioriza automáticamente según la urgencia local y las emergencias validadas, generando un folio DON-EC y un QR imprimible para pegar en cada caja.',
  },
  {
    title: 'Verificación anti-desinformación (periodistas)',
    text: 'Cualquier persona puede enviar un enlace de redes sociales, foto (JPG, PNG, WebP), PDF o texto sospechoso. El servidor genera una huella digital SHA-256 para alertar si el archivo ya circuló antes. Solo periodistas verificados u operadores autorizados publican veredictos finales.',
  },
  {
    title: 'Registro y validación de emergencias',
    text: 'Para incorporar una emergencia al monitor y al constructor de informes, es obligatorio incluir una fuente HTTPS pública. El envío ciudadano queda en espera de validación editorial antes de afectar prioridades.',
  },
  {
    title: 'Personas y mascotas (privacidad reforzada)',
    text: 'Usa descripciones o fotografías para encontrar coincidencias por ropa, señas, pelaje o collar. Nunca se muestran teléfonos ni direcciones exactas; toda entrega exige verificación humana de identidad.',
  },
  {
    title: 'Informes a la medida (.lnd y JSON)',
    text: 'Selecciona solo los campos que necesitas (entidades activas, necesidades críticas, emergencias validadas o feed verificable) y exporta en formato legible, JSON o LANDDY .lnd 1.1.',
  },

];

const MAIN_ENV: [string, string, string][] = [
  ['GEMINI_API_KEY', 'Servidor', 'Opcional. Ayuda a ordenar notas y a describir fotos en Personas y mascotas.'],
  ['REDIR_API_KEY', 'Servidor', 'Opcional. Códigos QR y enlaces cortos de centros y cargas.'],
  ['PAQUIDERMUS_BASE_URL', 'Servidor', 'Opcional. Dirección del índice .lnd propio.'],
  ['PAQUIDERMUS_API_KEY', 'Servidor', 'Opcional. Clave de ese índice.'],
  ['LOPDP_DPO_EMAIL', 'Servidor', 'Correo público para solicitudes de derechos ARCO+.'],
];

const DOC_LINKS: [string, string][] = [
  ['/docs/DOCUMENTACION_COLABORADORES.md', 'Guía para colaboradores'],
  ['/docs/ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md', 'Integraciones y uso sin conexión'],
  ['/docs/ARQUITECTURA_PLUGINS_MCP_RBAC.md', 'Extensiones, MCP y roles'],
  ['/api/v1/openapi.json', 'Contrato de la API (OpenAPI 3.1)'],
  ['/api/v1/sync/manifest.json', 'Manifiesto de sincronización'],
  ['/api/v1/portable/manifest.json', 'Kit portable para municipios'],
  ['/LICENSE', 'Licencia'],
];

const API_GROUPS: Array<{
  title: string;
  routes: Array<{ method: string; path: string; note: string }>;
}> = [
  {
    title: 'Contratos, RSS 2.0 y documentación viva',
    routes: [
      { method: 'GET', path: '/api/v1/openapi.json', note: 'Especificación OpenAPI 3.1 autodescubrible' },
      { method: 'GET', path: '/api/v1/sync/manifest.json', note: 'Manifiesto offline-sync, RSS, ODBC, Apprise y Authentik' },
      { method: 'GET', path: '/api/v1/agent-playbook.json', note: 'Roles, compuertas humanas y conectores MCP' },
      { method: 'GET', path: '/api/v1/feeds/all.rss', note: 'Feed RSS 2.0 unificado sin PII' },
      { method: 'GET', path: '/api/v1/feeds/emergencies.rss', note: 'Feed RSS 2.0 de emergencias validadas' },
      { method: 'GET', path: '/api/v1/feeds/factcheck.rss', note: 'Feed RSS 2.0 de verificaciones periodísticas' },
      { method: 'GET', path: '/api/v1/feeds/needs.rss', note: 'Feed RSS 2.0 de necesidades críticas' },
      { method: 'GET', path: '/docs/DOCUMENTACION_COLABORADORES.md', note: 'Guía extensa para comunidad y desarrolladores' },
      { method: 'GET', path: '/docs/ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md', note: 'Especificación offline-sync, MCP/API/ODBC/File Import, roles, Apprise y Authentik' },
      { method: 'GET', path: '/docs/ARQUITECTURA_PLUGINS_MCP_RBAC.md', note: 'Arquitectura modular tipo WordPress, hooks, RBAC, MCP, Python WSGI y AG2' },
      { method: 'GET', path: '/api/v1/architecture/plugins.json', note: 'Manifiesto vivo de hooks, roles RBAC y ecosistema externo' },
      { method: 'GET', path: '/api/v1/portable/cpanel-wsgi.json', note: 'Mapeo exacto cPanel Python App + worker opcional AG2 en VPS' },
      { method: 'GET', path: '/LICENSE', note: 'Texto íntegro de la licencia MITNC-1.0' },
    ],
  },
  {
    title: 'Directorio abierto y donaciones con QR',
    routes: [
      { method: 'GET', path: '/api/public/centers', note: 'Entidades verificadas sin datos personales (PII)' },
      { method: 'GET', path: '/api/v1/public/centers.geojson', note: 'Capa GeoJSON RFC 7946 para QGIS / mapas' },
      { method: 'GET', path: '/api/v1/public/centers.lnd', note: 'Feed verificable LANDDY .lnd 1.1' },
      { method: 'POST', path: '/api/v1/donations/match', note: 'Priorizador por urgencia y emergencias validadas' },
      { method: 'POST', path: '/api/v1/donations', note: 'Generación de folio DON-EC y seguimiento' },
      { method: 'GET', path: '/api/v1/donations/:folio/qr', note: 'Código QR SVG imprimible del lote' },
    ],
  },
  {
    title: 'Emergencias validadas y verificación periodística',
    routes: [
      { method: 'GET', path: '/api/v1/emergencies', note: 'Emergencias registradas y validadas con fuente HTTPS' },
      { method: 'POST', path: '/api/v1/emergencies', note: 'Alta de emergencia (queda pendiente para revisión editorial)' },
      { method: 'PATCH', path: '/api/v1/emergencies/:id/status', note: 'Validación/cierre exclusivo para roles editoriales' },
      { method: 'GET', path: '/api/v1/factcheck', note: 'Consulta pública de verificaciones y veredictos' },
      { method: 'POST', path: '/api/v1/factcheck', note: 'Reporte de enlace, foto, PDF o texto con SHA-256' },
      { method: 'PATCH', path: '/api/v1/factcheck/:id/review', note: 'Publicación humana de veredicto periodístico' },
      { method: 'GET', path: '/api/v1/intelligence/feeds', note: 'RSS oficial en vivo + emergencias + verificaciones' },
    ],
  },
  {
    title: 'Fase 2 aislada (Personas y mascotas)',
    routes: [
      { method: 'GET', path: '/api/v2/reunification/cases', note: 'Casos saneados sin teléfonos ni direcciones exactas' },
      { method: 'POST', path: '/api/v2/reunification/cases', note: 'Alta aislada (sin redir.page ni paquidermus)' },
      { method: 'POST', path: '/api/v2/reunification/cases/:id/claims', note: 'Solicitud de entrega sujeta a verificación humana' },
    ],
  },
];

const SECURITY_INVARIANTS = [
  {
    title: 'Aprobación humana obligatoria',
    detail:
      'La IA nunca aprueba centros, valida emergencias, publica veredictos periodísticos ni entrega personas o mascotas sin confirmación humana.',
  },
  {
    title: 'Fuentes HTTPS con protección anti-SSRF',
    detail:
      'Cada URL externa se valida con resolución DNS antes de consultarse, bloqueando enlaces HTTP inseguros y direcciones privadas.',
  },
  {
    title: 'Archivos permitidos y detección SHA-256',
    detail:
      'Solo se aceptan JPG, PNG, WebP, PDF y TXT (máximo 3 MB). Se bloquean SVG y HTML, se limpian metadatos EXIF en navegador y se detectan duplicados.',
  },
  {
    title: 'Privacidad LOPDP Ecuador desde el diseño',
    detail:
      'Ningún feed público, GeoJSON o .lnd expone cédulas, RUC, correos, teléfonos personales ni direcciones IP en texto plano.',
  },
  {
    title: 'Aislamiento estricto de Personas y mascotas',
    detail:
      'Los reportes de Fase 2 nunca pasan por acortadores de terceros, analíticas externas, índices .lnd ni tablas de donaciones.',
  },
  {
    title: 'Secretos exclusivamente en servidor',
    detail:
      'Las claves de IA, mapas de servidor, redir.page o Paquidermus jamás se incrustan en el cliente web ni en el código fuente público.',
  },
];

const QUICKSTART_CMD = `npm install
cp .env.example .env
npm run dev
# Verificar tipos y compilar
npm run lint && npm run build`;

const REPO_TREE = `/
├── LICENSE                          # MIT + NO CLAUDE License (MITNC-1.0)
├── server.ts                        # Arranque, seguridad y orden de las rutas
├── server/
│   ├── routes/                      # Rutas de la API, un archivo por tema
│   ├── donationsStore.ts            # Priorizador y folios QR DON-EC
│   └── editorialStore.ts            # Emergencias validadas y fact-checking SHA-256
├── src/components/
│   ├── SiteDeckPreview.tsx          # Mapa y directorio ciudadano
│   ├── DonorPortalSection.tsx       # Donaciones y QR imprimibles
│   ├── TacticalNewsPanel.tsx        # RSS oficial + emergencias + verificaciones
│   ├── FactCheckDesk.tsx            # Mesa editorial anti-desinformación
│   ├── ReunificationPhase2Deck.tsx  # Personas y mascotas (aislado)
│   ├── LndReportBuilder.tsx         # Informes a la medida (.lnd / JSON)
│   ├── ApiMcpHub.tsx                # Explorador API, webhooks HMAC y MCP
│   └── CommunityDocsPage.tsx        # Esta página abierta de comunidad y guía
└── docs/
    ├── DOCUMENTACION_COLABORADORES.md
    ├── ARQUITECTURA_FASE1.md
    ├── FASE2_BUSQUEDA_PERSONAS_MASCOTAS.md
    ├── INTEGRACIONES_Y_CONECTORES.md
    └── ROLES_ACCIONES_AGENTICAS.md`;

export default function CommunityDocsPage({
  onOpenApiTab,
  onJumpToView,
  onOpenPrivacy,
}: CommunityDocsPageProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [licensePreview, setLicensePreview] = useState<string | null>(null);
  const [licenseLoading, setLicenseLoading] = useState(false);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setCopiedId(null);
    }
  };

  const handleToggleLicense = async () => {
    if (licensePreview !== null) {
      setLicensePreview(null);
      return;
    }
    setLicenseLoading(true);
    try {
      const res = await fetch('/LICENSE');
      if (!res.ok) throw new Error('No se pudo cargar el archivo LICENSE.');
      const text = await res.text();
      setLicensePreview(text);
    } catch {
      setLicensePreview('Consulta el texto completo en https://github.com/the-shop/mitnc');
    } finally {
      setLicenseLoading(false);
    }
  };

  return (
    <Page>
      <Section title="Cómo puedes ayudar" hint="No necesitas saber programar.">
        <List label="Formas de ayudar">
          {CONTRIBUTION_TRACKS.map((track) => (
            <Row key={track.id} title={track.role} meta={track.title}>
              <p>{track.summary}</p>
              <ul className="list-disc pl-5 space-y-1">{track.actions.map((a) => <li key={a}>{a}</li>)}</ul>
              <div>
                <Button variant="quiet" onClick={() => (track.targetView === 'api' ? onOpenApiTab() : onJumpToView(track.targetView))}>{track.ctaLabel}</Button>
              </div>
            </Row>
          ))}
        </List>
        <p>Dudas o problemas de seguridad: <a className="pub-link" href="mailto:info@ayudaecuador.online">info@ayudaecuador.online</a></p>
      </Section>

      <Section title="Guía" actions={<ButtonLink variant="quiet" icon={Download} href="/docs/DOCUMENTACION_COLABORADORES.md" download="DOCUMENTACION_COLABORADORES.md">Descargar guía completa</ButtonLink>}>
        <List label="Guía de uso">
          {GUIDE.map((g) => <Row key={g.title} title={g.title}><p>{g.text}</p></Row>)}
        </List>
      </Section>

      <Section
        title="Reglas que siempre se cumplen"
        hint="Todo cambio debe respetarlas."
        actions={<Button variant="quiet" onClick={onOpenPrivacy}>Privacidad y tus derechos</Button>}
      >
        <List label="Reglas">
          {SECURITY_INVARIANTS.map((inv) => <Row key={inv.title} title={inv.title}><p>{inv.detail}</p></Row>)}
        </List>
      </Section>

      <Section title="Para programadores">
        <More summary="Empezar en tu computadora">
          <p>Necesitas Node.js 20 o más. Usa React 19, TypeScript, Vite 8, Tailwind v4 y Express. La versión en PHP 8.4 y Laravel está en <code>/cpanel_deploy</code>, y los esquemas SQL en <code>/database</code>.</p>
          <pre className={PRE}>{QUICKSTART_CMD}</pre>
          <div><Button variant="quiet" icon={Copy} onClick={() => handleCopy('quickstart', QUICKSTART_CMD)}><span aria-live="polite">{copiedId === 'quickstart' ? 'Copiado' : 'Copiar comandos'}</span></Button></div>
        </More>
        <More summary="Enviar un cambio">
          <ol className="list-decimal pl-5 space-y-2">
            <li>Crea una rama con un solo cambio (<code>feat/</code>, <code>fix/</code>, <code>docs/</code> o <code>a11y/</code>).</li>
            <li>Escribe en español claro. Nunca uses datos reales de personas ni fotos de menores o víctimas en las pruebas.</li>
            <li>Ejecuta <code>npm run lint</code> y <code>npm run build</code>.</li>
            <li>Explica qué problema resuelve y cómo probarlo. Conserva la licencia <strong>MITNC-1.0</strong> y los créditos.</li>
          </ol>
          <p>Lo que más falta: guardar datos en MariaDB o PostgreSQL, uso sin conexión, pruebas completas y traducciones.</p>
        </More>
        <More summary="Carpetas del proyecto"><pre className={PRE}>{REPO_TREE}</pre></More>
        <More summary="Variables principales">
          <DataTable
            label="Variables principales"
            rows={MAIN_ENV}
            rowKey={(r) => r[0]}
            columns={[
              { head: 'Variable', cell: (r) => <code>{r[0]}</code> },
              { head: 'Dónde', cell: (r) => r[1] },
              { head: 'Para qué', cell: (r) => r[2] },
            ]}
          />
        </More>
        <More summary="Direcciones de la API">
          {API_GROUPS.map((group) => (
            <div key={group.title} className="adm-fields">
              <h3 className="pub-h3">{group.title}</h3>
              <DataTable
                label={group.title}
                rows={group.routes}
                rowKey={(r) => `${r.method}-${r.path}`}
                columns={[
                  { head: 'Dirección', cell: (r) => <code style={{ overflowWrap: 'anywhere' }}>{r.method} {r.path}</code> },
                  { head: 'Para qué', cell: (r) => r.note },
                ]}
              />
            </div>
          ))}
          <div><Button variant="quiet" onClick={onOpenApiTab}>Probar en API y MCP</Button></div>
        </More>
        <More summary="Documentos y archivos">
          <ul className="adm-list" aria-label="Documentos">
            {DOC_LINKS.map(([href, label]) => <li key={href} className="adm-row" style={{ paddingBlock: 'var(--pub-s2)' }}><OutLink href={href}>{label}</OutLink></li>)}
          </ul>
          <p>Para trabajar sin internet: <code>portable/docker-compose.portable.yml</code> y <code>portable/start-portable.sh</code>.</p>
        </More>
      </Section>

      <Section title="Licencia MITNC-1.0">
        <p>
          <strong>ayudaecuador.online</strong> es un aporte abierto de <OutLink href="https://entusideas.com">entusideas.com</OutLink> publicado bajo la licencia{' '}
          <OutLink href="https://github.com/the-shop/mitnc">MIT + NO CLAUDE License (MITNC-1.0)</OutLink> (<code>LicenseRef-MITNC-1.0</code>).
        </p>
        <More summary="Qué permite y qué excluye">
          <p>
            Resumen informativo (no sustituye el texto legal): permite usar, estudiar, modificar, redistribuir y desplegar el proyecto de forma gratuita a personas, universidades, comunidades, ONGs, gobiernos y empresas no excluidas, conservando los avisos de copyright y la Sección 2. La Sección 2 excluye expresamente a Anthropic, PBC, sus afiliadas y sus sistemas automatizados (incluido Claude) de acceder, raspar, entrenar o reutilizar la obra, y añade una reserva expresa de derechos frente a minería de texto y datos (TDM). El software se entrega sin garantía (&ldquo;AS IS&rdquo;).
          </p>
        </More>
        <Actions>
          <Button variant="quiet" busy={licenseLoading} onClick={handleToggleLicense}>{licenseLoading ? 'Cargando' : licensePreview !== null ? 'Ocultar texto' : 'Leer texto completo'}</Button>
          <ButtonLink variant="quiet" icon={Download} href="/LICENSE" download="LICENSE">Descargar</ButtonLink>
        </Actions>
        {licensePreview !== null && <pre className={PRE} style={{ whiteSpace: 'pre-wrap', maxHeight: '28rem' }}>{licensePreview}</pre>}
      </Section>
    </Page>
  );
}
