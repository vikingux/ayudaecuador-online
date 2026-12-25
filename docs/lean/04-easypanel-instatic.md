# 04 — Despliegue de Instatic en Easypanel

El archivo listo para copiar está en `/portable/easypanel-instatic/compose.yml`.

## Imagen y recursos

- Imagen: `ghcr.io/corebunch/instatic:1.0.0`, fijada también por su huella
- Puerto interno: `3001`
- Volumen persistente: `/app/storage`
- Healthcheck HTTP incluido sobre `http://127.0.0.1:3001/`

## Actualizar la versión

La versión está fija para que un cambio de Instatic no llegue solo al sitio. Para subirla:

1. Revisa los cambios en <https://github.com/corebunch/instatic/releases>.
2. Copia la huella (`Digest`) de la versión nueva: `docker buildx imagetools inspect ghcr.io/corebunch/instatic:VERSION`.
3. Cambia el número y la huella en `docker-compose.yml`, en `/portable/easypanel-instatic/compose.yml` y en `src/components/StackLicensesEnvHub.tsx`.
4. Respalda el volumen `instatic_storage` antes de desplegar.

## Nota operativa importante

Este entorno de desarrollo no tiene acceso a tu servidor privado de Easypanel ni puede iniciar sesión en él. Copia `compose.yml` en un servicio **Compose** de Easypanel, asigna el dominio raíz y apunta los enlaces de consulta hacia la API pública de este backend.

## Endpoints que alimentan el home

- `/api/public/centers` (centros verificados + contacto operativo público)
- `/api/v1/timeline` (eventos cronológicos UTC-5)
- `/api/v1/emergencies?only_active=true` (alertas oficiales)
- `/api/v1/infrastructure` (vías cerradas y puentes afectados)
- `/api/v1/public/offline-pack.lnd` (paquete verificable SHA-256)
