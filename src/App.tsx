import { lazy, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, BookOpen, CalendarClock, ChevronDown, Cpu, FileText, GitBranch, HandHeart, HeartHandshake, House, Inbox,
  KeyRound, MapPin, Menu, Network, PanelLeft, QrCode, Search, ShieldCheck, SlidersHorizontal, UserRound, Users, X,
} from 'lucide-react';
import AccessibilityDrawer from './components/AccessibilityDrawer';
import type { ApiSubTab } from './components/ApiMcpHub';
import { ROLE_NAMES, SignIn, clearLoginProblem, readLoginProblem } from './components/SignIn';
import ConnectorInspectorModal from './components/ConnectorInspectorModal';
import type { InfrastructureReport } from './components/InfrastructureReportsPanel';
import LopdpPrivacyModal from './components/LopdpPrivacyModal';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import QuickHelpCompass from './components/QuickHelpCompass';
import type { IntakeTab } from './components/QuickIntakeHub';
import TacticalCommandModal from './components/TacticalCommandModal';
import ViewBoundary from './components/shell/ViewBoundary';
import PanelHome from './components/PanelHome';
import HelpAlerts from './components/HelpAlerts';
import TeamHome from './components/TeamHome';
import { Dialog, More, PageHeader, SelectField, Tabs } from './components/ui/admin';
import { readCuratorSession } from './lib/curatorSession';
import './public/design/tokens.css';
import './public/design/components.css';
import { useUiPreferences } from './context/UiPreferencesContext';
import { publishCenters } from './lib/centerConfirmation';
import { OFFICIAL_ASAMBLEA_CENTERS } from './data/officialAsambleaCenters';
import { OFFICIAL_MTDH_CENTERS } from './data/officialMtdhCenters';
import {
  TACTICAL_ROLES,
  type IntegrationConnectorSpec,
  type TacticalRoleId,
} from './data/tacticalCatalog';
import {
  sortCentersByHierarchy,
  type EmergencyTypeId,
  type PreviewCenter,
} from './types/sitedeck';

// El panel abre con lo mínimo; cada sección se descarga al abrirla.
const ActivityTimelineHub = lazy(() => import('./components/ActivityTimelineHub').then((m) => ({ default: m.ActivityTimelineHub })));
const ApiMcpHub = lazy(() => import('./components/ApiMcpHub'));
const CommunityDocsPage = lazy(() => import('./components/CommunityDocsPage'));
const CommunityRoadmapHub = lazy(() => import('./components/CommunityRoadmapHub'));
const ConfigurableWidgetDeck = lazy(() => import('./components/ConfigurableWidgetDeck'));
const DonorPortalSection = lazy(() => import('./components/DonorPortalSection'));
const FactCheckDesk = lazy(() => import('./components/FactCheckDesk'));
const FederatedOpsHub = lazy(() => import('./components/FederatedOpsHub').then((m) => ({ default: m.FederatedOpsHub })));
const GovernanceHub = lazy(() => import('./components/GovernanceHub'));
const InfrastructureReportsPanel = lazy(() => import('./components/InfrastructureReportsPanel'));
const LndReportBuilder = lazy(() => import('./components/LndReportBuilder'));
const LndSemanticExplorer = lazy(() => import('./components/LndSemanticExplorer'));
const OntologyAtlasHub = lazy(() => import('./components/OntologyAtlasHub').then((m) => ({ default: m.OntologyAtlasHub })));
const PaquidermusAppManager = lazy(() => import('./components/PaquidermusAppManager').then((m) => ({ default: m.PaquidermusAppManager })));
const QuickIntakeHub = lazy(() => import('./components/QuickIntakeHub').then((m) => ({ default: m.QuickIntakeHub })));
const PrivateSighting = lazy(() => import('./components/PrivateSighting'));
const ReunificationPhase2Deck = lazy(() => import('./components/ReunificationPhase2Deck'));
const RoleWorkflowGuide = lazy(() => import('./components/RoleWorkflowGuide'));
const SiteDeckPreview = lazy(() => import('./components/SiteDeckPreview'));
const SourceRepositoryHub = lazy(() => import('./components/SourceRepositoryHub'));
const StackLicensesEnvHub = lazy(() => import('./components/StackLicensesEnvHub').then((m) => ({ default: m.StackLicensesEnvHub })));
const TacticalNewsPanel = lazy(() => import('./components/TacticalNewsPanel'));
const UcantoMeshHub = lazy(() => import('./components/UcantoMeshHub').then((m) => ({ default: m.UcantoMeshHub })));
const VolunteersHub = lazy(() => import('./components/VolunteersHub'));

type WorkspaceView =
  | 'overview'
  | 'intake'
  | 'timeline'
  | 'centers'
  | 'infra'
  | 'donate'
  | 'volunteers'
  | 'verification'
  | 'paquidermus'
  | 'mesh'
  | 'federated'
  | 'ontology'
  | 'reunification'
  | 'reports'
  | 'stack'
  | 'api';

type InfraSubTab = 'roads' | 'news' | 'governance';
type VerificationSubTab = 'sources' | 'desk';
type ReportsSubTab = 'explorer' | 'builder';
type StackSubTab = 'stack_env' | 'docs' | 'roadmap';

interface NavItem { id: WorkspaceView; label: string; icon: typeof House }

const NAV_MAIN: NavItem[] = [
  { id: 'overview', label: 'Por atender', icon: House },
  { id: 'intake', label: 'Reportes', icon: Inbox },
  { id: 'centers', label: 'Centros y mapa', icon: MapPin },
  { id: 'infra', label: 'Vías y alertas', icon: AlertTriangle },
  { id: 'donate', label: 'Donaciones', icon: HandHeart },
  { id: 'volunteers', label: 'Voluntarios', icon: Users },
  { id: 'verification', label: 'Verificación', icon: ShieldCheck },
  { id: 'reunification', label: 'Personas', icon: HeartHandshake },
  { id: 'timeline', label: 'Cronología', icon: CalendarClock },
];

const NAV_TECH: NavItem[] = [
  { id: 'paquidermus', label: 'Aplicaciones y claves', icon: KeyRound },
  { id: 'mesh', label: 'Sin conexión y QR', icon: QrCode },
  { id: 'federated', label: 'Red entre entidades', icon: Network },
  { id: 'ontology', label: 'Tipos de datos', icon: GitBranch },
  { id: 'reports', label: 'Informes .lnd', icon: FileText },
  { id: 'stack', label: 'Sistema y documentos', icon: BookOpen },
  { id: 'api', label: 'API y MCP', icon: Cpu },
];

const VIEW_HEAD: Record<WorkspaceView, [title: string, lead?: string]> = {
  overview: ['Por atender'],
  intake: ['Reportes por atender'],
  timeline: ['Cronología', 'Lo que se ha publicado, en orden. Hora de Ecuador.'],
  centers: ['Centros y mapa', 'Centros de acopio y albergues verificados.'],
  infra: ['Vías y alertas'],
  donate: ['Donaciones', 'Registra lo que sale y confirma que llegó.'],
  volunteers: ['Voluntarios'],
  verification: ['Verificación', 'Comprueba fuentes y noticias antes de publicarlas.'],
  paquidermus: ['Aplicaciones y claves', 'Claves de acceso para otras aplicaciones y agentes (Paquidermus y A2A).'],
  mesh: ['Sin conexión y QR', 'Cómo pasar datos entre equipos sin internet (UCAN y QR).'],
  federated: ['Red entre entidades', 'Intercambio de datos con COE, OCHA y otros nodos.'],
  ontology: ['Tipos de datos', 'Qué se registra, qué estados tiene y con qué se conecta (ontología, Atlas y MCP).'],
  reunification: ['Personas y mascotas', 'Una persona debe verificar la identidad antes de dar por buena una coincidencia.'],
  reports: ['Informes .lnd'],
  stack: ['Sistema y documentos'],
  api: ['API y MCP', 'Conecta otros sistemas con los datos públicos.'],
};

const VISITOR_HEAD: [string, string] = ['Panel de información', 'Está abierto a todos. Úsalo para informarte, participar o usar los datos.'];

/** Dirección de cada vista: se puede compartir, y el botón Atrás funciona. */
const VIEW_HASH: Record<WorkspaceView, string> = {
  overview: 'panel', intake: 'reportes', timeline: 'timeline', centers: 'centros', infra: 'danos', donate: 'donaciones',
  volunteers: 'voluntarios', verification: 'verificacion', paquidermus: 'paquidermus', mesh: 'mesh', federated: 'federado',
  ontology: 'ontologia', reunification: 'personas', reports: 'informes', stack: 'stack', api: 'api',
};
const HASH_VIEW: Record<string, WorkspaceView> = {
  ...Object.fromEntries(Object.entries(VIEW_HASH).map(([view, hash]) => [hash, view as WorkspaceView])),
  solicitudes: 'centers', noticias: 'infra', entidades: 'infra', ucan: 'mesh', federated: 'federated', ontology: 'ontology',
};

const INFRA_TABS: Record<string, InfraSubTab> = { danos: 'roads', noticias: 'news', entidades: 'governance' };
const INFRA_HASH: Record<InfraSubTab, string> = { roads: 'danos', news: 'noticias', governance: 'entidades' };

const SEARCH_VIEWS = [...NAV_MAIN, ...NAV_TECH].map(({ id, label }) => ({ label, hash: VIEW_HASH[id] }));

export default function App() {
  const { setDrawerOpen } = useUiPreferences();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [intakeTab, setIntakeTab] = useState<IntakeTab>('privados');
  const [techOpen, setTechOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [widgetsEditing, setWidgetsEditing] = useState(false);

  const [activeView, setActiveView] = useState<WorkspaceView>('overview');
  const [infraSubTab, setInfraSubTab] = useState<InfraSubTab>('roads');
  const [verificationSubTab, setVerificationSubTab] = useState<VerificationSubTab>('sources');
  const [highlightedSourceCode, setHighlightedSourceCode] = useState<string | null>(null);
  const [reportsSubTab, setReportsSubTab] = useState<ReportsSubTab>('explorer');
  const [stackSubTab, setStackSubTab] = useState<StackSubTab>('stack_env');
  const [donorPresetProvince, setDonorPresetProvince] = useState<string>('');
  const [donorPresetEmergency, setDonorPresetEmergency] = useState<EmergencyTypeId | ''>('');
  const [volunteerInitialTab, setVolunteerInitialTab] = useState<'register' | 'log' | 'directory' | 'worker'>('log');
  const [apiSubTab, setApiSubTab] = useState<ApiSubTab>('endpoints');
  const [activeRole, setActiveRole] = useState<TacticalRoleId>('public');
  const [selectedProvince, setSelectedProvince] = useState<string>('');

  // Only real verified official public centers (zero fabricated sample data).
  const [centers, setCenters] = useState<PreviewCenter[]>(() =>
    sortCentersByHierarchy(publishCenters([
      ...OFFICIAL_MTDH_CENTERS,
      ...OFFICIAL_ASAMBLEA_CENTERS,
    ]))
  );
  const [infraReports, setInfraReports] = useState<InfrastructureReport[]>([]);
  const [helpCenter, setHelpCenter] = useState<string>();
  const [externalFocusRequest, setExternalFocusRequest] = useState<{
    slug: string;
    openDrawer: boolean;
    nonce: number;
  } | null>(null);

  const [linkedLot, setLinkedLot] = useState<{ folio: string; nonce: number } | null>(null);

  const [commandOpen, setCommandOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [inspectedConnector, setInspectedConnector] = useState<IntegrationConnectorSpec | null>(null);
  const [loginProblem, setLoginProblem] = useState(readLoginProblem);
  useEffect(clearLoginProblem, []);
  const [sessionOpen, setSessionOpen] = useState(loginProblem !== null);
  const [sessionName, setSessionName] = useState<string | undefined>();
  const [sessionRole, setSessionRole] = useState('public');
  const [unencrypted, setUnencrypted] = useState(false);
  /** Cambia al tocar la campana, para abrir los pedidos aunque ya se esté en otra pestaña de Reportes. */
  const [inboxVisit, setInboxVisit] = useState(0);
  const onSession = useCallback((session: { role: string; name?: string; unencrypted?: boolean }) => {
    setSessionRole(session.role);
    setUnencrypted(Boolean(session.unencrypted));
    setSessionName(session.name);
    // El panel muestra de entrada las herramientas del rol con el que entraste.
    const roleId = session.role === 'field_reporter' ? 'reporter' : session.role;
    setActiveRole(TACTICAL_ROLES.find((r) => r.id === roleId)?.id ?? 'public');
  }, []);
  useEffect(() => { void readCuratorSession().then(onSession); }, [onSession]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const goTo = useCallback((view: WorkspaceView) => {
    setActiveView(view);
    setMobileMenuOpen(false);
    if (HASH_VIEW[window.location.hash.slice(1)] !== view) window.location.hash = VIEW_HASH[view];
    window.scrollTo({ top: 0 });
  }, []);

  // Deep-link hash routing for QR scans and A2A links
  useEffect(() => {
    const applyHashRoute = () => {
      const hash = window.location.hash || '';
      if (!hash.startsWith('#lote-')) setLinkedLot(null);
      if (hash !== '#solicitudes') setHelpCenter(undefined);
      if (hash.startsWith('#centro-')) {
        const slug = decodeURIComponent(hash.slice('#centro-'.length));
        if (slug) {
          setActiveView('centers');
          setExternalFocusRequest({ slug, openDrawer: true, nonce: Date.now() });
        }
      } else if (hash.startsWith('#lote-')) {
        setActiveView('donate');
        // Solo un folio completo abre la recepción; un enlace dañado deja la página en su inicio.
        const folio = hash.match(/^#lote-(DON-EC-\d{8}-[a-f0-9]{4})?$/i);
        setLinkedLot(folio && { folio: (folio[1] ?? '').toUpperCase(), nonce: Date.now() });
      } else if (hash.startsWith('#fuente-')) {
        const code = decodeURIComponent(hash.slice('#fuente-'.length));
        if (code) {
          setActiveView('verification');
          setVerificationSubTab('sources');
          setHighlightedSourceCode(code);
        }
      } else {
        const view = HASH_VIEW[hash.slice(1)];
        if (view) setActiveView(view);
        const tab = INFRA_TABS[hash.slice(1)];
        if (tab) setInfraSubTab(tab);
      }
    };
    applyHashRoute();
    window.addEventListener('hashchange', applyHashRoute);
    return () => window.removeEventListener('hashchange', applyHashRoute);
  }, []);

  const handleFocusCenter = useCallback((center: PreviewCenter, openDrawer: boolean) => {
    setActiveView('centers');
    setExternalFocusRequest({ slug: center.slug, openDrawer, nonce: Date.now() });
  }, []);

  const handleNavigateLegacySection = useCallback(
    (
      section:
        | 'sitedeck'
        | 'reunification'
        | 'ai'
        | 'integrations'
        | 'playbook'
        | 'folders'
        | 'schema'
        | 'routes'
        | 'plan'
    ) => {
      if (section === 'sitedeck') {
        goTo('centers');
      } else if (section === 'reunification') {
        goTo('reunification');
      } else if (section === 'ai') {
        setApiSubTab('ai');
        goTo('api');
      } else if (section === 'integrations') {
        setApiSubTab('connectors');
        goTo('api');
      } else if (section === 'playbook') {
        setApiSubTab('mcp');
        goTo('api');
      } else {
        setApiSubTab('endpoints');
        goTo('api');
      }
    },
    [goTo]
  );

  const navItem = (item: NavItem, compact: boolean) => {
    const Icon = item.icon;
    const label = item.id === 'overview' && sessionRole === 'public' ? 'Inicio' : item.label;
    return (
      <a
        key={item.id}
        href={`#${VIEW_HASH[item.id]}`}
        className="adm-nav__item"
        aria-current={activeView === item.id ? 'page' : undefined}
        title={compact ? label : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          goTo(item.id);
        }}
      >
        <Icon strokeWidth={2} aria-hidden="true" />
        <span className={compact ? 'pub-sr' : undefined}>{label}</span>
      </a>
    );
  };

  const techActive = NAV_TECH.some((t) => t.id === activeView);
  const renderSidebar = (compact: boolean) => (
    <div className="adm-side">
      <div className="adm-side__brand" style={compact ? { padding: 0, justifyContent: 'center' } : undefined}>
        {!compact && <a href="#panel">Ayuda Ecuador</a>}
        <button
          type="button"
          className="adm-icon hidden lg:inline-flex"
          aria-label={compact ? 'Mostrar el menú' : 'Achicar el menú'}
          aria-expanded={!compact}
          onClick={() => setSidebarCollapsed(!compact)}
        >
          <PanelLeft size={22} aria-hidden="true" />
        </button>
        <button type="button" className="adm-icon lg:hidden" aria-label="Cerrar el menú" onClick={() => setMobileMenuOpen(false)}>
          <X size={24} aria-hidden="true" />
        </button>
      </div>
      <nav aria-label="Secciones">
        <div className="adm-nav">{NAV_MAIN.map((item) => navItem(item, compact))}</div>
        <details className="adm-nav__fold" open={techOpen || techActive} onToggle={(e) => setTechOpen(e.currentTarget.open)}>
          <summary className="adm-nav__item" title="Técnico">
            {compact ? <Cpu aria-label="Técnico" /> : <>Técnico <ChevronDown className="adm-row__chevron ml-auto" aria-hidden="true" /></>}
          </summary>
          <div className="adm-nav" style={compact ? { paddingLeft: 0 } : undefined}>{NAV_TECH.filter((t) => t.id !== 'paquidermus' || sessionRole !== 'public' || activeView === t.id).map((item) => navItem(item, compact))}</div>
        </details>
      </nav>
      {!compact && (
        <div className="adm-side__foot">
          <a className="pub-link" href="#">Ver el sitio público</a>
          <button type="button" className="pub-link" onClick={() => { setMobileMenuOpen(false); setPrivacyOpen(true); }}>Privacidad de datos</button>
        </div>
      )}
    </div>
  );

  const [viewTitle, viewLead] = activeView === 'overview' && sessionRole === 'public' ? VISITOR_HEAD : VIEW_HEAD[activeView];
  const signedIn = sessionRole !== 'public';
  const overviewTools = (
              <div>
                <More summary="Buscar un centro o una forma de ayudar">
              <QuickHelpCompass
                centers={centers}
                onSelectProvinceFilter={setSelectedProvince}
                onGoDonate={(prov) => {
                  if (prov) setDonorPresetProvince(prov);
                  goTo('donate');
                }}
                onGoVolunteer={(prov, openWorkerTab) => {
                  if (prov) setSelectedProvince(prov);
                  setVolunteerInitialTab(openWorkerTab ? 'worker' : 'register');
                  goTo('volunteers');
                }}
                onGoVerify={() => {
                  setVerificationSubTab('sources');
                  goTo('verification');
                }}
                onGoInfra={() => {
                  setInfraSubTab('roads');
                  goTo('infra');
                }}
                onFocusCenter={(slug) => {
                  setActiveView('centers');
                  setExternalFocusRequest({ slug, openDrawer: true, nonce: Date.now() });
                }}
              />

                </More>
                <More summary="Pasos según tu rol">
              <RoleWorkflowGuide
                activeRole={activeRole}
                onSelectRole={setActiveRole}
                onNavigate={(target) => {
                  if (target === 'directory') goTo('centers');
                  else if (target === 'infra') {
                    setInfraSubTab('roads');
                    goTo('infra');
                  } else if (target === 'governance') {
                    window.location.hash = INFRA_HASH.governance;
                  } else if (target === 'news') {
                    window.location.hash = INFRA_HASH.news;
                  } else if (target === 'donate') goTo('donate');
                  else if (target === 'volunteers') goTo('volunteers');
                  else if (target === 'verification') goTo('verification');
                  else if (target === 'reunification') goTo('reunification');
                  else if (target === 'reports') goTo('reports');
                  else goTo('stack');
                }}
              />

                </More>
                <More key={String(widgetsEditing)} defaultOpen={widgetsEditing} summary="Resumen y paneles">
              <ConfigurableWidgetDeck
                centers={centers}
                editing={widgetsEditing}
                onToggleEditing={() => setWidgetsEditing((prev) => !prev)}
                onNavigateTab={(target) => {
                  if (target === 'donate') goTo('donate');
                  else if (target === 'volunteers') goTo('volunteers');
                  else if (target === 'news') {
                    window.location.hash = INFRA_HASH.news;
                  } else if (target === 'reports') {
                    setReportsSubTab('explorer');
                    goTo('reports');
                  } else if (target === 'verification') goTo('verification');
                  else if (target === 'reunification') goTo('reunification');
                  else if (target === 'ontology') goTo('ontology');
                  else goTo('stack');
                }}
                onNavigateView={(view) => goTo(view as WorkspaceView)}
                onFocusCenter={(slug) => {
                  setActiveView('centers');
                  setExternalFocusRequest({ slug, openDrawer: true, nonce: Date.now() });
                }}
              />
                </More>
              </div>
  );

  return (
    <div className="pub adm" data-collapsed={sidebarCollapsed || undefined}>
      <aside className="adm-aside hidden lg:block">{renderSidebar(sidebarCollapsed)}</aside>

      {mobileMenuOpen && (
        <div
          className="adm-drawer lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menú"
          onClick={(e) => { if (e.target === e.currentTarget) setMobileMenuOpen(false); }}
          onKeyDown={(e) => { if (e.key === 'Escape') setMobileMenuOpen(false); }}
        >
          <div>{renderSidebar(false)}</div>
        </div>
      )}

      <div className="adm-body">
        <header className="adm-top">
          <button type="button" className="adm-icon lg:hidden" aria-label="Abrir el menú" onClick={() => setMobileMenuOpen(true)}>
            <Menu size={24} aria-hidden="true" /> <span aria-hidden="true">Menú</span>
          </button>
          <div className="adm-top__tools">
            {(sessionRole === 'coordinator' || sessionRole === 'super_admin') && (
              <HelpAlerts key={sessionRole} onOpen={() => { setIntakeTab('privados'); setInboxVisit((n) => n + 1); goTo('intake'); }} />
            )}
            <button type="button" className="adm-icon" aria-label="Buscar" onClick={() => setCommandOpen(true)}>
              <Search size={22} aria-hidden="true" /> <span className="hidden md:inline">Buscar</span>
            </button>
            <button type="button" className="adm-icon" aria-label="Pantalla y lectura" onClick={() => setDrawerOpen(true)}>
              <SlidersHorizontal size={22} aria-hidden="true" /> <span className="hidden md:inline">Pantalla</span>
            </button>
            <button type="button" className={signedIn ? 'adm-icon' : 'pub-btn pub-btn--primary pub-btn--compact'} onClick={() => setSessionOpen(true)}>
              <UserRound size={22} aria-hidden="true" /> <span style={{ maxWidth: '8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{signedIn ? sessionName || ROLE_NAMES[sessionRole] || sessionRole : 'Entrar'}</span>
            </button>
          </div>
        </header>

        <OfflineBanner />

        <main className="adm-main cq-shell">
          <PageHeader title={viewTitle} lead={viewLead} />

          <ViewBoundary key={activeView}>
          {activeView === 'overview' && (
            signedIn ? (
            <TeamHome
              key={sessionRole}
              canEditCenters={['super_admin', 'coordinator', 'official_media', 'center_admin'].includes(sessionRole)}
              canSeePrivate={sessionRole === 'coordinator' || sessionRole === 'super_admin'}
              canSeeRights={sessionRole === 'super_admin'}
              unencrypted={unencrypted}
              onOpenSession={() => setSessionOpen(true)}
              onGo={(view, tab, center) => {
                setIntakeTab(tab ?? 'privados');
                if (view === 'infra') setInfraSubTab('roads');
                if (view === 'verification') setVerificationSubTab('sources');
                if (view === 'centers') {
                  setExternalFocusRequest(null);
                  setHelpCenter(center);
                  window.location.hash = 'solicitudes';
                } else goTo(view);
              }}
            >
              {overviewTools}
            </TeamHome>
            ) : <PanelHome onOpenSession={() => setSessionOpen(true)}>{overviewTools}</PanelHome>
          )}

          {activeView === 'intake' && (
            <QuickIntakeHub
              key={`${sessionRole}-${inboxVisit}`}
              initialTab={intakeTab}
              actorRole={activeRole}
              onGoPhase2={() => goTo('reunification')}
              onOpenOntology={() => goTo('ontology')}
            />
          )}

          {activeView === 'timeline' && <ActivityTimelineHub />}

          {activeView === 'centers' && (
            <SiteDeckPreview
              helpCenter={helpCenter}
              selectedProvince={selectedProvince}
              onSelectProvince={setSelectedProvince}
              activeRole={activeRole}
              infrastructureReports={infraReports}
              externalFocusRequest={externalFocusRequest}
              onCentersChange={setCenters}
            />
          )}

          {activeView === 'infra' && (
            <div className="adm-page">
              <Tabs
                label="Vías, alertas y gobernanza"
                value={infraSubTab}
                onChange={(tab) => { window.location.hash = INFRA_HASH[tab]; }}
                tabs={[{ id: 'roads', label: 'Vías y daños' }, { id: 'news', label: 'Alertas y noticias' }, { id: 'governance', label: 'Entidades' }]}
              />
              {infraSubTab === 'roads' && (
                <InfrastructureReportsPanel
                  key={sessionRole}
                  activeRole={activeRole}
                  onReportsUpdated={setInfraReports}
                />
              )}
              {infraSubTab === 'news' && (
                <TacticalNewsPanel
                  activeRole={activeRole}
                  onDonateForEmergency={(prov, emType) => {
                    setDonorPresetProvince(prov);
                    setDonorPresetEmergency(emType);
                    goTo('donate');
                  }}
                  onOpenReports={() => goTo('reports')}
                  onOpenVerification={() => goTo('verification')}
                />
              )}
              {infraSubTab === 'governance' && <GovernanceHub key={sessionRole} activeRole={activeRole} sessionRole={sessionRole} />}
            </div>
          )}

          {activeView === 'donate' && (
            <DonorPortalSection
              centers={centers}
              initialProvince={donorPresetProvince}
              initialEmergencyType={donorPresetEmergency}
              lot={linkedLot}
              canUpdate={signedIn}
              onFocusCenter={(slug) => {
                setActiveView('centers');
                setExternalFocusRequest({ slug, openDrawer: true, nonce: Date.now() });
              }}
            />
          )}

          {activeView === 'volunteers' && (
            <VolunteersHub
              activeRole={activeRole}
              centers={centers}
              initialSubTab={volunteerInitialTab}
            />
          )}

          {activeView === 'verification' && (
            <div className="adm-page">
              <Tabs
                label="Herramientas de verificación"
                value={verificationSubTab}
                onChange={setVerificationSubTab}
                tabs={[{ id: 'sources', label: 'Fuentes' }, { id: 'desk', label: 'Noticias y rumores' }]}
              />
              {verificationSubTab === 'sources' ? (
                <SourceRepositoryHub
                  activeRole={activeRole}
                  highlightedCode={highlightedSourceCode}
                  onClearHighlight={() => setHighlightedSourceCode(null)}
                />
              ) : (
                <FactCheckDesk activeRole={activeRole} onSelectRole={setActiveRole} />
              )}
            </div>
          )}

          {activeView === 'paquidermus' && <PaquidermusAppManager key={sessionRole} actorRole={activeRole} sessionRole={sessionRole} />}

          {activeView === 'mesh' && <UcantoMeshHub actorRole={activeRole} />}

          {activeView === 'federated' && <FederatedOpsHub actorRole={activeRole} />}

          {activeView === 'ontology' && <OntologyAtlasHub actorRole={activeRole} />}

          {activeView === 'reunification' && (
            <div className="adm-page">
              <PrivateSighting />
              <ReunificationPhase2Deck key={sessionRole} activeRole={activeRole} />
            </div>
          )}

          {activeView === 'reports' && (
            <div className="adm-page">
              <Tabs
                label="Herramientas de informes y datos"
                value={reportsSubTab}
                onChange={setReportsSubTab}
                tabs={[{ id: 'explorer', label: 'Buscar y leer' }, { id: 'builder', label: 'Crear un informe' }]}
              />
              {reportsSubTab === 'explorer' ? (
                <LndSemanticExplorer />
              ) : (
                <LndReportBuilder centers={centers} onOpenVerification={() => goTo('verification')} />
              )}
            </div>
          )}

          {activeView === 'stack' && (
            <div className="adm-page">
              <Tabs
                label="Stack y documentación"
                value={stackSubTab}
                onChange={setStackSubTab}
                tabs={[{ id: 'stack_env', label: 'Sistema' }, { id: 'docs', label: 'Para colaborar' }, { id: 'roadmap', label: 'Lo que viene' }]}
              />
              {stackSubTab === 'stack_env' && (
                <StackLicensesEnvHub onNavigateView={(view) => goTo(view as WorkspaceView)} />
              )}
              {stackSubTab === 'docs' && (
                <CommunityDocsPage
                  onOpenApiTab={() => goTo('api')}
                  onJumpToView={(view) => {
                    if (view === 'help') goTo('overview');
                    else if (view === 'verification') goTo('verification');
                    else if (view === 'reunification') goTo('reunification');
                    else if (view === 'reports') goTo('reports');
                    else goTo('stack');
                  }}
                  onOpenPrivacy={() => setPrivacyOpen(true)}
                />
              )}
              {stackSubTab === 'roadmap' && <CommunityRoadmapHub />}
            </div>
          )}

          {activeView === 'api' && (
            <ApiMcpHub
              activeRole={activeRole}
              onSelectRole={setActiveRole}
              onInspectConnector={(c) => setInspectedConnector(c)}
              onJumpToReports={() => goTo('reports')}
              onJumpToHelp={() => goTo('overview')}
              initialTab={apiSubTab}
            />
          )}
          </ViewBoundary>
        </main>

        <footer className="adm-foot">
          <span>Emergencias: <a className="pub-link" href="tel:911">llama al 911</a></span>
          <button type="button" className="pub-link" onClick={() => setPrivacyOpen(true)}>Privacidad (LOPDP)</button>
          <a className="pub-link" href="#terminos">Términos de uso</a>
          <a className="pub-link" href="#privacidad">Política de privacidad</a>
          <a className="pub-link" href="https://entusideas.com" target="_blank" rel="noreferrer">entusideas.com</a>
          <a className="pub-link" href="https://github.com/the-shop/mitnc" target="_blank" rel="noreferrer">Licencia MITNC-1.0</a>
          <PWAInstallButton />
          <details>
            <summary className="pub-link">Datos abiertos</summary>
            <div className="adm-actions">
              <a className="pub-link" href="/api/v1/openapi.json" target="_blank" rel="noreferrer">OpenAPI</a>
              <a className="pub-link" href="/api/v1/timeline" target="_blank" rel="noreferrer">Cronología (JSON)</a>
              <a className="pub-link" href="/api/v1/public/centers.lnd" target="_blank" rel="noreferrer">centers.lnd</a>
              <a className="pub-link" href="/api/v1/public/offline-pack.lnd" target="_blank" rel="noreferrer">offline-pack.lnd</a>
              <a className="pub-link" href="/.well-known/agent.json" target="_blank" rel="noreferrer">agent.json</a>
            </div>
          </details>
        </footer>
      </div>

      <Dialog open={sessionOpen} onClose={() => { setSessionOpen(false); setLoginProblem(null); }} title={signedIn ? 'Tu sesión' : 'Entrar al panel del equipo'} width="34rem">
        <SignIn problem={loginProblem} onSessionChange={onSession} />
        {signedIn && (
          <SelectField
            label="Ver el panel como"
            hint="Solo cambia lo que ves. Tus permisos no cambian."
            value={activeRole}
            onChange={(e) => setActiveRole(e.target.value as TacticalRoleId)}
          >
            {TACTICAL_ROLES.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
          </SelectField>
        )}
      </Dialog>

      <TacticalCommandModal
        open={commandOpen}
        views={SEARCH_VIEWS}
        onClose={() => setCommandOpen(false)}
        centers={centers}
        activeRole={activeRole}
        onSelectRole={setActiveRole}
        onFocusCenter={handleFocusCenter}
        onSelectProvince={(prov) => {
          setSelectedProvince(prov);
          goTo('centers');
        }}
        onNavigateSection={handleNavigateLegacySection}
        onInspectConnector={(c) => setInspectedConnector(c)}
        onOpenPrivacy={() => setPrivacyOpen(true)}
      />

      <ConnectorInspectorModal
        connector={inspectedConnector}
        onClose={() => setInspectedConnector(null)}
      />

      <LopdpPrivacyModal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
      />

      <AccessibilityDrawer
        onOpenWidgetEditor={() => {
          goTo('overview');
          setWidgetsEditing(true);
        }}
      />
    </div>
  );
}
