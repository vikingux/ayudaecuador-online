import { type Express } from 'express';
import { requireRole } from '../auth/actor.ts';
import { isTeam } from '../auth/routeGuards.ts';
import { generateQrSvgLocal } from '../redirPageClient.ts';
import {
  ALLOWED_ABILITIES,
  createMeshPrincipal,
  exportMeshBundle,
  getNodeIdentity,
  importMeshBundle,
  issueCapabilityToken,
  listIssuedSummaries,
  listRevocations,
  publicRevocation,
  publicSummary,
  revokeCapability,
  type UcanAbility,
  verifyCapabilityToken,
} from '../ucanMeshStore.ts';
import { INTAKE_CURATOR_ROLES } from './common.ts';

/** Permisos sin conexión (UCAN). */

export function registerUcanRoutes(app: Express): void {
  app.get('/api/v1/ucan/node', (req, res) => {
    const team = isTeam(req);
    const issued = listIssuedSummaries().slice(0, 30);
    const revoked = listRevocations().slice(0, 50);
    res.json({
      node: getNodeIdentity(),
      recent_issued: team ? issued : issued.map(publicSummary),
      revocations: team ? revoked : revoked.map(publicRevocation),
    });
  });

  app.post('/api/v1/ucan/principal', (req, res) => {
    const label = typeof req.body?.label === 'string' ? req.body.label : 'Nodo de campo';
    res.status(201).json(createMeshPrincipal(label));
  });

  app.post('/api/v1/ucan/issue', (req, res) => {
    const body = req.body ?? {};
    const parentToken = typeof body.parent_token === 'string' ? body.parent_token.trim() : '';

    // The node only signs without a credential when it narrows a token it issued itself.
    // A caller delegating with its own seed signs with its own key, so it needs no credential.
    const callerSigns = typeof body.issuer_private_seed_b64url === 'string' && body.issuer_private_seed_b64url.trim() !== '';
    const canDelegate =
      parentToken !== '' &&
      (callerSigns || verifyCapabilityToken(parentToken).payload?.iss === getNodeIdentity().did);
    if (
      !canDelegate &&
      !requireRole(
        req,
        res,
        INTAKE_CURATOR_ROLES,
        'Tu credencial no permite emitir un token raíz. Pega un token padre para delegar permisos atenuados.'
      )
    ) {
      return;
    }

    const abilityRaw = typeof body.ability_can === 'string' ? body.ability_can.trim() : '';
    if (!ALLOWED_ABILITIES.has(abilityRaw as UcanAbility)) {
      res.status(422).json({ error: 'Capacidad UCAN no válida.' });
      return;
    }

    const resourceWith = typeof body.resource_with === 'string' ? body.resource_with.trim() : '';
    if (!resourceWith) {
      res.status(422).json({ error: 'Especifica el identificador de recurso (ej. ayudaec:lot:LOT-101).' });
      return;
    }

    try {
      const issued = issueCapabilityToken({
        audience_did: typeof body.audience_did === 'string' ? body.audience_did : undefined,
        resource_with: resourceWith,
        ability_can: abilityRaw as UcanAbility,
        ttl_hours: body.ttl_hours !== undefined ? Number(body.ttl_hours) : 24,
        label: typeof body.label === 'string' ? body.label : undefined,
        facts: body.facts && typeof body.facts === 'object' ? (body.facts as Record<string, unknown>) : undefined,
        parent_token: parentToken || undefined,
        issuer_private_seed_b64url:
          typeof body.issuer_private_seed_b64url === 'string' ? body.issuer_private_seed_b64url : undefined,
      });
      res.status(201).json(issued);
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.post('/api/v1/ucan/verify', (req, res) => {
    const body = req.body ?? {};
    const token = typeof body.token === 'string' ? body.token : '';
    const requiredCanRaw = typeof body.required_can === 'string' ? body.required_can.trim() : '';
    const requiredCan =
      requiredCanRaw && ALLOWED_ABILITIES.has(requiredCanRaw as UcanAbility)
        ? (requiredCanRaw as UcanAbility)
        : undefined;
    const requiredWith = typeof body.required_with === 'string' ? body.required_with.trim() : undefined;

    const result = verifyCapabilityToken(token, requiredCan, requiredWith);
    res.json(result);
  });

  app.post('/api/v1/ucan/revoke', (req, res) => {
    const body = req.body ?? {};
    const actor = requireRole(
      req,
      res,
      INTAKE_CURATOR_ROLES,
      'Solo roles de curación/coordinación pueden revocar tokens en la lista CRL.'
    );
    if (!actor) return;
    const actorRole = actor.role;
    const target = typeof body.target === 'string' ? body.target : '';
    const reason = typeof body.reason === 'string' ? body.reason : 'Revocado por verificación';
    try {
      const entry = revokeCapability(target, reason, actorRole);
      res.json({ revoked: true, entry });
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.get('/api/v1/ucan/mesh-bundle', (_req, res) => {
    const bundle = exportMeshBundle();
    res.setHeader('Cache-Control', 'no-store');
    res.json(bundle);
  });

  app.post('/api/v1/ucan/mesh-sync', (req, res) => {
    try {
      const result = importMeshBundle(req.body);
      res.json(result);
    } catch (err) {
      res.status(422).json({ error: (err as Error).message });
    }
  });

  app.get('/api/v1/ucan/qr.svg', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!token || !token.startsWith('ucan1.')) {
      res.status(422).type('text/plain').send('Token ucan1 requerido.');
      return;
    }
    try {
      const svg = await generateQrSvgLocal(token, 260);
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(svg);
    } catch (err) {
      res.status(422).type('text/plain').send((err as Error).message);
    }
  });
}
