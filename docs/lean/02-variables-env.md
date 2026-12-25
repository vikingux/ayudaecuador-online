# 02 — Variables de entorno (ENV)

Ningún secreto va en Git ni en el código. Copia `.env.example` a `.env` local o decláralas en Easypanel / plataforma de despliegue.

## Core

- `PORT` (opcional, servidor): puerto HTTP de Express (`3000`).
- `BIND_ADDRESS` (opcional, solo Docker Compose): con `127.0.0.1` los puertos solo responden dentro del servidor. Vacía: abiertos a la red.
- `NODE_ENV` (recomendada, servidor): `production` sirve `dist/` estático.
- `APP_URL` (recomendada, servidor): dominio público usado en QR, A2A Card y feeds.
- `DISABLE_HMR` (opcional, servidor): `true` desactiva WebSocket de hot reload detrás de proxies.

## IA

- `GEMINI_API_KEY` (opcional, servidor): triaje asistido; nunca auto-aprueba reportes.

## Seguridad y recibos

- `LOPDP_HMAC_KEY` (recomendada, servidor): 64 hex chars (`openssl rand -hex 32`). Cifra pedidos de ayuda, fotos y solicitudes de derechos; sin ella se guardan en claro. Guarda una copia.
- `LOPDP_HMAC_KEY_ANTERIOR` (opcional, servidor): clave anterior, solo al cambiar `LOPDP_HMAC_KEY`.
- `RELAY_PRIVATE_KEY` (opcional, servidor): `openssl rand -hex 32`, 32 caracteres como mínimo. Activa el relevo: abre los pedidos de ayuda que otra persona trae cifrados en un QR desde una zona sin señal. El teléfono guarda solo la llave pública, que sale de `GET /api/v1/relevo`. Sin ella, la función no aparece.
- `RELAY_PRIVATE_KEY_ANTERIOR` (opcional, servidor): clave anterior, solo al cambiar `RELAY_PRIVATE_KEY`. Déjala al menos 7 días.
- `RECEIPT_SIGNING_KEY` (recomendada, servidor): firma recibos encadenados de voluntarios.
- `LOPDP_DPO_EMAIL` (opcional, servidor): contacto institucional para solicitudes ARCO+.
- `CURATOR_TOKENS` (recomendada, servidor): hashes SHA-256 de tokens de curación (`rol:hash`). Roles: `super_admin`, `coordinator`, `official_media`, `field_reporter`, `center_admin`. Ninguna ruta autoriza con el `actor_role` del cliente; sin esta variable solo funcionan los envíos públicos.
- `SESSION_SECRET` (recomendada, servidor): firma la cookie HttpOnly de sesión. Sin ella, cada reinicio cierra todas las sesiones.
- `AUTHENTIK_ISSUER_URL`, `AUTHENTIK_CLIENT_ID`, `AUTHENTIK_CLIENT_SECRET`, `AUTHENTIK_REDIRECT_URI` (opcionales, servidor): entrada al panel con usuario y contraseña. Sin ellas solo se entra con `CURATOR_TOKENS`.

## Paquidermus, QR e Instatic

- `PAQUIDERMUS_BASE_URL`, `PAQUIDERMUS_NAMESPACE`, `PAQUIDERMUS_MCP_URL`, `PAQUIDERMUS_MCP_TOKEN`, `PAQUIDERMUS_READ_TOKEN`.
- `REDIR_API_URL`, `REDIR_API_KEY` (solo Fase 1, nunca Fase 2).
- `INSTATIC_PUBLIC_URL`, `INSTATIC_PORT` (`3001`), `INSTATIC_STORAGE_PATH` (`/app/storage`).

## Persistencia local

- `PERSISTENCE_DIR` (opcional, servidor): directorio de instantáneas JSON atómicas para donaciones, reportes ciudadanos, editorial, vías, enlaces cortos, fuentes, voluntarios, gobernanza, mensajería, operaciones federadas, ontología, fuentes RSS, apps y claves de Paquidermus y Fase 2. Por defecto `.data` en el directorio de trabajo. Usa una ruta privada, fuera de `public_html`, escribible por el proceso Node.
- `PERSISTENCE_DISABLED` (opcional, servidor): `1` desactiva la persistencia y deja los almacenes solo en memoria.

Los archivos se escriben con permisos `0600` y se reemplazan con rename atómico (temporal + rename). Si una instantánea está dañada se renombra a `.corrupt-<timestamp>` y el servidor arranca con los datos base. Si solo algunos registros de `paquidermus_apps` no se reconocen, se ignoran y se guarda una copia en `paquidermus_apps.descartados-<huella>.json`.

Con `LOPDP_HMAC_KEY` las instantáneas también se cifran (AES-256-GCM). Empieza 10 minutos después del arranque (`SEAL_DELAY_MS`), porque una versión anterior de la app no sabe leerlas y así se puede volver atrás si un despliegue falla. **Pasado ese tiempo, volver a una versión anterior a este cambio deja los datos ilegibles para ella.** Si la clave no corresponde, el archivo se aparta como `.otra-clave-<timestamp>` y no se pierde: pon la clave correcta (o la anterior en `LOPDP_HMAC_KEY_ANTERIOR`), detén la app, devuélvele su nombre y arranca. Guarda una copia de la clave fuera del servidor: sin ella no hay forma de leer los datos.

Las pruebas solo activan la persistencia si pasan `PERSISTENCE_DIR`.

Consulta el catálogo vivo en `GET /api/v1/meta/env`.
