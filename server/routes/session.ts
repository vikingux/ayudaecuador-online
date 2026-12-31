import { type Express } from 'express';
import { encryptionEnabled } from '../atRest.ts';
import { clearCuratorSessionCookie, issueCuratorSessionCookie, resolveActor, resolveRoleFromToken, ssoConfigured } from '../auth/actor.ts';
import { ssoLogoutUrl } from '../auth/sso.ts';
import { centersOf } from '../centersStore.ts';

/** Entrar y salir del panel. */

export function registerSessionRoutes(app: Express): void {
  app.post('/api/v1/auth/curator-session', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const role = token ? resolveRoleFromToken(token) : null;
    if (!role) {
      res.status(401).json({ error: 'Esa credencial no es válida.' });
      return;
    }
    const cookieSet = issueCuratorSessionCookie(res, role, token);
    res.json({ ok: true, role, cookie: cookieSet, source: cookieSet ? 'cookie' : 'bearer_only' });
  });

  app.post('/api/v1/auth/logout', async (req, res) => {
    const { source } = resolveActor(req);
    clearCuratorSessionCookie(res);
    res.json({ ok: true, logout_url: source === 'sso' ? await ssoLogoutUrl() : null });
  });

  app.get('/api/v1/auth/me', (req, res) => {
    const actor = resolveActor(req);
    // Solo lo sabe quien puede resolverlo o pedir que se resuelva
    const unencrypted = !encryptionEnabled && process.env.NODE_ENV === 'production' && ['super_admin', 'coordinator'].includes(actor.role);
    res.json({
      role: actor.role, authenticated: actor.authenticated, source: actor.source, name: actor.name ?? null, sso: ssoConfigured(), centers: centersOf(actor),
      ...(unencrypted && { unencrypted }),
    });
  });
}
