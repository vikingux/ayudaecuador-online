import { type Express } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { requireRole, resolveActor } from '../auth/actor.ts';
import { CENTER_TEAM, hasRole } from '../auth/routeGuards.ts';
import { publicCenters as PUBLIC_ALL_CENTERS } from '../centersStore.ts';
import {
  classifySeverityTriage,
  createCustodyLot,
  type CustodyStatus,
  decodeRadioFrame,
  encodeRadioFrame,
  type FederatedRole,
  getFederatedOperationalState,
  getFederatedTopologySnapshot,
  processDeltaBatch,
  type SyncDeltaEvent,
  transitionCustodyLot,
} from '../federatedOpsStore.ts';
import { CENTER_OPERATION_ROLES } from './common.ts';

/** Red entre entidades y custodia de cargas. */

// ---------------------------------------------------------------------------
// 12. Federated COE/OCHA Architecture (5 Layers)
//     MAIN Authority, cPanel Semi-Offline Subnodes, Python A2A Quarantine,
//     Edge Radio/SMS/LoRa Codec, Last-Mile Hash-Chained QR Custody.
// ---------------------------------------------------------------------------
const FEDERATED_ROLE_MAP: Record<string, FederatedRole> = {
  super_admin: 'super_admin',
  center_admin: 'center_admin',
  coordinator: 'coordinator',
  official_media: 'coordinator',
  reporter: 'reporter',
  field_reporter: 'reporter',
  verified_family: 'verified_family',
  public_user: 'public_user',
  public: 'public_user',
};

const FEDERATED_VALID_CUSTODY = new Set<CustodyStatus>([
  'created',
  'packed',
  'in_transit',
  'arrived_center',
  'delivered_verified',
  'disputed',
  'revoked',
]);

const FEDERATED_BLUEPRINTS: Record<string, { file: string; mime: string }> = {
  'schema_mariadb.sql': { file: 'portable/cpanel-laravel/schema_mariadb.sql', mime: 'text/plain; charset=utf-8' },
  'DeltaSyncController.php': { file: 'portable/cpanel-laravel/DeltaSyncController.php', mime: 'text/plain; charset=utf-8' },
  'env.subnode.example': { file: 'portable/cpanel-laravel/env.subnode.example', mime: 'text/plain; charset=utf-8' },
  '11-arquitectura-federada-coe.md': { file: 'docs/lean/11-arquitectura-federada-coe.md', mime: 'text/markdown; charset=utf-8' },
};

function mapFederatedRole(raw: unknown): FederatedRole {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : 'public';
  return FEDERATED_ROLE_MAP[key] || 'public_user';
}

const FEDERATED_ROLE_RANK: Record<FederatedRole, number> = {
  public_user: 0,
  verified_family: 1,
  reporter: 1,
  center_admin: 2,
  coordinator: 3,
  super_admin: 4,
};

/** A relayed event keeps its declared role only up to the role of the credential that sends it. */
function capFederatedRole(declared: FederatedRole, credential: FederatedRole): FederatedRole {
  return FEDERATED_ROLE_RANK[declared] <= FEDERATED_ROLE_RANK[credential] ? declared : credential;
}

const CUSTODY_OPERATOR_ROLES = new Set([...CENTER_OPERATION_ROLES, 'field_reporter']);

const CUSTODY_FORBIDDEN_MESSAGE =
  'Solo Coordinador, Admin de Centro, Reportero, Medio verificado o Super Admin pueden operar la custodia QR.';

export function registerFederatedRoutes(app: Express, root: string): void {
  app.get('/api/v1/federated/topology', (_req, res) => {
    res.json(getFederatedTopologySnapshot());
  });

  app.get('/api/v1/federated/state', (req, res) => {
    const state = getFederatedOperationalState();
    // Un nodo sin credencial puede enviar avisos: el público no los ve hasta que el equipo actúe
    res.json(hasRole(req, CENTER_TEAM) ? state : { ...state, entity_states: [], resolution_log: [] });
  });

  app.post('/api/v1/federated/deltas/sync', (req, res) => {
    const body = req.body ?? {};
    const rawEvents = Array.isArray(body.events) ? body.events : body.event ? [body.event] : [];
    if (rawEvents.length === 0) {
      res.status(422).json({ error: 'Envía events[] con al menos un delta para sincronizar.' });
      return;
    }
    const credentialRole = mapFederatedRole(resolveActor(req).role);
    const normalized: SyncDeltaEvent[] = rawEvents.map((e: Record<string, unknown>) => ({
      event_id: String(e?.event_id || ''),
      idempotency_key: String(e?.idempotency_key || ''),
      origin_node_id: String(e?.origin_node_id || 'unknown'),
      origin_layer:
        e?.origin_layer === 'main' ||
        e?.origin_layer === 'cpanel_subnode' ||
        e?.origin_layer === 'python_bridge' ||
        e?.origin_layer === 'edge_radio'
          ? e.origin_layer
          : 'edge_radio',
      hlc: {
        wall_ms: Number((e?.hlc as Record<string, unknown> | undefined)?.wall_ms) || Date.now(),
        logical: Number((e?.hlc as Record<string, unknown> | undefined)?.logical) || 0,
        node_id: String(
          (e?.hlc as Record<string, unknown> | undefined)?.node_id || e?.origin_node_id || 'unknown'
        ),
      },
      entity_type:
        e?.entity_type === 'center' ||
        e?.entity_type === 'incident' ||
        e?.entity_type === 'identity' ||
        e?.entity_type === 'custody_lot' ||
        e?.entity_type === 'alert'
          ? e.entity_type
          : 'incident',
      entity_id: String(e?.entity_id || ''),
      prev_state: String(e?.prev_state || 'unknown'),
      next_state: String(e?.next_state || 'updated'),
      actor_did: String(e?.actor_did || 'did:key:anonymous'),
      actor_role: capFederatedRole(mapFederatedRole(e?.actor_role), credentialRole),
      human_signed: Boolean(e?.human_signed),
      reason: String(e?.reason || ''),
      payload_hash: String(e?.payload_hash || ''),
    }));

    const { summary, saved } = processDeltaBatch(normalized);
    if (!saved) {
      res.status(503).json({ error: 'No se pudieron guardar los eventos. Reenvía el mismo lote con las mismas claves: no se duplicará.' });
      return;
    }
    res.json(summary);
  });

  app.post('/api/v1/federated/triage/classify', (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
    if (!text) {
      res.status(422).json({ error: 'Ingresa la descripción del incidente o necesidad.' });
      return;
    }
    res.json(classifySeverityTriage({ text, category }));
  });

  app.post('/api/v1/federated/edge/encode', (req, res) => {
    const body = req.body ?? {};
    const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
    if (!summary) {
      res.status(422).json({ error: 'Ingresa un resumen corto para codificar la trama.' });
      return;
    }
    const encoded = encodeRadioFrame({
      priority: (Math.min(Math.max(Number(body.priority) || 3, 1), 5) as 1 | 2 | 3 | 4 | 5),
      type: typeof body.type === 'string' ? body.type : 'insumos',
      province_code: typeof body.province_code === 'string' ? body.province_code : 'EC',
      node_short: typeof body.node_short === 'string' ? body.node_short : 'edge1',
      ttl_minutes: Number(body.ttl_minutes) || 120,
      summary,
    });
    res.json(encoded);
  });

  app.post('/api/v1/federated/edge/decode', (req, res) => {
    const frame = typeof req.body?.frame === 'string' ? req.body.frame : '';
    res.json(decodeRadioFrame(frame));
  });

  app.get('/api/v1/federated/edge-pack/:province', (req, res) => {
    const target = decodeURIComponent(req.params.province || '').trim().toLowerCase();
    const matching = PUBLIC_ALL_CENTERS.filter(
      (c) => target === 'all' || target === 'nacional' || c.province.toLowerCase().includes(target)
    );
    // Minimal jurisdiction-sliced offline index (zero personal phones/emails)
    const items = matching.map((c) => ({
      id: c.slug.replace(/[^a-z0-9-_]/gi, '-'),
      n: c.name.slice(0, 64),
      p: c.province,
      c: c.canton,
      s: c.operational_status,
      v: c.verification_tier || 'oficial',
      t: c.last_confirmed_at || new Date().toISOString(),
    }));
    const raw = JSON.stringify(items);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      format: 'ayudaec-edge-pack/v1',
      province_filter: req.params.province,
      generated_at_ec: `${new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 19)}-05:00`,
      count: items.length,
      payload_bytes: Buffer.byteLength(raw, 'utf8'),
      sha256: crypto.createHash('sha256').update(raw).digest('hex'),
      items,
    });
  });

  app.post('/api/v1/federated/custody/create', async (req, res) => {
    const actor = requireRole(req, res, CUSTODY_OPERATOR_ROLES, CUSTODY_FORBIDDEN_MESSAGE);
    if (!actor) return;
    const actorRole = mapFederatedRole(actor.role);
    const body = req.body ?? {};
    const cargo = typeof body.cargo_summary === 'string' ? body.cargo_summary.trim() : '';
    const origin = typeof body.origin_center === 'string' ? body.origin_center.trim() : '';
    const dest = typeof body.destination_center === 'string' ? body.destination_center.trim() : '';
    if (!cargo || !origin || !dest) {
      res.status(422).json({ error: 'cargo_summary, origin_center y destination_center son obligatorios.' });
      return;
    }
    try {
      const created = await createCustodyLot({
        cargo_summary: cargo,
        origin_center: origin,
        destination_center: dest,
        actor_role: actorRole,
        actor_id: typeof body.actor_id === 'string' ? body.actor_id.trim() : actorRole,
      });
      if (created === 'not_saved') {
        res.status(503).json({ error: 'No se pudo guardar la carga, así que no se registró. Vuelve a intentarlo.' });
        return;
      }
      res.status(201).json(created);
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.post('/api/v1/federated/custody/:lotId/transition', (req, res) => {
    const actor = requireRole(req, res, CUSTODY_OPERATOR_ROLES, CUSTODY_FORBIDDEN_MESSAGE);
    if (!actor) return;
    const body = req.body ?? {};
    const nextRaw = typeof body.next_status === 'string' ? body.next_status.trim() : '';
    if (!FEDERATED_VALID_CUSTODY.has(nextRaw as CustodyStatus)) {
      res.status(422).json({ error: 'Estado de custodia inválido.' });
      return;
    }
    try {
      const lot = transitionCustodyLot({
        lot_id: req.params.lotId,
        next_status: nextRaw as CustodyStatus,
        actor_role: mapFederatedRole(actor.role),
        actor_id: typeof body.actor_id === 'string' ? body.actor_id.trim() : 'operador',
        location_label: typeof body.location_label === 'string' ? body.location_label.trim() : '',
        note: typeof body.note === 'string' ? body.note.trim() : '',
      });
      if (lot === 'not_saved') {
        res.status(503).json({ error: 'No se pudo guardar el cambio. La carga sigue como estaba. Vuelve a intentarlo.' });
        return;
      }
      res.json({ lot });
    } catch (err) {
      const msg = (err as Error).message;
      res.status(/no autorizado/i.test(msg) ? 403 : 422).json({ error: msg });
    }
  });

  app.get('/api/v1/federated/blueprints/:name', async (req, res) => {
    const entry = Object.hasOwn(FEDERATED_BLUEPRINTS, req.params.name) ? FEDERATED_BLUEPRINTS[req.params.name] : undefined;
    if (!entry) {
      res.status(404).json({ error: 'Blueprint no encontrado.' });
      return;
    }
    const baseDir = path.resolve(root);
    const resolved = path.resolve(baseDir, entry.file);
    if (!resolved.startsWith(baseDir + path.sep)) {
      res.status(403).json({ error: 'Ruta denegada.' });
      return;
    }
    try {
      const content = await fs.readFile(resolved, 'utf8');
      res.setHeader('Content-Type', entry.mime);
      res.setHeader('Cache-Control', 'no-cache');
      res.send(content);
    } catch {
      res.status(404).json({ error: 'Archivo blueprint no disponible.' });
    }
  });
}
