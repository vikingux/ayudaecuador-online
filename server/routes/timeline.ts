import { type Express } from 'express';
import { EL_NINO_2026_CUTOFF, EL_NINO_2026_SUMMARY, PUBLIC_EL_NINO_RECORDS } from '../elNino2026Seed.ts';
import { listPublicActivities } from '../volunteersStore.ts';

/** Cronología. */

export function registerTimelineRoute(app: Express): void {
  // ---------------------------------------------------------------------------
  // 7. Unified Public Timeline (El Niño 2026 curated + live volunteer activities)
  // ---------------------------------------------------------------------------
  app.get('/api/v1/timeline', (req, res) => {
    const province = typeof req.query.province === 'string' ? req.query.province.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const onlyVerify = req.query.needs_verification === 'true' || req.query.needs_verification === '1';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const volunteerItems = listPublicActivities({ status: 'verificado' }).map((act) => ({
      id: `vol-${act.folio}`,
      category: 'actividad_voluntaria' as const,
      title: `${act.volunteer_display_name}: ${act.category.replace(/_/g, ' ')}`,
      summary: `${act.summary} (${act.hours} h · recibo ${act.receipt_hash.slice(0, 12)}…).`,
      province: act.province,
      city: act.center_slug || act.province,
      address_or_ref: act.center_slug || act.worker_kind,
      public_contact: null,
      operating_hours: null,
      items_or_capacity: `${act.hours} h`,
      confidence: act.status === 'verificado' ? ('alta' as const) : ('media' as const),
      verification_status: act.status === 'verificado' ? ('verificado_oficial' as const) : ('por_confirmar' as const),
      needs_verification: act.status !== 'verificado',
      verification_note: act.status === 'verificado' ? null : 'Pendiente de confirmación de coordinador.',
      alternate_route: null,
      source_name: `Bitácora voluntaria (${act.folio})`,
      source_uri: '',
      published_at: act.synced_at || act.client_created_at,
      is_public: true,
    }));

    const combined = [...PUBLIC_EL_NINO_RECORDS, ...volunteerItems]
      .filter((r) => {
        if (!r.is_public) return false;
        if (province && r.province.toLowerCase() !== province) return false;
        if (category && r.category !== category) return false;
        if (onlyVerify && !r.needs_verification) return false;
        if (q) {
          const hay = `${r.id} ${r.title} ${r.summary} ${r.province} ${r.city} ${r.address_or_ref || ''} ${r.source_name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());

    res.json({
      cutoff_utc5: EL_NINO_2026_CUTOFF,
      timezone: 'America/Guayaquil',
      phase2_excluded: true,
      summary: EL_NINO_2026_SUMMARY,
      count: combined.length,
      items: combined,
    });
  });
}
