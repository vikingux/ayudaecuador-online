import assert from 'node:assert/strict';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { Servidor } from './e2e/soporte/servidor.ts';

test('al reiniciar, una respuesta de otro servidor en el mismo puerto no confirma el arranque', async (t) => {
  const app = new Servidor();
  const otro = createServer((_req, res) => res.end('ok'));
  const anterior = process.env.E2E_APP_DIR;
  t.after(async () => {
    if (anterior === undefined) delete process.env.E2E_APP_DIR;
    else process.env.E2E_APP_DIR = anterior;
    otro.close();
    await app.borrar();
  });
  process.env.E2E_APP_DIR = app.dir;
  writeFileSync(path.join(app.dir, 'server.mjs'), `
    import { createServer } from 'node:http';
    const port = Number(process.env.PORT);
    createServer((_req, res) => res.end('ok')).listen(port, '127.0.0.1', () => {
      console.log('Server listening on http://0.0.0.0:' + port);
    });
  `);

  await app.iniciar();
  await app.detener();
  otro.listen(Number(new URL(app.url).port), '127.0.0.1');
  await once(otro, 'listening');
  await assert.rejects(app.reiniciar(), /EADDRINUSE/);
});
