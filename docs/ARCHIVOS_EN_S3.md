# Archivos privados en S3

Los pedidos de ayuda, las fotos, el muro y las solicitudes de derechos se guardan en disco (`UPLOADS_DIR`). Con `PRIVATE_FILES_BACKEND=s3` van a un bucket compatible con S3: Garage, MinIO o AWS.

El resto de los datos sigue en `PERSISTENCE_DIR`. Esto no permite usar dos servidores a la vez.

## Antes de activarlo

- El bucket debe ser privado y la credencial, solo para ese bucket.
- `LOPDP_HMAC_KEY` debe estar definida. Sin ella, los archivos llegan al bucket sin cifrar.
- El bucket necesita su propio respaldo: el de `UPLOADS_DIR` deja de incluir lo nuevo.

## Pasar del disco al bucket

1. Define las variables `PRIVATE_FILES_S3_*` y deja `PRIVATE_FILES_BACKEND=disk`.
2. Mira qué se copiaría. No escribe nada:

   ```bash
   node copiar-a-s3.mjs            # dentro del contenedor
   node scripts/copiar-a-s3.ts     # desde el código
   ```

3. **Detén la aplicación.** Si sigue recibiendo pedidos, los que lleguen después de la copia quedan solo en disco.
4. Copia con la misma imagen, las mismas variables y el mismo volumen, agregando `--copiar`. Con Docker Compose:

   ```bash
   docker compose stop backend
   docker compose run --rm --no-deps backend node copiar-a-s3.mjs --copiar
   ```

5. Si termina sin avisos, cambia `PRIVATE_FILES_BACKEND` a `s3` e inicia la aplicación.
6. Abre el panel y comprueba que estén los pedidos y sus fotos. No borres la carpeta del disco hasta entonces.

La copia no descifra, no borra y no reemplaza nada. Compara cada archivo con el original y se puede repetir. Termina con error si algo falló, si un archivo es distinto en los dos sitios o si el bucket tiene archivos que no están en disco: revísalos antes de seguir. Uno que sobra puede ser un pedido que ya se borró y volvería a aparecer.

## Volver al disco

Cambiar la variable a `disk` no trae de vuelta lo guardado en el bucket. Con la aplicación detenida, copia primero el contenido de `PRIVATE_FILES_S3_PREFIX` a `UPLOADS_DIR` con una herramienta de S3. Los archivos son los mismos y no hay que descifrarlos.
