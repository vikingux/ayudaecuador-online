import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getFreePort, sha256Hex } from '../../helpers.ts';
import { CLIENTE } from './authentik.ts';

export const ROLES = ['super_admin', 'coordinator', 'official_media', 'field_reporter', 'center_admin'] as const;
export type Rol = (typeof ROLES)[number];
/** Credenciales inventadas: solo existen en el servidor de la prueba. */
export const credencial = (rol: Rol) => `credencial-inventada-${rol}`;

export interface Respuesta { status: number; body: any; texto: string }

/** Un servidor de verdad, con carpetas temporales y sin salida a internet. */
export class Servidor {
  readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-e2e-'));
  url = '';
  salida = '';
  private child?: ChildProcess;
  private port = 0;

  constructor(readonly extra: { issuer?: string; entorno?: Record<string, string> } = {}) {}

  async iniciar() {
    // Entre elegir un puerto libre y usarlo, otra prueba puede ocuparlo: en el primer arranque se elige otro.
    for (let intento = 1; ; intento++) {
      const nuevo = !this.port;
      this.port ||= await getFreePort();
      try {
        return await this.arrancar();
      } catch (error) {
        if (!nuevo || intento === 5 || !this.salida.includes('EADDRINUSE')) throw error;
        this.port = 0;
        this.salida = '';
      }
    }
  }

  private async arrancar() {
    const app = process.env.E2E_APP_DIR!;
    this.url = `http://127.0.0.1:${this.port}`;
    const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(import.meta.dirname, 'sin-internet.mjs')).href, 'server.mjs'], {
      cwd: app,
      // Nada del entorno de esta PC: ni claves ni direcciones reales.
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        PORT: String(this.port),
        PERSISTENCE_DIR: path.join(this.dir, 'datos'),
        UPLOADS_DIR: path.join(this.dir, 'privado'),
        SESSION_SECRET: 'secreto-inventado-para-las-pruebas-e2e',
        LOPDP_HMAC_KEY: 'a'.repeat(64),
        RELAY_PRIVATE_KEY: 'llave-inventada-de-relevo-para-pruebas',
        SEAL_DELAY_MS: '0',
        CURATOR_TOKENS: ROLES.map((rol) => `${rol}:${sha256Hex(credencial(rol))}`).join(','),
        ...(this.extra.issuer && {
          AUTHENTIK_ISSUER_URL: this.extra.issuer,
          AUTHENTIK_CLIENT_ID: CLIENTE.id,
          AUTHENTIK_CLIENT_SECRET: CLIENTE.secreto,
          AUTHENTIK_REDIRECT_URI: `${this.url}/api/auth/callback`,
        }),
        ...this.extra.entorno,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    const cerrado = new Promise<void>((resolve) => child.once('close', () => resolve()));
    let salidaArranque = '';
    child.stdout!.on('data', (chunk) => { salidaArranque += chunk; this.salida += chunk; });
    child.stderr!.on('data', (chunk) => { this.salida += chunk; });
    const escuchando = `Server listening on http://0.0.0.0:${this.port}\n`;
    const limite = Date.now() + 20_000;
    while (Date.now() < limite) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      if (salidaArranque.includes(escuchando)
        && await fetch(`${this.url}/api/v1/health`).then((r) => r.ok, () => false)
        && child.exitCode === null && child.signalCode === null) return;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    await this.detener();
    await cerrado;
    throw new Error(`El servidor de la prueba no arrancó:\n${this.salida}`);
  }

  async detener() {
    const child = this.child;
    this.child = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const cerrado = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    const forzar = setTimeout(() => child.kill('SIGKILL'), 3_000);
    await cerrado;
    clearTimeout(forzar);
  }

  /** Mismo puerto y mismas carpetas: lo que ve la gente cuando el servidor se reinicia. */
  async reiniciar() {
    await this.detener();
    await this.iniciar();
  }

  async borrar() {
    await this.detener();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  /** Llama a la API como un rol, o sin sesión si no se indica. */
  async api(metodo: string, ruta: string, { rol, body, headers }: { rol?: Rol; body?: unknown; headers?: Record<string, string> } = {}): Promise<Respuesta> {
    const res = await fetch(this.url + ruta, {
      method: metodo,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(rol && { Authorization: `Bearer ${credencial(rol)}` }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const texto = await res.text();
    let json: any = null;
    try { json = JSON.parse(texto); } catch { /* no todo es JSON */ }
    return { status: res.status, body: json, texto };
  }
}
