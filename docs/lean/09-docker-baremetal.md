# 09 — Producción agnóstica con Docker (baremetal o VPS)

Si no usas Easypanel, puedes desplegar la misma pila con los archivos de la raíz:

- `Dockerfile`: imagen multi-etapa Node 22 Alpine, usuario no root `node`, empaqueta `server.ts` a `dist/server.mjs` y verifica `/api/v1/health`. Crea `/var/lib/ayudaecuador/data` para la persistencia local.
- `docker-compose.yml`: levanta `backend` (3000) con volumen `ayudaecuador_data` en `/var/lib/ayudaecuador/data`, `instatic` (3001) con volumen `/app/storage` y perfil opcional `proxy` con Caddy HTTPS automático.
- `Caddyfile.example` — configuración base de proxy inverso.
- El servidor ya comprime la web y las listas públicas (`server/fastDelivery.ts`), así que llegan ligeras aunque el proxy no comprima.

## Comprobar la imagen local

- La imagen usa `bun.lock` al instalar dependencias y ejecuta Node en producción. Copia el servidor a `/app/server.mjs`, junto al directorio público `/app/dist`.
- Ejecuta `sh tests/docker-smoke.sh` desde la raíz para construir y probar un contenedor sin publicar puertos. Comprueba la portada, el JavaScript, el manifiesto, la API y los documentos. El contenedor se elimina al terminar.
- Docker y Compose comprueban tanto la portada como la API.
- Para conservar las instantáneas al reemplazar el contenedor, monta un volumen en `PERSISTENCE_DIR` o, si la variable está vacía, en `/app/.data`. El usuario `node` debe tener permiso de escritura. La construcción excluye las instantáneas locales.

## Arranque mínimo

```bash
cp .env.example .env
docker compose up -d --build
```

Con proxy TLS automático:

```bash
docker compose --profile proxy up -d --build
```

## Puertos cerrados a la red

Con `BIND_ADDRESS=127.0.0.1` en `.env`, los puertos 3000 y 3001 solo responden dentro del servidor. Así nadie entra por `http://IP:3000`, sin HTTPS y sin pasar por el proxy. Docker abre sus puertos aunque el cortafuegos (`ufw`) los tenga cerrados, por eso conviene fijarlo aquí.

- Úsalo si Caddy o Nginx están en el mismo equipo. `.env.example` ya lo trae.
- Déjalo vacío si el proxy está en otro equipo, o si entras por IP y puerto.
- **Si tu servidor ya funcionaba**, nada cambia hasta que agregues la línea. Después corre `docker compose up -d` y comprueba que la web abra por su dominio.

## Salud y datos abiertos

- `GET /api/v1/health` (usado por `HEALTHCHECK` de Docker).
- `GET /api/v1/public/centers.lnd` y `/api/v1/public/offline-pack.lnd` (perfil `lnd-1.1`, hashes SHA-256 completos de 64 hex, IDs sin `/`).
- Sin telemetría de terceros ni datos de ejemplo.

## Persistencia y respaldos

La app guarda donaciones, reportes ciudadanos, emergencias, vías, verificaciones, enlaces cortos, fuentes, voluntarios, gobernanza, mensajería, operaciones federadas, ontología, fuentes RSS, apps y claves de Paquidermus y Fase 2 en snapshots JSON dentro de `PERSISTENCE_DIR`. En Docker Compose la ruta es `/var/lib/ayudaecuador/data` y está montada en el volumen `ayudaecuador_data`.

- No uses `docker compose down -v` en producción: borra el volumen y con él los datos.
- Las fotos y los pedidos de ayuda van aparte, en `UPLOADS_DIR` (volumen `private_uploads`). Respalda las dos carpetas con regularidad:

  ```bash
  umask 077
  docker exec ayudaecuador-backend tar czf - -C / var/lib/ayudaecuador/data app/data/uploads > "ayudaecuador-$(date +%F).tgz"
  tar tzf "ayudaecuador-$(date +%F).tgz" | head   # comprueba que no esté vacía
  ```

- Si usas `PRIVATE_FILES_BACKEND=s3`, las fotos y los pedidos ya no están en `UPLOADS_DIR`: respalda también el bucket ([Archivos privados en S3](../ARCHIVOS_EN_S3.md)).
- La copia tiene datos personales: guárdala en otro equipo y en privado. Guarda aparte `LOPDP_HMAC_KEY` y `PHASE2_CONTACT_KEY`; sin ellas, lo cifrado no se puede leer.
- Define `LOPDP_HMAC_KEY`, `RECEIPT_SIGNING_KEY` y `PHASE2_CONTACT_KEY` estables antes de activar la persistencia en producción. Si faltan, los contactos cifrados y las firmas de recibos no sobreviven a un reinicio.
- El backend está pensado para una sola instancia o réplica mientras use snapshots completos. No compartas `PERSISTENCE_DIR` entre procesos.
