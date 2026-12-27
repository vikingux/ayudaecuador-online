/**
 * Copia los archivos privados (UPLOADS_DIR) al bucket de PRIVATE_FILES_S3_*.
 * Sin --copiar solo dice qué haría. Los pasos están en docs/ARCHIVOS_EN_S3.md.
 */
import 'dotenv/config';
import path from 'node:path';
import { copyToS3 } from '../server/copyToS3.ts';
import { s3OptionsFromEnv } from '../server/s3Storage.ts';

try {
  const write = process.argv.includes('--copiar');
  const root = path.resolve(process.env.UPLOADS_DIR?.trim() || 'data/uploads');
  const r = await copyToS3(root, s3OptionsFromEnv(), write);
  console.log(`Origen: ${root}`);
  console.log(write ? `Copiados y comprobados: ${r.copied.length}` : `Por copiar: ${r.pending.length} (simulación: agrega --copiar)`);
  console.log(`Ya estaban iguales: ${r.same.length}`);
  for (const key of r.different) console.error(`DISTINTO, no lo toqué: ${key}`);
  for (const key of r.onlyInBucket) console.error(`SOLO EN EL BUCKET, no lo toqué: ${key}`);
  for (const { key, reason } of r.failed) console.error(`FALLÓ ${key}: ${reason}`);
  if (r.different.length || r.onlyInBucket.length || r.failed.length) {
    console.error('Revisa lo anterior antes de activar S3.');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`No se pudo copiar: ${(err as Error).message}`);
  process.exitCode = 1;
}
