import fs from 'node:fs/promises';
import path from 'node:path';
import { needsSealing, seal, unseal, UnreadableFileError } from './atRest.ts';
import { withoutMetadata } from './photoMetadata.ts';

/** Archivos privados en disco, cifrados si hay clave: traen teléfonos y fotos de personas afectadas. */
export interface PrivateFiles {
  put(key: string, body: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  list(prefix: string): Promise<string[]>;
  remove(key: string): Promise<void>;
  /** ¿Caben estos bytes sin pasar de esa parte del tope (UPLOADS_MAX_MB)? */
  hasRoom(bytes: number, share?: number): Promise<boolean>;
  /** Cifra lo que versiones anteriores guardaron en claro. Devuelve cuántos archivos cambió. */
  sealExisting(): Promise<number>;
}

/** Todo lo que se vuelve a cifrar al arrancar. Si falta una carpeta, al quitar la clave anterior deja de leerse. */
export const SEALED_FOLDERS = ['reports', 'photos', 'wall', 'wall-photos', 'derechos', 'erased'];

export function assertKey(key: string): void {
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(key) || key.includes('..')) {
    throw new Error('Clave de almacenamiento inválida.');
  }
}

/** Un archivo a la vez: cifrar lo antiguo no debe revivir algo que se está borrando. */
export function oneAtATime() {
  const busy = new Map<string, Promise<unknown>>();
  return <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const run = (busy.get(key) ?? Promise.resolve()).then(task, task);
    const done = run.catch(() => undefined).finally(() => { if (busy.get(key) === done) busy.delete(key); });
    busy.set(key, done);
    return run;
  };
}

/**
 * Backend por defecto: disco. Con PRIVATE_FILES_BACKEND=s3 y las variables
 * PRIVATE_FILES_S3_* completas, las mismas operaciones van al bucket. El
 * cifrado es idéntico en ambos casos, así que los objetos son intercambiables.
 */
export function pickBackend(env: NodeJS.ProcessEnv = process.env): PrivateFiles {
  const chosen = env.PRIVATE_FILES_BACKEND?.trim() || 'disk';
  if (chosen === 'disk') return createPrivateFiles();
  // Mejor no arrancar (y seguir con la versión anterior) que perder pedidos o guardarlos donde nadie los busca.
  if (chosen !== 's3') throw new Error(`PRIVATE_FILES_BACKEND solo admite "disk" o "s3".`);
  const missing = ['BUCKET', 'ENDPOINT', 'ACCESS_KEY', 'SECRET_KEY']
    .map((name) => `PRIVATE_FILES_S3_${name}`).filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`PRIVATE_FILES_BACKEND=s3 necesita ${missing.join(', ')}.`);

  // Import perezoso: quien usa disco no carga el SDK de AWS.
  let backend: Promise<PrivateFiles> | null = null;
  const ready = () => (backend ??= import('./s3Storage.ts').then((m) => m.createS3PrivateFiles(m.s3OptionsFromEnv(env))));
  return {
    async put(key, body) { return (await ready()).put(key, body); },
    async get(key) { return (await ready()).get(key); },
    async list(prefix) { return (await ready()).list(prefix); },
    async remove(key) { return (await ready()).remove(key); },
    async hasRoom(bytes, share) { return (await ready()).hasRoom(bytes, share); },
    async sealExisting() { return (await ready()).sealExisting(); },
  };
}

export function createPrivateFiles(root = path.resolve(process.env.UPLOADS_DIR?.trim() || 'data/uploads')): PrivateFiles {
  const resolve = (key: string) => {
    assertKey(key);
    return path.join(root, key);
  };
  const maxBytes = (Number(process.env.UPLOADS_MAX_MB) || 2000) * 1024 * 1024;
  let used: Promise<number> | null = null;
  const measure = async (dir: string): Promise<number> => {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    const sizes = await Promise.all(entries.map(async (e) => {
      const full = path.join(dir, e.name);
      return e.isDirectory() ? measure(full) : fs.stat(full).then((s) => s.size, () => 0);
    }));
    return sizes.reduce((a, b) => a + b, 0);
  };
  const usage = () => (used ??= measure(root));
  const track = (delta: number) => {
    used = usage().then((n) => Math.max(0, n + delta));
  };
  const alone = oneAtATime();
  const write = async (key: string, plain: Buffer) => {
    const file = resolve(key);
    const body = seal(key, plain);
    await usage();
    const before = await fs.stat(file).then((s) => s.size, () => 0);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, body, { mode: 0o600 });
    await fs.rename(tmp, file);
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
      try {
        return unseal(key, await fs.readFile(resolve(key)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
      }
    },
    async list(prefix) {
      try {
        const names = await fs.readdir(resolve(prefix));
        return names.filter((n) => !n.endsWith('.tmp')).map((n) => `${prefix}/${n}`);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw err;
      }
    },
    async remove(key) {
      const file = resolve(key);
      await alone(key, async () => {
        await usage();
        const before = await fs.stat(file).then((s) => s.size, () => 0);
        await fs.rm(file, { force: true });
        track(-before);
      });
    },
    async sealExisting() {
      let changed = 0;
      for (const folder of SEALED_FOLDERS) {
        for (const key of await files.list(folder)) {
          await alone(key, async () => {
            const raw = await fs.readFile(resolve(key)).catch(() => null);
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

/** Una sola instancia: pedidos, fotos y muro comparten carpeta y tope. */
export const privateFiles = pickBackend();

const MAX_PHOTO_BYTES = 1_300_000;

/** El tipo se decide por los bytes, no por lo que declare el cliente. */
function sniffImage(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export function decodePhoto(raw: unknown): { body: Buffer; type: string } | { error: string } {
  const match = typeof raw === 'string' ? /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(raw) : null;
  const body = match ? Buffer.from(match[1], 'base64') : null;
  const type = body ? sniffImage(body) : null;
  if (!body || !type) return { error: 'Una de las fotos no es una imagen válida.' };
  if (body.length > MAX_PHOTO_BYTES) return { error: 'Una de las fotos pesa demasiado.' };
  const clean = withoutMetadata(body, type);
  return clean ? { body: clean, type } : { error: 'Una de las fotos está dañada. Vuelve a tomarla o elige otra.' };
}

/** Lee un registro. Si está dañado o cifrado con otra clave, lanza UnreadableFileError: se salta ese, no todos. */
export async function readRecord<T>(key: string): Promise<T | null> {
  const body = await privateFiles.get(key);
  if (!body) return null;
  try {
    return JSON.parse(body.toString('utf8')) as T;
  } catch {
    throw new UnreadableFileError(`${key} está dañado.`);
  }
}
