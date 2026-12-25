import { useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, LockOpen } from 'lucide-react';
import { curatorAuthHeaders } from '../lib/curatorSession';
import type { TeamWallPost } from '../types/wall';
import type { QuickReport } from '../types/quickReports';
import type { RightsRequest } from '../types/rightsRequests';
import type { IntakeTab } from './QuickIntakeHub';
import { HELP_ARRIVED } from './HelpAlerts';
import { deadline } from './RightsInbox';
import { Button, Empty, Notice, Page, Section, Skeleton } from './ui/admin';

type Target = 'intake' | 'infra' | 'verification' | 'centers';
interface Task { title: string; meta: string; count?: number; urgent?: boolean; target: Target; tab?: IntakeTab }

const getJson = async (url: string) => {
  const res = await fetch(url, { headers: curatorAuthHeaders() });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

const ago = (iso: string) => {
  const h = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 3_600_000));
  return h < 1 ? 'hace menos de una hora' : h < 48 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} días`;
};

/** Portada del equipo: solo lo que espera una decisión, con cantidades leídas de los datos. */
export default function TeamHome({
  canSeePrivate, canSeeRights, unencrypted, onOpenSession, onGo, children,
}: {
  canSeePrivate: boolean;
  canSeeRights: boolean;
  unencrypted: boolean;
  onOpenSession: () => void;
  onGo: (view: Target, tab?: IntakeTab) => void;
  children: ReactNode;
}) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [failed, setFailed] = useState(0);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [quick, intake, infra, sources, wall, rights, entities] = await Promise.allSettled([
        canSeePrivate ? getJson('/api/v1/quick-reports') : Promise.resolve(null),
        getJson('/api/v1/intake'),
        getJson('/api/v1/infrastructure'),
        getJson('/api/v1/sources'),
        canSeePrivate ? getJson('/api/v1/muro/equipo') : Promise.resolve(null),
        canSeeRights ? getJson('/api/admin/lopdp/arco-requests') : Promise.resolve(null),
        getJson('/api/v1/governance/entities?status=pendiente'),
      ]);
      if (!alive) return;
      const next: Task[] = [];
      if (quick.status === 'fulfilled' && quick.value) {
        const reports = (quick.value.reports as QuickReport[]).filter((r) => !r.archived_at);
        const fresh = reports.filter((r) => r.status === 'nuevo');
        const help = fresh.filter((r) => r.kind === 'ayuda');
        const doing = reports.filter((r) => r.status === 'en_atencion').length;
        const oldest = fresh.map((r) => r.created_at).sort()[0];
        const rest = [oldest && `El más antiguo llegó ${ago(oldest)}`, doing > 0 && `${doing} en atención`].filter(Boolean).join('. ');
        if (fresh.length + doing > 0) {
          next.push({ title: 'Pedidos y reportes nuevos', meta: [`${help.length} piden ayuda`, rest].filter(Boolean).join('. '), count: fresh.length, urgent: help.length > 0, target: 'intake' });
        }
      }
      if (entities.status === 'fulfilled') {
        const waiting = (entities.value.entities as { center?: object }[]).filter((e) => e.center).length;
        if (waiting > 0) next.push({ title: 'Centros por aprobar', meta: 'No salen en el mapa hasta que alguien los revise', count: waiting, target: 'centers' });
      }
      if (intake.status === 'fulfilled') {
        const c = intake.value.counts;
        const pending = c.en_cola + c.por_confirmar;
        if (pending > 0) next.push({ title: 'Información por revisar', meta: 'Comprueba la fuente antes de publicarla', count: pending, target: 'intake', tab: 'revisar' });
        if (c.stale > 0) next.push({ title: 'Datos vencidos', meta: 'Pasó su plazo sin que nadie los confirme', count: c.stale, target: 'intake', tab: 'publicados' });
      }
      if (infra.status === 'fulfilled') {
        const open = (infra.value.reports as { status: string; urgency: string }[]).filter((r) => !['atendido', 'cerrado'].includes(r.status));
        const critical = open.filter((r) => r.urgency === 'critica').length;
        if (open.length > 0) next.push({ title: 'Vías y daños sin resolver', meta: critical ? `${critical} ${critical === 1 ? 'es crítico' : 'son críticos'}` : 'Ninguno es crítico', count: open.length, target: 'infra' });
      }
      if (sources.status === 'fulfilled' && sources.value.counts.quarantined > 0) {
        next.push({ title: 'Fuentes por verificar', meta: 'No se muestran como confiables hasta que alguien las revise', count: sources.value.counts.quarantined, target: 'verification' });
      }
      if (wall.status === 'fulfilled' && wall.value) {
        const waiting = (wall.value.posts as TeamWallPost[]).filter((p) => p.status === 'pendiente' && p.may_publish).length;
        if (waiting > 0) next.push({ title: 'Fotos y mensajes para el muro', meta: 'No salen en público hasta que los apruebes', count: waiting, target: 'intake', tab: 'muro' });
      }
      if (rights.status === 'fulfilled' && rights.value) {
        // El servidor las manda por fecha límite: la primera es la que vence antes.
        const open = (rights.value.requests as RightsRequest[]).filter((r) => r.status !== 'respondida');
        if (open.length > 0) {
          const urgent = new Date(open[0].due_at).getTime() - Date.now() < 5 * 86_400_000;
          next.push({ title: 'Solicitudes sobre datos personales', meta: `${deadline(open[0].due_at)} para la primera`, count: open.length, urgent, target: 'intake', tab: 'derechos' });
        }
      }
      setTasks(next);
      setFailed([quick, intake, infra, sources, wall, rights, entities].filter((r) => r.status === 'rejected').length);
    };
    void load();
    const timer = window.setInterval(() => document.hidden || void load(), 60_000);
    window.addEventListener(HELP_ARRIVED, load);
    return () => {
      alive = false;
      window.removeEventListener(HELP_ARRIVED, load);
      window.clearInterval(timer);
    };
  }, [canSeePrivate, canSeeRights, nonce]);

  return (
    <Page>
      {unencrypted && (
        <Notice tone="danger" icon={LockOpen} title="Los pedidos de ayuda se guardan sin cifrar">
          <p>Falta la clave LOPDP_HMAC_KEY en el servidor. Quien entre al disco o a una copia puede leer nombres, teléfonos y fotos.</p>
          <p>Pide a quien administra el servidor que la cree con <code>openssl rand -hex 32</code>, guarde una copia fuera y reinicie. Lo que ya está guardado se cifra solo.</p>
        </Notice>
      )}
      <Section>
        {!tasks ? <Skeleton rows={4} /> : (
          <ul className="adm-list" aria-label="Por atender">
            {!canSeePrivate && (
              <li className="adm-row">
                <button type="button" className="adm-row__head" onClick={onOpenSession}>
                  <span className="adm-row__text">
                    <span className="adm-row__title">Entra para ver los pedidos de ayuda</span>
                    <span className="adm-row__meta">Son privados: necesitas una cuenta de coordinación</span>
                  </span>
                  <ChevronRight size={22} aria-hidden="true" />
                </button>
              </li>
            )}
            {tasks.map((t) => (
              <li className="adm-row" key={t.title}>
                <button type="button" className="adm-row__head" onClick={() => onGo(t.target, t.tab)}>
                  <span className={`adm-task__count${t.urgent ? ' adm-task__count--urgent' : ''}`}>{t.count}</span>
                  <span className="adm-row__text">
                    <span className="adm-row__title">{t.title}</span>
                    <span className="adm-row__meta">{t.meta}</span>
                  </span>
                  <ChevronRight size={22} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {tasks && tasks.length === 0 && failed === 0 && canSeePrivate && <Empty title="No hay nada pendiente ahora" />}
        {failed > 0 && (
          <div className="adm-actions">
            <p role="status" className="pub-error">No pudimos cargar todo. Puede faltar algo en esta lista.</p>
            <Button variant="quiet" compact onClick={() => setNonce(nonce + 1)}>Volver a intentar</Button>
          </div>
        )}
      </Section>
      {children}
    </Page>
  );
}

