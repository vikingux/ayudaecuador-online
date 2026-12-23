# Mejoras propuestas para el backend

> Documento de análisis y propuesta. Solo documental: no cambia código, configuración ni CI.
> Complementa a [`AUDITORIA_SEGURIDAD.md`](./AUDITORIA_SEGURIDAD.md) (PR #42), que cubre los hallazgos de seguridad.

## Situación actual

El backend es un monolito Express en TypeScript:

- `server.ts` concentra ~7.000 líneas y **174 handlers** de rutas.
- Los datos viven en **almacenes en memoria** (`server/*Store.ts`) persistidos como snapshots JSON atómicos (`server/persistence.ts`), con cifrado opcional en reposo (`server/atRest.ts`).
- Existe un esquema SQL completo (`database/schema.sql`, MariaDB) que **el runtime no utiliza**: la fuente de verdad real son los archivos JSON.
- No hay base de datos externa, cola ni caché compartida; el rate limiting es un `Map` en memoria por proceso.
- El despliegue ya es variado y funciona: Docker/Caddy, Easypanel, cPanel (Laravel/Python) y baremetal.

Este diagnóstico no implica que el diseño actual esté mal: los archivos planos facilitan el despliegue en hosts pequeños y sin dependencias. Los puntos siguientes ordenan mejoras por retorno esperado.

## Mejoras propuestas (orden por impacto)

### 1. Persistencia con base de datos real

**Problema:** los snapshots JSON reescriben el archivo completo ante cada cambio, no permiten transacciones, consultas ni concurrencia entre réplicas, y hay riesgo de pérdida entre snapshots. El esquema SQL ya escrito (`database/schema.sql`, `database/schema_phase2_reunification.sql`) quedó sin conectar.

**Propuesta:** migrar los stores a SQLite (`better-sqlite3`, embebido, sin servidor) como primer paso, y mantener el esquema MariaDB existente como destino de una migración posterior si el volumen lo justifica. La migración puede ser incremental, store por store, con doble escritura temporal y verificación de paridad.

**Alternativa mínima:** si no se quiere una BD, al menos serializar las escrituras por store y añadir verificación de integridad al arrancar (huella SHA-256 de cada snapshot).

### 2. Dividir `server.ts` en routers por dominio

**Problema:** un solo archivo con 174 handlers dificulta revisión, pruebas y onboarding. Los stores ya están modularizados en `server/`; las rutas no.

**Propuesta:** extraer routers por dominio (`emergencies`, `donations`, `reunification`, `factcheck`, `muro`, `auth`, `lopdp`, etc.) siguiendo el patrón que ya usa `createSsoRouter()` y `createWallRouter()`. Sin cambio de comportamiento ni de URLs: solo reorganización.

### 3. Cerrar los hallazgos de seguridad pendientes

Ver [`AUDITORIA_SEGURIDAD.md`](./AUDITORIA_SEGURIDAD.md). Los tres de prioridad alta (fail-fast de claves de cifrado, sanitizadores SVG, CSP con `'unsafe-inline'`) son independientes de este documento y conviene resolverlos antes que cualquier reescritura.

### 4. Rate limiting y estado compartido al escalar

**Problema:** los buckets de rate limit viven en memoria por proceso; con varias réplicas cada una aplica su propio límite y se reinician al desplegar.

**Propuesta:** cuando exista más de una réplica, mover el contador a Redis o resolverlo en el proxy (Caddy `rate_limits`). Mientras sea una sola réplica, el comportamiento actual es aceptable.

### 5. Observabilidad mínima

**Propuesta:** registro estructurado (JSON por línea) con identificador de correlación por request, y un endpoint de salud más informativo (versión, estado de cifrado, conteo de stores). Hoy los errores se van a `console.error` sin estructura.

## ¿Reescribir el backend en Rust?

**Recomendación: no ahora.** Razonamiento:

1. **La carga es de E/S, no de CPU.** El tiempo del servidor se va en llamadas a Gemini, a Authentik (OIDC) y a escritura de archivos. Un runtime más rápido no acelera esas esperas.
2. **Costo y riesgo desproporcionados.** Sería reescribir ~15.000 líneas de servidor y sus ~40 archivos de prueba durante la vida activa de una plataforma de emergencias, con riesgo de regresión en flujos críticos (donativos, reunificación de personas, ARCO).
3. **El despliegue ya está resuelto** con Docker; un binario nativo no aporta lo suficiente para justificar el cambio.

## Vía intermedia: aporte externo con bibliotecas Rust (opcional)

Quien suscribe este documento mantiene un workspace privado de bibliotecas Rust reutilizables (**LiveCore**, de Live Developer) con componentes de almacenamiento verificado, idempotencia, notificaciones con outbox, auditoría y errores correlacionados. Ese workspace es privado y sus decisiones de adopción pertenecen a LiveCore; nada de lo siguiente compromete nada.

La idea es ofrecer un **aporte acotado y opcional** a este repositorio, sin reescribir el backend:

| Componente LiveCore (si se aceptara) | Subsistema de este repo | Integración propuesta |
|---|---|---|
| Almacenamiento con digest SHA-256 y prepare/publish/verify | `server/privateFiles.ts` y fotos del módulo de reunificación | Adaptador detrás de la interfaz actual, o bindings NAPI-RS |
| Idempotencia (huellas, reservas, reproducción) | Donaciones, recibos firmados, reclamos de reunificación | Middleware de idempotencia por clave del cliente |
| Notificaciones con outbox transaccional | Correo del DPO, solicitudes ARCO | Cola de salida con reintentos y conciliación |
| Auditoría y errores correlacionados | Operaciones del panel | Eventos de auditoría con correlación por request |

Cada componente sería:

1. **Opt-in:** el repositorio conserva sus políticas, datos y contratos; nada se impone.
2. **Piloto acotado:** un solo subsistema por vez, empezando por el de menor riesgo (p. ej. verificación de digest en subidas).
3. **Reversible:** detrás de un adaptador; si no gusta, se retira sin tocar el resto.
4. **Sujeto a revisión independiente:** la gobernanza de LiveCore exige revisión independiente antes de adoptar sus crates en productos, y este repositorio es ajeno a ese equipo.

## Siguientes pasos sugeridos (en este repo, sin Rust)

1. Cerrar los hallazgos de seguridad de prioridad alta (PR #42).
2. Extraer routers de `server.ts` por dominio (reorganización pura, sin cambio de comportamiento).
3. Prototipo de SQLite para un store de bajo riesgo (p. ej. `shortLinksStore`) como prueba de concepto de la migración.
4. Decidir sobre el aporte Rust solo después de los puntos 1–3, con un piloto concreto y revisable.