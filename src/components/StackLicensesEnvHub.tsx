import { useEffect, useMemo, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { ArchitectureGraph } from './ArchitectureGraph';
import {
  Actions, Button, ButtonLink, Choices, DataTable, Empty, Facts, List, More, OutLink, Page, Row, Section, SelectField, Skeleton, Status, TextField, Toolbar,
} from './ui/admin';

interface StackRow {
  layer: string;
  name: string;
  version: string;
  license: string;
  url: string;
  purpose: string;
}

interface EnvRow {
  name: string;
  group: string;
  service: string;
  required: 'Obligatoria' | 'Recomendada' | 'Opcional';
  scope: 'Servidor' | 'Cliente (VITE_)';
  phase2Policy: 'Bloqueado (solo Fase 1)' | 'Solo Fase 2 aislada' | 'Transversal';
  defaultValue: string;
  example: string;
  description: string;
  manual: string;
  testHint: string;
}

interface DocMeta {
  filename: string;
  title: string;
  bytes: number;
  lines: number;
}

type SubTab = 'stack' | 'env' | 'architecture' | 'easypanel' | 'lean' | 'full';

const INSTATIC_COMPOSE_SNIPPET = `services:
  instatic:
    image: ghcr.io/corebunch/instatic:1.0.0@sha256:417c4e1a9ade9681012f55252e3ae64c1466406e4caf978b38bb71fd226ae49f
    restart: unless-stopped
    ports:
      - "\${INSTATIC_PORT:-3001}:3001"
    environment:
      PORT: "3001"
      NODE_ENV: "production"
      PUBLIC_SITE_URL: "\${INSTATIC_PUBLIC_URL:-https://ayudaecuador.online}"
      DATA_API_BASE_URL: "\${APP_URL:-https://app.ayudaecuador.online}"
    volumes:
      - instatic_storage:/app/storage
volumes:
  instatic_storage:`;

const EMDASH_COMPOSE_SNIPPET = `# EmDash CMS (emdash-cms/emdash) en Easypanel / Docker Compose
# Nota: diseñado sobre Astro + TypeScript y optimizado para Cloudflare
# Dynamic Workers (o runtime Node/workerd en contenedor).
services:
  emdash-docs:
    build:
      context: https://github.com/emdash-cms/emdash.git#main
    restart: unless-stopped
    ports:
      - "\${EMDASH_PORT:-4321}:4321"
    environment:
      NODE_ENV: "production"
      HOST: "0.0.0.0"
      PORT: "4321"
      SITE_URL: "\${EMDASH_PUBLIC_URL:-https://docs.ayudaecuador.online}"
      EMDASH_MCP_ENABLED: "\${EMDASH_MCP_ENABLED:-true}"
      PUBLIC_API_BASE_URL: "\${APP_URL:-https://app.ayudaecuador.online}"
    volumes:
      - emdash_data:/app/data
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:4321/ >/dev/null 2>&1 || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 3
volumes:
  emdash_data:`;

const PRE = 'bg-[var(--pub-sunken)] p-4 rounded-lg overflow-auto text-sm';

const PHASE: Record<string, string> = {
  'Bloqueado (solo Fase 1)': 'No las toca',
  'Solo Fase 2 aislada': 'Solo para ese módulo',
  Transversal: 'Vale para todo',
};

const DOCKER_COMMANDS = `cp .env.example .env
docker compose up -d --build
# Con HTTPS automático (Caddy):
docker compose --profile proxy up -d --build
curl http://127.0.0.1:3000/api/v1/health`;

const FEEDS = [
  '/api/public/centers', '/api/v1/intake', '/api/v1/timeline', '/api/v1/ontology/reports/summary',
  '/api/v1/emergencies?only_active=true', '/api/v1/public/offline-pack.lnd',
];

interface StackLicensesEnvHubProps {
  onNavigateView?: (view: string) => void;
}

export function StackLicensesEnvHub({ onNavigateView }: StackLicensesEnvHubProps) {
  const [tab, setTab] = useState<SubTab>('stack');
  const [stack, setStack] = useState<StackRow[]>([]);
  const [envVars, setEnvVars] = useState<EnvRow[]>([]);
  const [envSearch, setEnvSearch] = useState('');
  const [envGroupFilter, setEnvGroupFilter] = useState('ALL');
  const [envPhaseFilter, setEnvPhaseFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [leanDocs, setLeanDocs] = useState<DocMeta[]>([]);
  const [activeLeanName, setActiveLeanName] = useState('');
  const [activeLeanText, setActiveLeanText] = useState('');

  const [fullDocs, setFullDocs] = useState<DocMeta[]>([]);
  const [activeFullName, setActiveFullName] = useState('');
  const [activeFullText, setActiveFullText] = useState('');

  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/v1/meta/stack').then((r) => (r.ok ? r.json() : { stack: [] })),
      fetch('/api/v1/meta/env').then((r) => (r.ok ? r.json() : { variables: [] })),
      fetch('/api/v1/docs/lean').then((r) => (r.ok ? r.json() : { docs: [] })),
      fetch('/api/v1/docs/full').then((r) => (r.ok ? r.json() : { docs: [] })),
    ]).then(([s, e, l, f]) => {
      setStack(s.stack || []);
      setEnvVars(e.variables || []);
      const lList: DocMeta[] = l.docs || [];
      setLeanDocs(lList);
      if (lList.length > 0 && !activeLeanName) {
        setActiveLeanName(lList[0].filename);
      }
      const fList: DocMeta[] = f.docs || [];
      setFullDocs(fList);
      if (fList.length > 0 && !activeFullName) {
        setActiveFullName(fList[0].filename);
      }
    }).catch(() => undefined).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!activeLeanName) return;
    fetch(`/api/v1/docs/lean/${encodeURIComponent(activeLeanName)}`)
      .then((r) => (r.ok ? r.text() : 'No se pudo cargar el documento LEAN.'))
      .then((txt) => setActiveLeanText(txt));
  }, [activeLeanName]);

  useEffect(() => {
    if (!activeFullName) return;
    fetch(`/api/v1/docs/full/${encodeURIComponent(activeFullName)}`)
      .then((r) => (r.ok ? r.text() : 'No se pudo cargar el manual completo.'))
      .then((txt) => setActiveFullText(txt));
  }, [activeFullName]);

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* ignore clipboard denial */
    }
  }

  const envGroups = useMemo(
    () => Array.from(new Set(envVars.map((v) => v.group))),
    [envVars]
  );

  const filteredEnv = useMemo(() => {
    const q = envSearch.trim().toLowerCase();
    return envVars.filter((v) => {
      if (envGroupFilter !== 'ALL' && v.group !== envGroupFilter) return false;
      if (envPhaseFilter !== 'ALL' && v.phase2Policy !== envPhaseFilter) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.service.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.manual.toLowerCase().includes(q) ||
        v.group.toLowerCase().includes(q)
      );
    });
  }, [envVars, envGroupFilter, envPhaseFilter, envSearch]);

  const groupedFilteredEnv = useMemo(() => {
    return filteredEnv.reduce<Record<string, EnvRow[]>>((acc, item) => {
      if (!acc[item.group]) acc[item.group] = [];
      acc[item.group].push(item);
      return acc;
    }, {});
  }, [filteredEnv]);

  const copyAllEnvTemplate = () => {
    const lines = envVars.map(
      (v) => `# [${v.group}] ${v.service} — ${v.required} (${v.phase2Policy})\n${v.name}=${v.example}`
    );
    copy('all-env', lines.join('\n\n'));
  };

  const doc = tab === 'full'
    ? { list: fullDocs, name: activeFullName, pick: setActiveFullName, text: activeFullText, key: 'full-doc' }
    : { list: leanDocs, name: activeLeanName, pick: setActiveLeanName, text: activeLeanText, key: 'lean-doc' };

  return (
    <Page>
      <Choices
        label="Qué quieres ver"
        value={tab}
        onChange={setTab}
        options={[
          { id: 'stack', label: 'Herramientas' },
          { id: 'env', label: 'Configuración' },
          { id: 'architecture', label: 'Cómo se conecta' },
          { id: 'easypanel', label: 'Instalar' },
          { id: 'full', label: 'Manuales' },
          { id: 'lean', label: 'Notas cortas' },
        ]}
      />

      {tab === 'stack' && (
        <Section
          title="Programas que usa el sistema"
          hint="Con su versión y su licencia."
          actions={
            <>
              <ButtonLink variant="quiet" icon={Download} href="/api/v1/meta/stack?format=csv">Descargar CSV</ButtonLink>
              <OutLink href="/api/v1/meta/stack?format=md">Ver en Markdown</OutLink>
            </>
          }
        >
          {loading ? <Skeleton rows={4} /> : stack.length === 0 ? <Empty title="No se pudo cargar la lista">Recarga la página para intentarlo otra vez.</Empty> : (
            <DataTable
              label="Programas"
              rows={stack}
              rowKey={(r) => `${r.layer}-${r.name}`}
              columns={[
                { head: 'Programa', cell: (r) => <OutLink href={r.url}>{r.name}</OutLink> },
                { head: 'Para qué', cell: (r) => r.purpose },
                { head: 'Versión', cell: (r) => r.version },
                { head: 'Licencia', cell: (r) => r.license },
                { head: 'Capa', cell: (r) => r.layer },
              ]}
            />
          )}
        </Section>
      )}

      {tab === 'env' && (
        <Section
          title="Variables de configuración"
          hint="Qué hace cada una y cómo llenarla. Aquí nunca se muestran los valores reales del servidor."
          actions={<Button variant="quiet" icon={Copy} onClick={copyAllEnvTemplate}><span aria-live="polite">{copied === 'all-env' ? 'Copiado' : 'Copiar plantilla .env'}</span></Button>}
        >
          <Toolbar>
            <TextField label="Buscar" type="search" value={envSearch} onChange={(e) => setEnvSearch(e.target.value)} />
            <SelectField label="Grupo" value={envGroupFilter} onChange={(e) => setEnvGroupFilter(e.target.value)}>
              <option value="ALL">Todos</option>
              {envGroups.map((g) => <option key={g} value={g}>{g}</option>)}
            </SelectField>
            <SelectField label="Personas y mascotas" value={envPhaseFilter} onChange={(e) => setEnvPhaseFilter(e.target.value)}>
              <option value="ALL">Todas</option>
              {Object.entries(PHASE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectField>
          </Toolbar>
          {loading ? <Skeleton rows={4} /> : filteredEnv.length === 0 ? <Empty title="Ninguna variable coincide" /> : (
            Object.entries(groupedFilteredEnv).map(([group, rows]) => (
              <div key={group} className="adm-section">
                <h3 className="pub-h3">{group}</h3>
                <List label={group}>
                  {rows.map((v) => (
                    <Row
                      key={v.name}
                      title={<code style={{ overflowWrap: 'anywhere' }}>{v.name}</code>}
                      meta={v.description}
                      aside={v.required !== 'Opcional' && <Status tone={v.required === 'Obligatoria' ? 'warn' : 'info'}>{v.required}</Status>}
                    >
                      <p>{v.manual}</p>
                      <Facts
                        items={[
                          ['Servicio', v.service],
                          ['Dónde se usa', v.scope],
                          ['Si la dejas vacía', <code key="d">{v.defaultValue}</code>],
                          ['Personas y mascotas', PHASE[v.phase2Policy] ?? v.phase2Policy],
                        ]}
                      />
                      <pre className={PRE}>{`${v.name}=${v.example}`}</pre>
                      <p>Para comprobar que funciona:</p>
                      <pre className={PRE}>{v.testHint}</pre>
                      <div><Button variant="quiet" compact onClick={() => copy(`env-${v.name}`, `${v.name}=${v.example}`)}><span aria-live="polite">{copied === `env-${v.name}` ? 'Copiada' : 'Copiar línea'}</span></Button></div>
                    </Row>
                  ))}
                </List>
              </div>
            ))
          )}
        </Section>
      )}

      {tab === 'architecture' && <ArchitectureGraph onNavigateView={onNavigateView} />}

      {tab === 'easypanel' && (
        <>
          <Section title="Instalar con Docker" hint="Sirve en cualquier servidor con Docker Compose.">
            <pre className={PRE}>{DOCKER_COMMANDS}</pre>
            <div><Button variant="quiet" icon={Copy} onClick={() => copy('docker', DOCKER_COMMANDS)}><span aria-live="polite">{copied === 'docker' ? 'Copiado' : 'Copiar comandos'}</span></Button></div>
          </Section>
          <Section title="Servicios opcionales">
            <More summary="Página de inicio pública (Instatic, puerto 3001)">
              <p>Guarda datos en <code>/app/storage</code>. Apunta tu dominio principal al puerto 3001. Archivo: <code>/portable/easypanel-instatic/compose.yml</code>.</p>
              <pre className={PRE}>{INSTATIC_COMPOSE_SNIPPET}</pre>
              <div><Button variant="quiet" onClick={() => copy('instatic-compose', INSTATIC_COMPOSE_SNIPPET)}>{copied === 'instatic-compose' ? 'Copiado' : 'Copiar'}</Button></div>
            </More>
            <More summary="Sitio de manuales (EmDash, puerto 4321)">
              <p>
                Revisa el Dockerfile oficial de <OutLink href="https://github.com/emdash-cms/emdash">emdash-cms/emdash</OutLink> antes de usarlo en producción.
                Archivo: <code>/portable/easypanel-emdash/compose.yml</code>.
              </p>
              <pre className={PRE}>{EMDASH_COMPOSE_SNIPPET}</pre>
              <Actions>
                <Button variant="quiet" onClick={() => copy('emdash-compose', EMDASH_COMPOSE_SNIPPET)}>{copied === 'emdash-compose' ? 'Copiado' : 'Copiar'}</Button>
                <Button variant="quiet" onClick={() => setTab('full')}>Ver manuales</Button>
              </Actions>
            </More>
            <More summary="Datos públicos que leen esos servicios">
              <p>Nunca incluyen personas ni mascotas perdidas.</p>
              <ul className="adm-list" aria-label="Datos públicos">
                {FEEDS.map((f) => <li key={f} className="adm-row" style={{ paddingBlock: 'var(--pub-s2)', overflowWrap: 'anywhere' }}><OutLink href={f}>{f}</OutLink></li>)}
              </ul>
            </More>
          </Section>
        </>
      )}

      {(tab === 'lean' || tab === 'full') && (
        <Section title={tab === 'full' ? 'Manuales completos' : 'Notas cortas'} hint={tab === 'full' ? 'Con ejemplos para copiar.' : 'Resúmenes para editar con ayuda de una IA.'}>
          {loading ? <Skeleton rows={3} /> : doc.list.length === 0 ? <Empty title="No hay documentos" /> : (
            <>
              <Toolbar>
                <SelectField label="Documento" value={doc.name} onChange={(e) => doc.pick(e.target.value)}>
                  {doc.list.map((d) => <option key={d.filename} value={d.filename}>{d.title}</option>)}
                </SelectField>
                <Button variant="quiet" icon={Copy} onClick={() => copy(doc.key, doc.text)}><span aria-live="polite">{copied === doc.key ? 'Copiado' : 'Copiar'}</span></Button>
                {doc.name && <ButtonLink variant="quiet" href={`/api/v1/docs/${tab}/${encodeURIComponent(doc.name)}`} target="_blank" rel="noreferrer">Abrir archivo</ButtonLink>}
              </Toolbar>
              <pre className={PRE} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{doc.text || 'Cargando…'}</pre>
            </>
          )}
        </Section>
      )}
    </Page>
  );
}
