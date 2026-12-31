import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptionEnabled } from './server/atRest.ts';
import { installRouteGuards, trustServerRole } from './server/auth/routeGuards.ts';
import { createSsoRouter } from './server/auth/sso.ts';
import { createCentersRouter } from './server/centersRouter.ts';
import { compressPublicContent, serveWebFiles } from './server/fastDelivery.ts';
import { SEAL_DELAY_MS, sealPersisted } from './server/persistence.ts';
import { privateFiles } from './server/privateFiles.ts';
import { createQuickReportsRouter, createQuickReportStatusRouter } from './server/quickReports.ts';
import { createRateLimiter } from './server/rateLimit.ts';
import { createRelayRouter } from './server/relay.ts';
import { catchAsyncErrors, finalErrorHandler } from './server/requestErrors.ts';
import { purgeExpiredReunification } from './server/reunificationStore.ts';
import { tipRoutes } from './server/reunificationTips.ts';
import { registerA2ARoutes } from './server/routes/a2a.ts';
import { registerAiRoutes } from './server/routes/ai.ts';
import { registerCommunityRoutes } from './server/routes/community.ts';
import { registerDocumentFiles, registerSystemRoutes } from './server/routes/documents.ts';
import { registerDonationRoutes } from './server/routes/donations.ts';
import { registerEditorialRoutes } from './server/routes/editorial.ts';
import { registerFederatedRoutes } from './server/routes/federated.ts';
import { registerFeedRoutes } from './server/routes/feeds.ts';
import { registerGovernanceRoutes } from './server/routes/governance.ts';
import { registerInfrastructureRoutes } from './server/routes/infrastructure.ts';
import { registerHistoryRoute, registerIntakeRoutes } from './server/routes/intake.ts';
import { registerIntegrationTools } from './server/routes/integrations.ts';
import { registerIntelligenceRoutes, registerRssSources } from './server/routes/intelligence.ts';
import { registerMessageRoutes } from './server/routes/messages.ts';
import { registerOntologyRoutes } from './server/routes/ontology.ts';
import { registerOpenApiRoutes } from './server/routes/openapi.ts';
import { registerOpenDataRoutes } from './server/routes/openData.ts';
import { registerPaquidermusAppRoutes, registerPaquidermusSearchRoutes } from './server/routes/paquidermus.ts';
import { registerPortableRoutes } from './server/routes/portable.ts';
import { registerPrivacyRoutes } from './server/routes/privacy.ts';
import { registerPublicCenterRoutes } from './server/routes/publicCenters.ts';
import { registerReunificationRoutes } from './server/routes/reunification.ts';
import { registerSessionRoutes } from './server/routes/session.ts';
import { registerCenterQrRoute, registerRedirRoutes, registerShortLinkRoutes } from './server/routes/shortLinks.ts';
import { registerSourceRoutes } from './server/routes/sources.ts';
import { registerTimelineRoute } from './server/routes/timeline.ts';
import { registerUcanRoutes } from './server/routes/ucan.ts';
import { registerVolunteerRoutes } from './server/routes/volunteers.ts';
import { registerWeatherRoutes } from './server/routes/weather.ts';
import { robotsTxt, sitemapXml } from './server/seo.ts';
import { createWallRouter } from './server/wall.ts';
import { analyticsCsp } from './src/lib/analyticsId.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

catchAsyncErrors();
const app = express();
app.disable('x-powered-by');
// Solo se cree la IP que reenvía un proxy de la red privada (Caddy, Docker). Si alguien llega directo,
// no puede inventar X-Forwarded-For para saltarse los límites. TRUST_PROXY permite sumar otros rangos.
app.set('trust proxy', process.env.TRUST_PROXY?.trim() || 'loopback, linklocal, uniquelocal');

// El lector de fotos ejecuta WebAssembly. El permiso va solo en su archivo: la página y el resto siguen sin él.
const PHOTO_READER = /^\/assets\/worker\.min-[\w-]+\.js$/;

// Defensive HTTP security headers
app.use((req: Request, res: Response, next: NextFunction) => {
  const isProd = process.env.NODE_ENV === 'production';
  // Solo en desarrollo: Vite inserta scripts en la página para recargar los cambios.
  const scriptSrc = isProd ? "'self'" : "'self' 'unsafe-inline' 'unsafe-eval'";
  const connectSrc = isProd ? "'self'" : "'self' ws: wss:";
  const analytics = analyticsCsp();
  const wasm = PHOTO_READER.test(req.path) ? " 'wasm-unsafe-eval'" : '';

  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      `script-src ${scriptSrc}${wasm}${analytics.script}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      `img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org${analytics.img}`,
      "font-src 'self' data: https://fonts.gstatic.com",
      "worker-src 'self' blob:",
      `connect-src ${connectSrc}${analytics.connect}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join('; ')
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'geolocation=(self), camera=(), microphone=(), payment=(), usb=()'
  );
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  if (req.secure || req.get('x-forwarded-proto') === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/api/')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (req.method !== 'GET') {
      res.setHeader('Cache-Control', 'no-store, private');
    }
  }

  next();
});

app.use('/api/v1/quick-reports/status', createQuickReportStatusRouter(createRateLimiter('quick_report_status', 30, 60_000)));
app.use(compressPublicContent());

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(robotsTxt());
});

app.get('/sitemap.xml', (_req, res) => {
  res.type('application/xml').send(sitemapXml());
});

app.use('/api/v2/reunification/tips', express.json({ limit: '2kb' }));

// Allow larger JSON payloads strictly for Phase 2 photos and journalist verification attachments
app.use('/api/v2/reunification', express.json({ limit: '4mb' }));
app.use('/api/v1/factcheck', express.json({ limit: '6mb' }));
app.use('/api/v1/quick-reports', express.json({ limit: '6mb' }));
app.use('/api/v1/muro', express.json({ limit: '6mb' }));
app.use('/api/v1/relevo', express.json({ limit: '8kb' }));
app.use(express.json({ limit: '256kb' }));

// Handle malformed JSON payloads cleanly without leaking stack traces
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (_req.path.startsWith('/api/v2/reunification/tips') && (err as { status?: number })?.status === 413) {
    res.status(413).json({ error: 'El aviso debe contener solo los datos mínimos del formulario.' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Carga JSON inválida o malformada.' });
    return;
  }
  next(err);
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timezone: 'America/Guayaquil' });
});

app.use('/api/ai', createRateLimiter('ai', 15, 60_000));
app.use('/api/v2/reunification', (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  purgeExpiredReunification();
  next();
});

app.use('/api/v2/reunification/ai-match', createRateLimiter('phase2_ai', 10, 60_000));
app.use('/api/v2/reunification/analyze-photo', createRateLimiter('phase2_photo', 10, 60_000));
app.use('/api/v2/reunification/cases', createRateLimiter('phase2_cases', 30, 60_000));
app.use('/api/public/lopdp/arco-requests', createRateLimiter('arco', 6, 60_000));
app.use('/api/public/validate-ecuador-id', createRateLimiter('idcheck', 20, 60_000));
app.use('/api/integrations/paquidermus/sync', createRateLimiter('pq_sync', 6, 60_000));
app.use('/api/integrations/paquidermus/search', createRateLimiter('pq_search', 30, 60_000));
app.use('/api/v1/donations', createRateLimiter('donations', 40, 60_000));
app.use('/api/v1/emergencies', createRateLimiter('emergencies', 40, 60_000));
app.use('/api/v1/factcheck', createRateLimiter('factcheck', 30, 60_000));
app.use('/api/v1/factcheck/analyze', createRateLimiter('factcheck_ai', 10, 60_000));
app.use('/api/v1/intelligence/feeds', createRateLimiter('intel_feeds', 20, 60_000));
app.use('/api/v1/extract/clean', createRateLimiter('fast_extract', 20, 60_000));
app.use('/api/v1/search/semantic', createRateLimiter('semantic_search', 40, 60_000));
app.use('/api/v1/auth/curator-session', createRateLimiter('curator_login', 10, 60_000));
app.use('/api', createRateLimiter('api_general', 120, 60_000));
app.post('/api/v2/reunification/tips', createRateLimiter('private_tips', 10, 60_000));
app.use('/api/v2/reunification/tips', tipRoutes());

// El rol sale de la sesión verificada, nunca de lo que diga el navegador
app.use('/api', trustServerRole);
installRouteGuards(app);

// Entrar con cuenta propia
app.use('/api/auth', createRateLimiter('sso', 60, 60_000), createSsoRouter());

// Pedidos de ayuda y reportes con fotos: canal privado, separado de la cola pública de intake
// Entregas y mensajes con fotos: nada sale sin que el equipo lo apruebe
app.use('/api', createCentersRouter());
app.use('/api/v1/muro', createWallRouter(createRateLimiter('muro', 10, 60_000)));
app.use('/api/v1/quick-reports', createQuickReportsRouter(createRateLimiter('quick_reports', 20, 60_000)));
// Pedidos cifrados que trae otra persona desde una zona sin señal
app.use('/api/v1/relevo', createRelayRouter(createRateLimiter('relevo', 40, 60_000)));

// El orden importa: la primera ruta que coincide es la que responde.
registerOpenApiRoutes(app);
registerPublicCenterRoutes(app);
registerPrivacyRoutes(app);
registerAiRoutes(app);
registerIntegrationTools(app);
registerShortLinkRoutes(app);
registerSourceRoutes(app);
registerCenterQrRoute(app);
registerPaquidermusSearchRoutes(app);
registerDonationRoutes(app);
registerRssSources(app);
registerEditorialRoutes(app);
registerIntelligenceRoutes(app);
registerCommunityRoutes(app);
registerFeedRoutes(app);
registerVolunteerRoutes(app);
registerOpenDataRoutes(app);
registerGovernanceRoutes(app);
registerInfrastructureRoutes(app);
registerMessageRoutes(app);
registerPortableRoutes(app, __dirname);
registerReunificationRoutes(app);
registerDocumentFiles(app, __dirname);
registerTimelineRoute(app);
registerPaquidermusAppRoutes(app);
registerA2ARoutes(app);
registerSystemRoutes(app, __dirname);
registerHistoryRoute(app);
registerWeatherRoutes(app);
registerIntakeRoutes(app);
registerSessionRoutes(app);
registerOntologyRoutes(app);
registerUcanRoutes(app);
registerRedirRoutes(app);
registerFederatedRoutes(app, __dirname);

// Cualquier ruta de API que no exista responde JSON 404, nunca la portada.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada.' });
});

app.use(finalErrorHandler);

// ---------------------------------------------------------------------------
// Dev (Vite middleware) vs Prod (dist/)
// ---------------------------------------------------------------------------
function resolveServerPort(): number {
  const portFlagIdx = process.argv.findIndex((arg) => arg === '--port' || arg.startsWith('--port='));
  if (portFlagIdx !== -1) {
    const arg = process.argv[portFlagIdx];
    const raw = arg.includes('=') ? arg.split('=')[1] : process.argv[portFlagIdx + 1];
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      return parsed;
    }
  }

  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT) || 3000;

  if (
    process.env.NODE_ENV !== 'production' &&
    nginxPort > 0 &&
    envPort === nginxPort
  ) {
    return defaultAppPort;
  }

  return Number.isInteger(envPort) && envPort > 0 ? envPort : defaultAppPort;
}

async function startServer() {
  const port = resolveServerPort();

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(serveWebFiles(distDir));
    app.get('*', (_req, res) => {
      res.status(404);
      res.setHeader('X-Robots-Tag', 'noindex, follow');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else if (process.env.NODE_ENV === 'test') {
    app.get('*', (_req, res) => {
      res.status(404).json({ error: 'Ruta no encontrada en modo prueba API.' });
    });
  } else {
    const hmrEnabled = process.env.DISABLE_HMR !== 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled,
        ws: hmrEnabled ? undefined : false,
      },
      appType: 'spa',
    });
    if (!hmrEnabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed?.code) {
            next();
            return;
          }
          const patched = transformed.code
            .replaceAll(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR disabled: skip WebSocket connection */'
            )
            .replaceAll(
              'await wsTransport.connect(handlers);',
              '/* HMR disabled */'
            )
            .replaceAll(
              'wsTransport.send(data);',
              '/* HMR disabled */'
            );
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(patched);
        } catch {
          next();
        }
      });
    }
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
    if (!encryptionEnabled) {
      console.error('[cifrado] Falta LOPDP_HMAC_KEY: los pedidos de ayuda se guardan SIN cifrar. Genera una con: openssl rand -hex 32');
      return;
    }
    // Se espera a que la versión nueva quede en firme: la anterior no sabe leer lo cifrado.
    setTimeout(() => {
      const stores = sealPersisted();
      if (stores > 0) console.log(`[cifrado] ${stores} almacenes quedaron cifrados.`);
      privateFiles.sealExisting().then(
        (n) => n > 0 && console.log(`[cifrado] ${n} archivos antiguos quedaron cifrados.`),
        (err: Error) => console.error('[cifrado]', err.message),
      );
    }, SEAL_DELAY_MS).unref();
  });
}

startServer();
