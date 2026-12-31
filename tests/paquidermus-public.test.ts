import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePaquidermusPublicConfig } from '../server/paquidermusPublic.ts';

/** Guarda las variables que toca el resolver y las restaura al terminar. */
function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const prev: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    prev[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  }
}

test('la búsqueda pública usa su propio namespace y su token acotado', () => {
  withEnv(
    {
      PAQUIDERMUS_BASE_URL: 'https://index.ayudaecuador.online',
      PAQUIDERMUS_MCP_URL: 'https://index.ayudaecuador.online/mcp/ayudaecuador',
      PAQUIDERMUS_PUBLIC_NAMESPACE: undefined,
      PAQUIDERMUS_PUBLIC_MCP_URL: undefined,
      PAQUIDERMUS_PUBLIC_READ_TOKEN: 'pq_publico',
      PAQUIDERMUS_READ_TOKEN: 'pq_interno',
    },
    () => {
      const cfg = resolvePaquidermusPublicConfig();
      assert.ok(cfg, 'debería resolver con token y base configurados');
      assert.equal(cfg!.namespace, 'ayuda');
      assert.equal(cfg!.mcpUrl, 'https://index.ayudaecuador.online/mcp/ayuda');
      assert.equal(cfg!.readToken, 'pq_publico');
      // nunca el token interno: el público es de solo lectura y de otro namespace
      assert.notEqual(cfg!.readToken, 'pq_interno');
    }
  );
});

test('sin token público la búsqueda pública no se configura (no cae al interno)', () => {
  withEnv(
    {
      PAQUIDERMUS_BASE_URL: 'https://index.ayudaecuador.online',
      PAQUIDERMUS_PUBLIC_READ_TOKEN: undefined,
      PAQUIDERMUS_READ_TOKEN: 'pq_interno',
    },
    () => {
      assert.equal(resolvePaquidermusPublicConfig(), null);
    }
  );
});

test('un namespace público inválido no se acepta tal cual', () => {
  withEnv(
    {
      PAQUIDERMUS_BASE_URL: 'https://index.ayudaecuador.online',
      PAQUIDERMUS_PUBLIC_NAMESPACE: '../../etc/passwd',
      PAQUIDERMUS_PUBLIC_READ_TOKEN: 'pq_publico',
    },
    () => {
      const cfg = resolvePaquidermusPublicConfig();
      assert.ok(cfg);
      assert.equal(cfg!.namespace, 'ayuda');
    }
  );
});
