import { type Express } from 'express';
import { OFFICIAL_ASAMBLEA_CENTERS } from '../../src/data/officialAsambleaCenters.ts';
import { OFFICIAL_MTDH_CENTERS } from '../../src/data/officialMtdhCenters.ts';
import { matchesCenterNeeds } from '../../src/types/sitedeck.ts';
import { CENTER_TEAM, hasRole } from '../auth/routeGuards.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import { validateEcuadorId } from '../ecuadorId.ts';
import { CENTERS_CONFIRMED_AT } from '../elNino2026Seed.ts';
import { buildLndCentersFeed } from '../lndPack.ts';
import { validateSafeExternalUrlWithDns } from '../safeUrls.ts';

/** Centros de acopio que cualquiera puede consultar, y validación de cédula y RUC. */

function currentCentersLndFeed(): string {
  return buildLndCentersFeed(PUBLIC_ALL_CENTERS, CENTERS_CONFIRMED_AT);
}

export function registerPublicCenterRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // 1B. Live Open Standard Public Feeds (JSON, GeoJSON RFC 7946, LANDDY .lnd) & Ecuador ID/SRI Check
  // ---------------------------------------------------------------------------
  app.get('/api/public/centers', (req, res) => {
    const province = typeof req.query.province === 'string' ? req.query.province.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
    const urgency = typeof req.query.urgency === 'string' ? req.query.urgency.trim().toLowerCase() : '';
    const operationalStatus =
      typeof req.query.operational_status === 'string' ? req.query.operational_status.trim().toLowerCase() : '';

    const onlyAsking = req.query.needs === 'abiertas';

    const filtered = PUBLIC_ALL_CENTERS.filter((c) => {
      if (onlyAsking && !c.needs.some((n) => n.urgency !== 'cubierta')) return false;
      if (province && c.province.toLowerCase() !== province) return false;
      if (operationalStatus && c.operational_status !== operationalStatus) return false;
      if (!matchesCenterNeeds(c, category, urgency)) return false;
      return true;
    });

    res.json({
      verification_policy: 'only_verified',
      ordering_policy: 'publico_primero_luego_empresas_luego_ong_ciudadanos',
      contact_privacy: 'operational_public_allowed_pii_redacted',
      contact_policy_note:
        'Los contactos operativos publicados intencionalmente por entidades públicas, verificadas o centros son visibles sin registro. Cuentas bancarias personales, cédulas y datos Fase 2 permanecen aislados.',
      timezone: 'America/Guayaquil',
      official_mtdh_count: OFFICIAL_MTDH_CENTERS.length,
      official_asamblea_count: OFFICIAL_ASAMBLEA_CENTERS.length,
      count: filtered.length,
      centers: filtered.map((c) => ({
        ...c,
        public_contact: c.public_phone || null,
        last_confirmed_at: c.updates?.[0]?.time || CENTERS_CONFIRMED_AT,
      })),
    });
  });

  app.get('/api/v1/public/centers.geojson', (_req, res) => {
    const features = PUBLIC_ALL_CENTERS.map((c) => ({
      type: 'Feature',
      id: c.slug,
      geometry: {
        type: 'Point',
        coordinates: [c.longitude, c.latitude],
      },
      properties: {
        slug: c.slug,
        name: c.name,
        entity_type: c.entity_type,
        sector: c.sector,
        hierarchy_rank: c.sector === 'publico' ? 1 : c.sector === 'privado' ? 2 : c.sector === 'ong' ? 3 : 4,
        official_source_url: c.official_source_url || null,
        source_label: c.source_label || null,
        province: c.province,
        canton: c.canton,
        address_line: c.address_line,
        operating_hours: c.operating_hours,
        operational_status: c.operational_status,
        verification_status: 'verified',
        accepted_types: c.accepted_types,
        accepted_items: c.accepted_items,
        active_needs: c.needs.filter((n) => n.urgency !== 'cubierta'),
      },
    }));

    res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
    res.json({
      type: 'FeatureCollection',
      name: 'ayudaecuador_verified_centers',
      generated_at: new Date().toISOString(),
      features,
    });
  });

  app.get('/api/v1/public/centers.lnd', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(currentCentersLndFeed());
  });

  app.post('/api/public/validate-ecuador-id', async (req, res) => {
    const rawId = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const local = validateEcuadorId(rawId);

    const sriMcpUrl = process.env.SRI_MCP_URL?.trim().replace(/\/+$/, '') || '';
    if (local.valid && sriMcpUrl) {
      const dnsSafe = await validateSafeExternalUrlWithDns(sriMcpUrl);
      if (dnsSafe.valid) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);
          const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
          if (process.env.SRI_MCP_TOKEN?.trim()) {
            headers.Authorization = `Bearer ${process.env.SRI_MCP_TOKEN.trim()}`;
          }
          const upstream = await fetch(`${sriMcpUrl}/tools/verify_sri_id`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ identifier: local.normalized }),
            redirect: 'manual',
            signal: controller.signal,
          });
          clearTimeout(timeout);
          if (upstream.ok) {
            const sriData = await upstream.json();
            res.json({
              source: 'sri_mcp',
              sri_mcp_connected: true,
              local_validation: local,
              sri_status: sriData.estado ?? sriData.status ?? null,
              // El nombre de una persona a partir de su cédula solo lo ve el equipo
              taxpayer_name: hasRole(req, CENTER_TEAM) ? sriData.razon_social ?? sriData.name ?? null : null,
            });
            return;
          }
        } catch {
          // Degrada limpiamente a validación algorítmica local sin exponer detalles internos
        }
      }
    }

    res.json({
      source: 'local_modulo_check',
      sri_mcp_connected: false,
      local_validation: local,
      sri_status: null,
      taxpayer_name: null,
    });
  });
}
