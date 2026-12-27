# Guía de Integración, Extensiones e Ingesta Multi-Plataforma — ayudaecuador.online

> **Licencia:** [MITNC-1.0](https://github.com/the-shop/mitnc) · **Aporte de:** [entusideas.com](https://entusideas.com) · **Cumplimiento:** LOPDP Ecuador (`lopdp-ec-2026.1`)

Esta guía documenta cómo conectar **ayudaecuador.online** con plataformas externas, crear nuevos adaptadores de ingesta (redes sociales, mensajería, ERP, GIS, alertas oficiales CAP-XML y servidores MCP) y mantener intactas las garantías de seguridad (**anti-SSRF**, **RBAC**, **cero PII pública**).

> **Buena parte de esta guía describe la versión PHP de `cpanel_deploy/`** (Laravel, MariaDB, Redis, APCu, tareas `artisan`). La app en línea usa Node.js y archivos JSON. Antes de integrar, comprueba que la ruta exista en `GET /api/v1/openapi.json` y pruébala: la app en línea todavía no envía webhooks ni notificaciones por su cuenta.

---

## 1. Mapa de Conectores y Protocolos Nativos

| Plataforma / Canal | Dirección | Protocolo / Endpoint | Seguridad y Control | Uso Táctico en Emergencia |
| :--- | :--- | :--- | :--- | :--- |
| **n8n / Make / Zapier / Slack** | Salida (Push) | Webhooks `POST` | Firma `X-AyudaEC-Signature: t=...,v1=HMAC-SHA256` + `UrlGuard` HTTPS | Alertar a transportistas o bodegas cuando nace una necesidad `critica` o cambia `operational_status` |
| **Google Sheets / Excel / ERP** | Entrada (Pull/Push) | `POST /api/v1/center/needs/bulk` | Token Bearer opaco (`aec_live_...`, hash `SHA-256`) + scope `needs:write` | Sincronización masiva de inventarios y déficit desde hojas de cálculo institucionales |
| **QGIS / ArcGIS / Google My Maps** | Salida (Pull) | `GET /api/v1/public/centers.geojson` | Público sin PII · Centros `verified`, o `needs_confirmation` si venció su confirmación · Caché APCu/Redis 45s | Capas GIS para Salas de Situación, COE Cantonales y logística territorial |
| **Paquidermus Index MCP / Agentes** | Bidireccional | `GET /api/v1/public/centers.lnd` + `POST /api/admin/integrations/paquidermus/sync` | Bloques LANDDY `.lnd` con hash `h:12chars` + *Memory Defense* | Búsqueda híbrida RRF y citas verificables (`ok` / `stale`) sin sobrecargar cPanel |
| **SRI Ecuador (MCP externo)** | Consulta | `POST /api/admin/centers/{id}/verify-sri` | Validación previa Módulo 10/11 + DNS anti-SSRF + Bearer token | Confirmar estado tributario y razón social de RUC/Cédula antes de aprobar |
| **Redes Sociales y Feeds RSS** | Ingesta | `POST /api/public/citizen-reports` + `php artisan ayuda:poll-rss` | `UrlGuard` (solo HTTPS público), `LIBXML_NONET`, cola `pending_review` | Capturar links de X, Facebook, TikTok, Telegram, Instagram o RSS oficiales |
| **WhatsApp / Radio / Telegram** | Ingesta Asistida | `POST /api/center/ai/extract-needs` | Rol `coordinator`/`center_admin` + Gemini JSON Schema estricto | Convertir notas de voz/texto de campo en inventario estructurado en segundos |
| **OpenAPI 3.1 + Agent Playbook** | Descubrimiento | `GET /api/v1/openapi.json` + `GET /api/v1/agent-playbook.json` | Solo metadatos públicos de contrato | Autodescubrimiento de herramientas para Postman, Swagger, MCP y agentes IA |

---

## 2. Reglas de Seguridad Obligatorias para Toda Nueva Conexión

Cualquier extensión, webhook o conector nuevo que se agregue al repositorio **DEBE** pasar las 5 barreras de defensa:

1. **Zero-SSRF (`UrlGuard`):**
   - Toda URL externa aportada por usuarios, feeds RSS, webhooks o conectores MCP debe validarse sintácticamente (solo `https://`, puerto estándar `443`, sin credenciales embebidas) y resolverse por DNS (`dns_get_record` / `dns.lookup`) rechazando `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` (metadata cloud) y rangos IPv6 reservados.
   - En peticiones salientes (`curl` / `Http::` / `fetch`), deshabilitar redirecciones automáticas (`redirect: 'manual'`).
2. **Aislamiento de PII (LOPDP Ecuador):**
   - Los endpoints públicos (`/api/public/*`, `.geojson`, `.lnd`) **jamás** exponen `ruc_or_id`, `representative_email`, `representative_phone`, `ip_hash` ni documentos de `private_docs`.
   - Toda ingesta que reciba datos de contacto debe exigir `lopdp_consent_accepted = true`, cifrar PII con `encrypted` (AES-256) y resumir IPs con `HMAC-SHA256` (`LOPDP_HMAC_KEY`).
3. **Human-in-the-Loop para Estado Verificado:**
   - Ningún conector externo ni agente IA puede cambiar directamente `centers.verification_status = 'verified'` o `citizen_reports.verification_status = 'verified_published'`. Solo `super_admin` (centros) u `official_media` dentro de su `media_tier` (reportes/boletines) ejecutan la aprobación final con registro en `audit_logs`.
4. **Invalidación Atómica de Caché:**
   - Toda mutación en `centers`, `center_needs`, `official_bulletins` o `citizen_reports` debe invocar `PublicCacheInvalidator::bumpCentersVersion()` para sincronizar APCu L1 + Redis L2 inmediatamente.
5. **Protección de Recursos en cPanel:**
   - Tareas periódicas de ingesta deben ejecutarse vía CLI (`routes/console.php` / cron cada 5 min) con lock exclusivo en Redis (`Cache::lock(...)`) y presupuesto máximo de tiempo (<= 20 s) para no agotar los *Entry Processes*.

---

## 3. Cómo Construir un Nuevo Adaptador de Ingesta (Ej. CAP-XML / SNGR / IGEPN / INAMHI)

Para incorporar una nueva fuente externa en `ayuda_app/app/Services/Integrations/` (por ejemplo, alertas en protocolo **OASIS CAP v1.2** del SNGR, sismos IGEPN o alertas meteorológicas INAMHI):

### Paso 1: Crear el Cliente con `UrlGuard`
```php
// ayuda_app/app/Services/Integrations/CapAlertIngestor.php
$guard = app(UrlGuard::class)->assertPublicHttpsUrl($feedUrl);
if (! $guard['valid']) {
    throw new \RuntimeException('URL rechazada por política anti-SSRF: ' . $guard['reason']);
}
```
### Paso 2: Parseo Seguro Sin Red Externa
- Para XML/RSS/CAP-XML usar siempre `LIBXML_NONET | LIBXML_NOCDATA` y prohibir entidades externas (`XXE`).
- Para JSON limitar tamaño máximo de respuesta (`<= 512 KB`) y timeout (`<= 6s`).

### Paso 3: Normalización hacia `citizen_reports` o `official_bulletins`
- Si la fuente pertenece a una institución acreditada en `rss_sources` (`trust_tier = oficial_nacional | oficial_provincial | oficial_cantonal`), registrar en `citizen_reports` con `verification_status = 'pending_review'` o asociar al `official_media` de esa capa.
- Nunca sobreescribir necesidades creadas manualmente por `center_admin` o `coordinator` sin registrar `audit_logs`.

### Paso 4: Exponer Contrato & Probar en PHPUnit
- Registrar la ruta en `routes/api.php` con middleware `role:...` o `partner.token:<scope>` y `throttle:...`.
- Añadir prueba unitaria en `tests/Unit/` validando rechazo SSRF, permiso RBAC y sanitización LOPDP.

---

## 4. Receta Rápida de Verificación Webhook HMAC-SHA256 (Node.js / n8n / Python)

Cada entrega en `webhook_deliveries` firma `${timestamp}.${rawBody}` con tu secreto `whsec_...`:

```ts
import crypto from 'node:crypto';

export function verifyAyudaEcSignature(rawBody: string, headerSig: string, secret: string): boolean {
  const parts = Object.fromEntries(headerSig.split(',').map((p) => p.split('=')));
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > 300) return false; // Ventana 5 min anti-replay

  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(parts.v1 || '', 'hex'));
}
```

---

## 5. Variables de Entorno Clave para Extensiones

| Variable | Dónde se usa | Descripción |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Express + Laravel `AiController` | Clave Gemini server-side (nunca en cliente) |
| `SRI_MCP_URL` / `SRI_MCP_TOKEN` | Backend validación RUC/Cédula | Servidor MCP externo para consulta en vivo al SRI |
| `PAQUIDERMUS_BASE_URL` / `PAQUIDERMUS_NAMESPACE` / `PAQUIDERMUS_MCP_URL` / `PAQUIDERMUS_MCP_TOKEN` / `PAQUIDERMUS_READ_TOKEN` | Express + Laravel `PaquidermusMcpClient` | Instancia self-hosted `index.ayudaecuador.online` (`v0.5.1`, `PUT /ingest/{ns}/centers.lnd`, `POST /mcp/{ns}` JSON-RPC). **Solo Fase 1** |
| `REDIR_API_URL` / `REDIR_API_KEY` | Backend `RedirPageClient.php` + Express | Instancia `redir.page` por API Key Bearer (**solo Fase 1**) |
| `REDIR_OAUTH_ACCESS_TOKEN` | Backend `RedirPageClient.php` + Express | Alternativa: `access_token` de 1 año obtenido vía OAuth |
| `REDIR_OAUTH_CLIENT_ID` / `REDIR_OAUTH_CLIENT_SECRET` / `REDIR_OAUTH_REDIRECT_URI` | `RedirOAuthController.php` (`super_admin`) | Flujo OAuth Authorization Code (`/oauth/authorize` → `POST /api/oauth/token`) |
| `REDIR_QR_LOGO_URL` | Backend `RedirPageClient.php` + Express | URL HTTPS pública opcional de logo PNG/JPG para incrustar en QR |
| `LOPDP_HMAC_KEY` | Express / Laravel auditoría | Clave secreta 64 hex (`openssl rand -hex 32`) para digests IP |
| `LOPDP_DPO_EMAIL` | Política pública LOPDP | Correo oficial de privacidad (`info@ayudaecuador.online`) |

---

## 6. Integración `redir.page` — API Oficial QR y OAuth Authorization Code

- **Servicio Laravel:** `ayuda_app/app/Services/Integrations/RedirPageClient.php` (`curl` nativo PHP 8.4, timeout 5s, `CURLOPT_FOLLOWLOCATION = false`, validación `UrlGuard`).
- **Controlador OAuth (`super_admin`):** `ayuda_app/app/Http/Controllers/Api/Integrations/RedirOAuthController.php`:
  1. `GET /api/admin/integrations/redir/oauth/start` → genera `state` CSRF y redirige a `https://redir.page/oauth/authorize?clientid=...&redirect=...&state=...`.
  2. `GET /oauth/redir/callback` → valida `state` con `hash_equals`, hace `POST https://redir.page/api/oauth/token` con JSON `{ "code": "...", "secret": "..." }` y almacena el `access_token` (vigencia 1 año) cifrado con `Crypt::encryptString` en caché.
  3. `GET /api/admin/integrations/redir/status` → verifica salud vía `GET /api/account` sin exponer tokens.
- **Endpoints QR alineados a la documentación real de `redir.page`:**
  - `POST /api/qr/add` (`type: "link"`, `data`, `background: "rgb(255,255,255)"`, `foreground: "rgb(15,23,42)"`, `logo?`, `name?`) → devuelve `{ error: 0, id, link }`.
  - `GET /api/qr/{id}` → devuelve `details` (`id`, `link`, `scans`, `name`, `date`) y `data` (`clicks`, `uniqueClicks`, `topCountries`, `topReferrers`, `topBrowsers`, `topOs`, `socialCount`).
  - `PUT /api/qr/{id}/update` → actualiza la URL destino/colores sin reimprimir el cartel.
  - `DELETE /api/qr/{id}/delete` → elimina el código QR.
  - `GET /api/qr?limit=&page=` → lista códigos QR paginados.
  - `GET /api/account` → valida el token Bearer actual.
- **Higiene de secretos:** nunca hardcodear ni versionar `API Key`, `Client Secret` ni `access_token`. Si alguno se compartió en chat o repositorio, rotarlo en `https://redir.page/developers` y guardarlo únicamente en `ayuda_app/.env` (`chmod 0600`) o en **Settings > Secrets**.
- **Aprobación de Centros (`super_admin`):** Al pasar `verification_status` a `verified`, se crea de forma resiliente el QR dinámico (`redir_link_id` = `id`, `short_url` = `link`, `qr_image_url` = `link`) sin bloquear el alta si `redir.page` no responde.
- **Panel de Centro (`center_admin` / `coordinator`):** `GET /api/center/qr-poster` devuelve el cartel QR imprimible y `GET /api/center/qr-analytics` entrega `scans`, `clicks`, `uniqueClicks`, `topCountries`, `topReferrers`, `topBrowsers`, `topOs` y `socialCount` cacheados 5–15 min.
- **Aislamiento obligatorio:** **Prohibido** usar `redir.page` o analíticas de enlaces para el módulo aislado de **Fase 2** (búsqueda/reunificación de personas y mascotas).

