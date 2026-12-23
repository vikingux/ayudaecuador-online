/**
 * Backend S3 para archivos privados (Garage, MinIO, AWS S3).
 *
 * Mismo formato en reposo que el backend de disco: el cifrado ocurre antes de
 * llegar aquí, así que un objeto en el bucket es byte a byte igual al archivo
 * que se habría escrito en disco. Eso permite migrar en ambos sentidos sin
 * resellar nada y sin tocar la clave LOPDP_HMAC_KEY.
 *
 * Se activa con PRIVATE_FILES_BACKEND=s3. Sin esa variable no se importa este
 * módulo, de modo que quien no use S3 no paga ninguna dependencia.
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { PrivateFiles } from './privateFiles.ts';
import { seal, unseal } from './atRest.ts';

interface S3Options {
  bucket: string;
  client: S3Client;
  prefix?: string;
}

export function createS3PrivateFiles(options: S3Options): PrivateFiles {
  const { bucket, client } = options;
  /** Prefijo opcional: deja espacio a otros usos del mismo bucket. */
  const prefix = (options.prefix ?? '').replace(/^\/+|\/+$/g, '');
  const keyOf = (key: string) => (prefix === '' ? key : `${prefix}/${key}`);

  const maxBytes = (Number(process.env.UPLOADS_MAX_MB) || 2000) * 1024 * 1024;

  // S3 no tiene un "cuánto ocupa" barato: se calcula listando, y se cachea.
  let used: Promise<number> | null = null;
  const measure = async (): Promise<number> => {
    let total = 0;
    let token: string | undefined;
    do {
      const page = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix === '' ? undefined : `${prefix}/`,
          ContinuationToken: token,
        }),
      );
      for (const item of page.Contents ?? []) total += item.Size ?? 0;
      token = page.IsTruncated === true ? page.NextContinuationToken : undefined;
    } while (token !== undefined);
    return total;
  };
  const usage = () => (used ??= measure());
  const track = (delta: number) => {
    used = usage().then((n) => Math.max(0, n + delta));
  };
  /** null cuando el objeto no existe: es el caso normal, no un fallo. */
  const sizeOf = async (key: string): Promise<number> => {
    try {
      const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: keyOf(key) }));
      return head.ContentLength ?? 0;
    } catch (err) {
      const name = (err as { name?: string }).name;
      if (name === 'NotFound' || name === 'NoSuchKey') return 0;
      throw err;
    }
  };

  const files: PrivateFiles = {
    async hasRoom(bytes, share = 1) {
      return (await usage()) + bytes <= maxBytes * share;
    },
    async put(key, body) {
      const target = keyOf(key);
      const sealed = seal(key, body);
      const before = await sizeOf(key);
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: target, Body: sealed }));
      track(sealed.length - before);
    },
    async get(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: keyOf(key) }));
        const bytes = await res.Body?.transformToByteArray();
        if (bytes === undefined) return null;
        return unseal(key, Buffer.from(bytes));
      } catch (err) {
        const name = (err as { name?: string }).name;
        if (name === 'NoSuchKey' || name === 'NotFound') return null;
        throw err;
      }
    },
    async list(prefixKey) {
      const dir = `${keyOf(prefixKey).replace(/\/+$/, '')}/`;
      const names: string[] = [];
      let token: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket: bucket, Prefix: dir, ContinuationToken: token }),
        );
        for (const item of page.Contents ?? []) {
          const full = item.Key ?? '';
          if (!full.startsWith(dir)) continue;
          const rest = full.slice(dir.length);
          // Solo el nivel actual, como hacía readdir: nada de nietos.
          if (rest === '' || rest.includes('/') || rest.endsWith('.tmp')) continue;
          names.push(`${prefixKey}/${rest}`);
        }
        token = page.IsTruncated === true ? page.NextContinuationToken : undefined;
      } while (token !== undefined);
      return names;
    },
    async remove(key) {
      const before = await sizeOf(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: keyOf(key) }));
      track(-before);
    },
    async sealExisting() {
      // En S3 el contenido ya viaja sellado: put() sella al escribir. Los objetos
      // antiguos sin sellar se re-escriben aquí leyéndolos en claro.
      let changed = 0;
      for (const folder of ['reports', 'photos', 'wall', 'wall-photos', 'derechos']) {
        for (const key of await files.list(folder)) {
          try {
            const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: keyOf(key) }));
            const bytes = await res.Body?.transformToByteArray();
            if (bytes === undefined) continue;
            const raw = Buffer.from(bytes);
            // Si ya está sellado con la clave vigente, unseal no puede decirlo:
            // se comprueba la cabecera mágica directamente.
            const sealedAlready = raw.length >= 40 && raw.subarray(0, 4).toString() === 'AYC1';
            if (sealedAlready) continue;
            await files.put(key, unseal(key, raw));
            changed += 1;
          } catch (err) {
            console.error('[cifrado]', (err as Error).message);
          }
        }
      }
      return changed;
    },
  };
  return files;
}

/** Lee la configuración del entorno. Devuelve null si falta algo obligatorio. */
export function s3OptionsFromEnv(): S3Options | null {
  const bucket = process.env.PRIVATE_FILES_S3_BUCKET?.trim();
  const endpoint = process.env.PRIVATE_FILES_S3_ENDPOINT?.trim();
  const accessKeyId = process.env.PRIVATE_FILES_S3_ACCESS_KEY?.trim();
  const secretAccessKey = process.env.PRIVATE_FILES_S3_SECRET_KEY?.trim();
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;

  return {
    bucket,
    prefix: process.env.PRIVATE_FILES_S3_PREFIX?.trim() || undefined,
    client: new S3Client({
      endpoint,
      region: process.env.PRIVATE_FILES_S3_REGION?.trim() || 'garage',
      // Garage y MinIO sirven por ruta, no por subdominio.
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }),
  };
}
