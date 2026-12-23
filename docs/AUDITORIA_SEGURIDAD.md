# Auditoría de seguridad — ayudaecuador.online

> Documento generado por revisión estática del repositorio (rama `main`, commit `b150f59`).
> Solo documental: no incluye cambios de código. Fecha de revisión: 2026-02.

## Alcance revisado

- Backend: `server.ts` (~7.000 líneas), `server/auth/` (`actor.ts`, `sso.ts`, `routeGuards.ts`), `server/atRest.ts`, `server/privateFiles.ts`, `server/persistence.ts`, `server/reunificationStore.ts`.
- Frontend: usos de `dangerouslySetInnerHTML` y sanitizadores SVG en `src/components/`.
- Despliegue: `docker-compose.yml`, `Caddyfile.example`, `.github/workflows/ci.yml`, `.gitignore`/`.dockerignore`, `scripts/subir-secretos.sh`.

## Fortalezas ya implementadas

- Cookies de sesión con `HttpOnly`, `SameSite=Lax` y `Secure` en producción; firma HMAC-SHA256 comparada con `timingSafeEqual`; expiración y revalidación del rol contra `CURATOR_TOKENS` (`server/auth/actor.ts`).
- SSO con Authentik: PKCE, `enableNonRepudiationChecks`, `allowInsecureRequests` solo para emisor `localhost`, rol derivado de grupos de Authentik y validación estricta del destino de retorno (`server/auth/sso.ts`).
- Rate limiting por ruta y por IP (24 limiters; el login de curadores a 10/min).
- `trust proxy` restringido por defecto a rangos privados (`loopback, linklocal, uniquelocal`), configurable con `TRUST_PROXY`.
- CSP propia con `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`; `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`; sin fuga de stack traces en errores JSON.
- Cero `exec`/`eval`/`child_process` en el código de la app; imágenes validadas con magic bytes (`validateSafeImageDataUrl` en `server/reunificationStore.ts`).
- CI con acciones pineadas por SHA-pinned, `permissions: contents: read`, `bun install --frozen-lockfile --ignore-scripts` y secretos viajando por archivo SSH, nunca como argumentos.
- `.gitignore`/`.dockerignore` excluyen `.env*`, datos y artefactos de despliegue; solo `.env.example` está versionado.

## Hallazgos

### 🔴 Prioridad alta

#### 1. El cifrado en reposo se desactiva en silencio si falta `LOPDP_HMAC_KEY`

- **Dónde:** `server/atRest.ts:20-26`, `server.ts:310-311`, `server.ts:7028`.
- **Qué pasa:** sin la variable de entorno, `encryptionEnabled = false` y pedidos/fotos/derechos ARCO se guardan **sin cifrar**; solo se emite un `console.warn` al arrancar. Además, la constante `LOPDP_HMAC_KEY` de `server.ts` cae a `crypto.randomBytes(32)` **generada por arranque**, así que los HMAC derivados (líneas ~4940 y ~5100, p. ej. tokens ARCO) quedan invalidados en cada reinicio y son incompatibles entre réplicas.
- **Riesgo:** datos personales de una plataforma de emergencia (Ley de Protección de Datos) expuestos en claro ante acceso al disco/volumen o backup sin cifrar; tokens HMAC rotos entre despliegues.
- **Recomendación:** en `NODE_ENV=production`, fallar el arranque (o al menos negarse a escribir datos sensibles) si falta `LOPDP_HMAC_KEY`, en vez de degradar en silencio. Documentar el arranque con clave ausente solo como modo de desarrollo explícito.

#### 2. Sanitizadores SVG caseros y bypasseables junto a `dangerouslySetInnerHTML`

- **Dónde:** `src/components/QrPosterModal.tsx:30`, `src/components/DonorPortalSection.tsx:65`, `src/components/SourceRepositoryHub.tsx:110`.
- **Qué pasa:** los tres sanitizadores hacen solo esto:

  ```ts
  svg.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '')
  ```

  Cubren únicamente `<script>` y atributos de evento con **comillas dobles**. Se evaden con eventos en comillas simples (`onerror='…'`), atributos sin comillas, `<svg><animate onbegin=…>`, `<img src=x onerror=…>`, `<foreignObject>`, `<use href=…>`, URIs `javascript:` en `href`, etc. El resultado se inyecta con `dangerouslySetInnerHTML`, donde la CSP no bloquea scripts inline (ver hallazgo 3).
- **Riesgo:** hoy el SVG lo genera el servidor (QR/código de barras), así que la exposición directa es baja; pero la segunda capa de defensa está rota y bastaría una regresión o un generador comprometido para obtener XSS almacenado/reflejado en el panel y el portal del donante.
- **Recomendación:** usar DOMPurify con `USE_PROFILES: { svg }`, o mejor eliminar `innerHTML`: renderizar el SVG como `<img src="data:image/svg+xml;base64,…">` a través de un sanitizer de servidor. Unificar las tres copias duplicadas del sanitizer en un solo módulo.

#### 3. CSP con `'unsafe-inline'` en `script-src` incluso en producción

- **Dónde:** `server.ts:322-325`.
- **Qué pasa:** el CSP de producción incluye `script-src 'self' 'unsafe-inline' …` (y en desarrollo además `'unsafe-eval'`). `'unsafe-inline'` anula la protección más importante de la CSP contra XSS, especialmente combinado con el hallazgo 2.
- **Riesgo:** cualquier vector de inyección de script inline queda permitido por la CSP.
- **Recomendación:** migrar a nonces o hashes por request (Vite lo soporta vía plugin/transform en build) y retirar `'unsafe-inline'`. De forma interim, `'unsafe-hashes'` con hashes explícitos de los scripts inline legítimos.

### 🟠 Prioridad media

#### 4. Puertos del contenedor publicados en todas las interfaces

- **Dónde:** `docker-compose.yml` (`ports: "${PORT:-3000}:3000"`, Instatic `${INSTATIC_PORT:-3001}:3001`).
- **Qué pasa:** si el host no tiene firewall, el backend y el sitio estático se alcanzan directamente, saltándose Caddy. En ese camino no se emite HSTS (solo se activa si `req.secure` o `x-forwarded-proto: https`, `server.ts:352`) y el tráfico va en claro.
- **Recomendación:** cuando Caddy corra en el mismo host, publicar con bind local: `127.0.0.1:${PORT:-3000}:3000` e igualmente para Instatic; dejar expuestos solo 80/443.

#### 5. Sin tokens anti-CSRF; mitigación solo por `SameSite=Lax`

- **Dónde:** `server/auth/actor.ts` (emisión de cookies), rutas de mutación del panel.
- **Qué pasa:** `Lax` bloquea POST cross-site, pero un subdominio comprometido o un XSS propio (hallazgos 2+3) puede ejecutar acciones autenticadas. No hay token CSRF ni cabecera obligatoria en mutaciones del panel.
- **Recomendación:** doble-submit token, o exigir una cabecera custom (ya existe `x-curator-token`) en todas las mutaciones autenticadas del panel.

#### 6. Rate limiting en memoria, por proceso y por IP

- **Dónde:** `server.ts:387-424` (`createRateLimiter`).
- **Qué pasa:** los buckets viven en un `Map` por proceso: se reinician al reiniciar el servidor y no se comparten entre réplicas. La IP es el único identificador (rotación de IPv6 lo evade). Rutas con límite ampliado de body (factcheck/quick-reports/muro: 6 MB × 30 req/min ≈ 180 MB/min por IP) generan presión de memoria bajo abuso.
- **Recomendación:** al escalar, mover el contador a un almacén compartido (Redis) o hacer rate limit en el proxy (Caddy `rate_limits`); añadir un límite global de bytes/cuerpos en vuelo.

#### 7. Hashes de `CURATOR_TOKENS` con SHA-256 simple y sin sal

- **Dónde:** `server/auth/actor.ts` (`resolveRoleFromToken`, `parseCuratorTokenBindings`).
- **Qué pasa:** los tokens se hashean con SHA-256 sin sal ni stretching. El límite de 10/min protege el camino online, pero si se filtrara el env con los hashes, tokens de baja entropía se crackean muy rápido offline (GPU).
- **Recomendación:** exigir entropía mínima de los tokens al parsearlos, o derivar con HMAC/argon2 antes de comparar.

#### 8. Imagen de terceros sin pinning en compose

- **Dónde:** `docker-compose.yml`: `ghcr.io/corebunch/instatic:latest`.
- **Qué pasa:** imagen externa con tag mutable; riesgo de supply chain, en contraste con el resto del stack pineado por SHA.
- **Recomendación:** fijar por digest (`@sha256:…`) y actualizar con PR revisado.

### 🟡 Prioridad baja / observaciones

9. **Documentos servidos públicamente por la app** (`DOCUMENTACION_COLABORADORES.md`, `ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md`, archivos `portable/` con allowlist): revisar periódicamente que no revelen datos operativos sensibles. El allowlist `CPANEL_PY_ALLOWLIST` está bien planteado.
10. **Comodines amplios en CSP:** `img-src` y `connect-src` incluyen `https://*.google.com`; restringir a los hosts concretos que usa el mapa/enrutamiento para reducir la superficie de exfiltración.
11. **`SESSION_SECRET` efímero** (`server/auth/actor.ts:104`): la clave aleatoria por arranque no es forgeable, pero invalida todas las sesiones al reiniciar. Es aceptable (y está documentado), pero conviene un warning visible en producción, no solo comentario.
12. **CI sin escaneo de dependencias:** añadir `npm audit` / `osv-scanner` / `trivy` al job `calidad` de `.github/workflows/ci.yml`. El `--ignore-scripts` ya está, que es lo más importante.
13. **HSTS sin `preload`:** valor opcional; verificar además que `TRUST_PROXY` esté bien configurado en el host real para que Caddy reenvíe `x-forwarded-proto` y la cabecera se emita.

## Resumen ejecutivo

| # | Hallazgo | Severidad | Archivo(s) |
|---|----------|-----------|------------|
| 1 | Cifrado en reposo se desactiva en silencio sin `LOPDP_HMAC_KEY` | Alta | `server/atRest.ts`, `server.ts:310` |
| 2 | Sanitizador SVG bypasseable + `dangerouslySetInnerHTML` | Alta | `QrPosterModal.tsx`, `DonorPortalSection.tsx`, `SourceRepositoryHub.tsx` |
| 3 | `'unsafe-inline'` en CSP de producción | Alta | `server.ts:322` |
| 4 | Puertos Docker expuestos sin bind local | Media | `docker-compose.yml` |
| 5 | Sin anti-CSRF (solo `SameSite=Lax`) | Media | `server/auth/actor.ts` |
| 6 | Rate limit en memoria, evadible/reiniciado | Media | `server.ts:387` |
| 7 | Hashes de tokens sin sal | Media | `server/auth/actor.ts` |
| 8 | Imagen `instatic:latest` sin pinning | Media | `docker-compose.yml` |

## Siguientes pasos sugeridos

1. Fail-fast de `LOPDP_HMAC_KEY` (y `SESSION_SECRET`) en producción — hallazgo 1.
2. Reemplazar los tres sanitizadores caseros por DOMPurify o eliminar `innerHTML` — hallazgo 2.
3. Bind local de puertos en `docker-compose.yml` — hallazgo 4 (cambio de una línea).
4. Nonces/hashes en CSP — hallazgo 3 (requiere tocar el build de Vite).
5. Escaneo de dependencias en CI — hallazgo 12.