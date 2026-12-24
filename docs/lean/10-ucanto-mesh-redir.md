# 10. Capacidades Offline/Mesh (Ed25519 `ucan1`) y `redir.page`

Arquitectura ligera sin dependencias pesadas para validar identidades, lotes, mascotas, permisos Fase 2 y enlaces cortos Fase 1 con mala señal o en redes mesh.

## 1. Tokens `ucan1` (modelo `storacha/ucanto`)
- Implementación nativa con `node:crypto` Ed25519 y `did:key:z...` (multicodec `0xed01`).
- Formato compacto (~280–450 bytes): `ucan1.<payload_base64url>.<firma_base64url>`.
- **Capacidades (`can`)**: `identity/verify`, `package/track`, `pet/validate`, `person/verify_phase2`, `access/curate`, `access/read`, `mesh/sync`, `*`.
- **Atenuación obligatoria**: al delegar (`prf`), el hijo solo puede tener un subconjunto de `can`/`with`, expirar antes o igual que el padre, y su `iss` debe coincidir con el `aud` del padre.
- **Revocación offline (CRL)**: cada token lleva un nonce `nnc`. Revocarlo invalida el token y cualquier delegación descendiente.

## 2. Sincronización Mesh (offline → online)
- `GET /api/v1/ucan/mesh-bundle`: exporta paquete `ayudaec-mesh-bundle/v1` firmado con Ed25519 (`bundle_sha256` + `bundle_sig`).
- `POST /api/v1/ucan/mesh-sync`: verifica integridad y firma, fusionando revocaciones y resúmenes de forma idempotente (sin duplicados).
- Ideal para compartir por LAN, Bluetooth/Wi-Fi Direct, copia-pega o sincronización diferida.

## 3. Dominio propio y QR con `redir.page` (SOLO Fase 1)
- Variables en servidor (`.env`):
  - `REDIR_API_URL="https://redir.page/api"`
  - `REDIR_API_KEY=""`
  - `REDIR_BRANDED_DOMAIN="qr.ayudaecuador.online"`
- Registro DNS: crear `CNAME` `qr` → `cname.redir.page`.
- Sin `REDIR_API_KEY`, el sistema opera en modo local (`local_fallback`) con `/r/:code` y generación QR SVG offline (`qrcode`).

## 4. Aislamiento Fase 2 (LOPDP)
- Personas desaparecidas y mascotas **nunca** se envían a `redir.page` ni a RSS o `.lnd` públicos.
- La ruta `POST /api/v1/redir/custom-link` bloquea con `HTTP 403` cualquier destino relacionado con Fase 2.
- Para casos protegidos se usan únicamente tokens locales `ucan1` opacos (sin nombres, fotos, correos ni teléfonos) verificables offline por QR.

## 5. Qué se conserva al reiniciar

- La lista de revocaciones y el resumen de cada permiso emitido se guardan en `ucan_mesh.json`, dentro de `PERSISTENCE_DIR`. Un token revocado sigue revocado al reiniciar, y lo delegado desde él tampoco vale.
- Del permiso se guarda el nonce, los `did:key` públicos, el `can`/`with`, la vigencia y la huella SHA-256 del token. **No se guardan tokens enteros, semillas ni la clave del nodo**, que sale de `RECEIPT_SIGNING_KEY`.
- Los permisos de Fase 2 se guardan con la etiqueta «Registro protegido Fase 2 (sin datos personales)». En las demás etiquetas y en el motivo de una revocación, los correos quedan como `[correo]` y los números de 9 cifras o más (cédulas, RUC, teléfonos), como `[número]`.
- Con `LOPDP_HMAC_KEY` el archivo se guarda cifrado, como el resto de los almacenes; sin ella, en claro, igual que los demás.
- Si no se puede escribir en disco, emitir, revocar o sincronizar responde **503**. Al emitir no se entrega ningún token. La revocación y lo sincronizado rigen de inmediato, pero hay que repetirlos para que se mantengan al reiniciar.
- Lo que no se reconoce en el archivo se aparta en `ucan_mesh.descartados-<huella>.json` antes de volver a guardar.
- Si restauras una copia de seguridad, vuelven a valer los tokens vigentes que se revocaron después de esa copia: revócalos de nuevo.
