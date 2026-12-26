import type { CuratedTimelineRecord } from './elNino2026Seed.ts';
import type { IntakeItem } from './intakeStore.ts';

/** Un hecho con su hora. `change` dice qué pasó: se registró, se reabrió la vía o terminó la alerta. */
export interface HistoryEvent {
  id: string;
  at: string;
  category: 'via' | 'alerta';
  change: 'registro' | 'reabierta' | 'terminada';
  title: string;
  province: string;
  source: { name: string | null; url: string } | null;
}

type Item = Pick<IntakeItem, 'id' | 'category' | 'curation_state' | 'verification_tier' | 'operational_status' | 'title' | 'province' | 'address_or_ref' | 'sources' | 'source_published_at' | 'last_confirmed_at'>;
type Earlier = Pick<CuratedTimelineRecord, 'id' | 'source_name' | 'source_uri' | 'earlier'>;

/** Un cambio del equipo se nota porque confirma el registro después de publicada la nota. */
const TEAM_MS = 600_000;
const place = (i: Item) => i.address_or_ref || i.title.replace(/^(vía cerrada|paso habilitado|paso parcial):\s*/i, '');

/**
 * Qué ha pasado con cada vía y alerta aprobada, lo más nuevo primero. Sale de los registros y de lo que decían antes
 * de actualizarse; nadie lo escribe aparte. Lo no confirmado no entra, y un título que no cambió no se repite.
 */
export function buildHistory(items: Item[], records: Earlier[], redact: (text: string) => string): HistoryEvent[] {
  const byId = new Map(records.map((r) => [`in_seed_${r.id}`, r]));
  const link = (url: string | undefined, name: string | null): HistoryEvent['source'] => {
    try {
      const parsed = new URL(url ?? '');
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || /(^|\.)(wa\.me|whatsapp\.com)$/i.test(parsed.hostname)) return null;
      const plain = decodeURIComponent(parsed.href);
      return redact(plain) === plain ? { name, url: parsed.href } : null;
    } catch {
      return null;
    }
  };
  const events: HistoryEvent[] = [];
  for (const i of items) {
    if ((i.category !== 'via' && i.category !== 'alerta') || i.curation_state !== 'aprobado' || i.verification_tier === 'por_confirmar') continue;
    const { category, province } = i;
    const record = byId.get(i.id);
    const add = (key: string, at: string, change: HistoryEvent['change'], title: string, source: HistoryEvent['source']) => {
      if (Number.isFinite(Date.parse(at))) events.push({ id: `${i.id}:${key}`, at, category, change, title: redact(title), province, source });
    };

    const told = [
      ...(record?.earlier ?? []).map((e) => ({ at: e.published_at, title: e.title, url: e.source_uri, name: e.source_name as string | null })),
      { at: i.source_published_at, title: i.title, url: i.sources[0]?.url, name: record && i.sources[0]?.url === record.source_uri ? record.source_name : null as string | null },
    ]
      // La cuenta de una persona no se cita: basta lo que después contó un medio o una institución
      .filter((t) => !t.name?.startsWith('@'))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const byTeam = Date.parse(i.last_confirmed_at) - Date.parse(i.source_published_at) > TEAM_MS;
    told.forEach((t, n) => {
      if (n && t.title === told[n - 1].title) return;
      const open = category === 'via' && n === told.length - 1 && i.operational_status === 'habilitada' && !byTeam;
      add(String(n), t.at, open ? 'reabierta' : 'registro', open ? place(i) : t.title, link(t.url, t.name));
    });
    // Lo que cambió el equipo en el panel no trae nota: sale sin enlace
    if (byTeam && category === 'via' && i.operational_status === 'habilitada') add('fin', i.last_confirmed_at, 'reabierta', place(i), null);
    if (byTeam && category === 'alerta' && i.operational_status === 'levantada') add('fin', i.last_confirmed_at, 'terminada', i.title, null);
  }
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
}
