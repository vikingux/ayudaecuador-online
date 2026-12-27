/**
 * Archivos privados en un bucket compatible con S3 (Garage, MinIO, AWS).
 *
 * El cifrado ocurre antes de enviar, igual que en disco: un objeto del bucket es
 * byte a byte el archivo que se habría escrito, y se puede copiar sin descifrarlo.
 * Se activa con PRIVATE_FILES_BACKEND=s3 (docs/ARCHIVOS_EN_S3.md).
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { needsSealing, seal, unseal } from './atRest.ts';
import { assertKey, oneAtATime, SEALED_FOLDERS, type PrivateFiles } from './privateFiles.ts';

export interface S3Options {
  bucket: string;
  client: S3Client;
  prefix?: string;
}

const isMissing = (err: unknown) => ['NoSuchKey', 'NotFound'].includes((err as Error).name);

/** Los bytes tal como están en el bucket, sin descifrar. Las claves son las mismas que en disco. */
export function createBucket({ bucket: Bucket, client, prefix = '' }: S3Options) {
  const root = prefix.replace(/^\/+|\/+$/g, '');
  const base = root && `${root}/`;
  const at = (key: string) => {
    assertKey(key);
    return { Bucket, Key: base + key };
  };
  return {
    async read(key: string): Promise<Buffer | null> {
      try {
        const { Body } = await client.send(new GetObjectCommand(at(key)));
        if (!Body) throw new Error(`El bucket respondió sin contenido: ${key}`);
        return Buffer.from(await Body.transformToByteArray());
      } catch (err) {
        if (isMissing(err)) return null;
        throw err;
      }
    },
    async write(key: string, body: Buffer): Promise<void> {
      await client.send(new PutObjectCommand({ ...at(key), Body: body }));
    },
    async delete(key: string): Promise<void> {
      await client.send(new DeleteObjectCommand(at(key)));
    },
    async size(key: string): Promise<number> {
      try {
        return (await client.send(new HeadObjectCommand(at(key)))).ContentLength ?? 0;
      } catch (err) {
        if (isMissing(err)) return 0;
        throw err;
      }
    },
    /** Todo lo que hay bajo esa carpeta, también en subcarpetas. Sin carpeta, todo. */
    async all(folder?: string): Promise<{ key: string; size: number }[]> {
      const Prefix = folder ? `${at(folder).Key}/` : base;
      const found: { key: string; size: number }[] = [];
      let ContinuationToken: string | undefined;
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }));
        for (const { Key = '', Size = 0 } of page.Contents ?? []) {
          if (Key.startsWith(Prefix)) found.push({ key: Key.slice(base.length), size: Size });
        }
        ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (ContinuationToken);
      return found;
    },
  };
}

export function createS3PrivateFiles(options: S3Options): PrivateFiles {
  const bucket = createBucket(options);
  const alone = oneAtATime();
  const maxBytes = (Number(process.env.UPLOADS_MAX_MB) || 2000) * 1024 * 1024;

  // Saber cuánto ocupa exige listar todo: se hace una vez y luego se lleva la cuenta.
  // Un fallo no se recuerda: la próxima vez se vuelve a medir.
  let used: Promise<number> | null = null;
  const remember = (next: Promise<number>) => {
    used = next;
    next.catch(() => { if (used === next) used = null; });
    return next;
  };
  const usage = () => used ?? remember(bucket.all().then((items) => items.reduce((n, item) => n + item.size, 0)));
  const track = (delta: number) => { if (used) remember(used.then((n) => Math.max(0, n + delta))); };

  const write = async (key: string, plain: Buffer) => {
    const body = seal(key, plain);
    const before = await bucket.size(key);
    await bucket.write(key, body);
    track(body.length - before);
  };

  const files: PrivateFiles = {
    async hasRoom(bytes, share = 1) {
      return (await usage()) + bytes <= maxBytes * share;
    },
    async put(key, body) {
      await alone(key, () => write(key, body));
    },
    async get(key) {
      const raw = await bucket.read(key);
      return raw && unseal(key, raw);
    },
    async list(prefix) {
      // Solo ese nivel, como una carpeta en disco.
      return (await bucket.all(prefix)).map((item) => item.key)
        .filter((key) => key.length > prefix.length + 1 && !key.slice(prefix.length + 1).includes('/'));
    },
    async remove(key) {
      await alone(key, async () => {
        const before = await bucket.size(key);
        await bucket.delete(key);
        track(-before);
      });
    },
    async sealExisting() {
      let changed = 0;
      for (const folder of SEALED_FOLDERS) {
        for (const key of await files.list(folder)) {
          await alone(key, async () => {
            const raw = await bucket.read(key);
            if (!raw || !needsSealing(raw)) return;
            await write(key, unseal(key, raw));
            changed += 1;
          }).catch((err: Error) => console.error('[cifrado]', err.message));
        }
      }
      return changed;
    },
  };
  return files;
}

export function s3OptionsFromEnv(env: NodeJS.ProcessEnv = process.env): S3Options {
  const read = (name: string) => env[`PRIVATE_FILES_S3_${name}`]?.trim() ?? '';
  const need = (name: string) => {
    const value = read(name);
    if (!value) throw new Error(`Falta PRIVATE_FILES_S3_${name}.`);
    return value;
  };
  return {
    bucket: need('BUCKET'),
    prefix: read('PREFIX'),
    client: new S3Client({
      endpoint: need('ENDPOINT'),
      region: read('REGION') || 'garage',
      // Garage y MinIO sirven por ruta, no por subdominio.
      forcePathStyle: true,
      credentials: { accessKeyId: need('ACCESS_KEY'), secretAccessKey: need('SECRET_KEY') },
      // Sin tope, un bucket que no contesta dejaría esperando a quien pide ayuda.
      requestHandler: { connectionTimeout: 3000, requestTimeout: 10_000, throwOnRequestTimeout: true },
      // Las sumas que el SDK añade por su cuenta no las entienden todos los servidores compatibles.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    }),
  };
}
