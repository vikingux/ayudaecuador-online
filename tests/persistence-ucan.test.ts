import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  issueCapabilityToken, listIssuedSummaries, listRevocations, revokeCapability, verifyCapabilityToken,
} from '../server/ucanMeshStore.ts';

const lot = { resource_with: 'ayudaec:lot:PERSIST-1', ability_can: 'package/track' } as const;

/**
 * Se carga el almacén dos veces en el mismo proceso con un PERSISTENCE_DIR
 * distinto: la segunda carga es el "reinicio" (el módulo se vuelve a evaluar
 * y lee lo que la primera dejó en disco).
 */
async function cargarFresco(dataDir: string) {
  process.env.PERSISTENCE_DIR = dataDir;
  const url = `../server/ucanMeshStore.ts?reinicio=${Date.now()}-${Math.random()}`;
  return import(url);
}

describe('permisos sin conexión que sobreviven al reinicio', () => {
  it('una anulación sigue en pie después de reiniciar', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-ucan-'));

    const primera = await cargarFresco(dataDir);
    const { token } = primera.issueCapabilityToken(lot);
    primera.revokeCapability(token, 'prueba de reinicio', 'coordinator');
    assert.equal(primera.verifyCapabilityToken(token).is_revoked, true);

    // "reinicio": se vuelve a cargar el módulo desde cero
    const segunda = await cargarFresco(dataDir);
    assert.equal(segunda.verifyCapabilityToken(token).is_revoked, true, 'lo revocado debe seguir revocado');
    assert.ok(segunda.listRevocations().length >= 1, 'la anulación debe estar en la lista');
    assert.ok(segunda.listIssuedSummaries().length >= 1, 'el resumen de lo emitido debe estar');
  });

  it('lo guardado no lleva el token entero, ni la semilla del nodo, ni la clave raíz', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayudaec-ucan-'));

    const primera = await cargarFresco(dataDir);
    const { token } = primera.issueCapabilityToken(lot);
    primera.revokeCapability(token, 'motivo con palabras', 'coordinator');

    const archivo = path.join(dataDir, 'ucan-mesh.json');
    const crudo = fs.readFileSync(archivo, 'utf8');
    const [payloadPart] = token.split('.');
    assert.equal(crudo.includes(token), false, 'no debe guardarse el token entero');
    assert.equal(crudo.includes(payloadPart), false, 'no debe guardarse ni el payload del token');
    assert.equal(/private_seed|seed_b64|root_node|master_key/i.test(crudo), false, 'no debe guardarse semilla ni clave raíz');
    assert.ok(crudo.includes('token_sha256'), 'sí se guarda la huella del token');
  });
});
