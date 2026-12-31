import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const WINDOWS = process.platform === 'win32';
const CARPETAS = ['docs', 'public', 'portable'];
const ENTRYPOINTS = {
  vite: path.join(ROOT, 'node_modules/vite/bin/vite.js'),
  esbuild: path.join(ROOT, 'node_modules/esbuild/bin/esbuild'),
} as const;

/**
 * Compila la web y el servidor como en Docker, en una carpeta temporal que se borra al terminar.
 * Está dentro del repo (e ignorada por Git) para que el servidor encuentre node_modules.
 */
export default function compilar() {
  const base = path.join(ROOT, '.e2e');
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'app-'));
  const borrar = () => {
    // En Windows se quitan primero los enlaces: borrar la carpeta entera podría entrar en ellos y vaciar docs o public.
    if (WINDOWS) for (const name of CARPETAS) if (fs.existsSync(path.join(dir, name))) fs.unlinkSync(path.join(dir, name));
    fs.rmSync(dir, { recursive: true, force: true });
  };
  try {
    const env = { ...process.env, NODE_ENV: 'production' };
    const run = (name: keyof typeof ENTRYPOINTS, args: string[]) =>
      execFileSync(process.execPath, [ENTRYPOINTS[name], ...args], {
        cwd: ROOT,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    run('vite', ['build', '--outDir', path.join(dir, 'dist'), '--logLevel', 'error']);
    run('esbuild', ['server.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${path.join(dir, 'server.mjs')}`]);
    if (WINDOWS) {
      for (const name of CARPETAS) fs.symlinkSync(path.join(ROOT, name), path.join(dir, name), 'junction');
      fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(dir, 'LICENSE'));
    } else {
      for (const name of [...CARPETAS, 'LICENSE']) fs.symlinkSync(path.join(ROOT, name), path.join(dir, name));
    }
  } catch (error) {
    borrar();
    const { stderr } = error as { stderr?: Buffer };
    throw new Error(`No se pudo compilar la app para las pruebas:\n${stderr?.toString() || (error as Error).message}`);
  }
  process.env.E2E_APP_DIR = dir;
  return borrar;
}
