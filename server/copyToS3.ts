import fs from 'node:fs/promises';
import path from 'node:path';
import { assertKey } from './privateFiles.ts';
import { createBucket, type S3Options } from './s3Storage.ts';

export interface CopyResult {
  copied: string[];
  /** Ya estaban en el bucket con los mismos bytes. */
  same: string[];
  /** En simulación: lo que se copiaría. */
  pending: string[];
  /** Están en los dos sitios con contenido distinto. No se tocan. */
  different: string[];
  /** Solo están en el bucket. No se tocan. */
  onlyInBucket: string[];
  failed: { key: string; reason: string }[];
}

/** Copia los archivos privados del disco al bucket sin descifrarlos. Nunca borra ni reemplaza nada. */
export async function copyToS3(root: string, options: S3Options, write: boolean): Promise<CopyResult> {
  const bucket = createBucket(options);
  const result: CopyResult = { copied: [], same: [], pending: [], different: [], onlyInBucket: [], failed: [] };
  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
  const keys = entries.filter((e) => !e.isDirectory() && !e.name.endsWith('.tmp'))
    .map((e) => path.relative(root, path.join(e.parentPath, e.name)).replaceAll(path.sep, '/')).sort();
  const inBucket = new Set((await bucket.all()).map((item) => item.key));

  for (const key of keys) {
    try {
      assertKey(key);
      const local = await fs.readFile(path.join(root, key));
      if (inBucket.has(key)) {
        result[(await bucket.read(key))?.equals(local) ? 'same' : 'different'].push(key);
      } else if (!write) {
        result.pending.push(key);
      } else {
        await bucket.write(key, local);
        if (!(await bucket.read(key))?.equals(local)) throw new Error('lo guardado no coincide con el original');
        result.copied.push(key);
      }
    } catch (err) {
      result.failed.push({ key, reason: (err as Error).message });
    }
  }
  const onDisk = new Set(keys);
  result.onlyInBucket = [...inBucket].filter((key) => !onDisk.has(key));
  return result;
}
