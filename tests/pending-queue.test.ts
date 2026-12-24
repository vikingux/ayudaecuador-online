import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it, mock } from 'node:test';
import express from 'express';
import { openPending, pendingSnapshot, type StoredPending } from '../src/public/pendingStorage';
import { memoryDatabase } from './memory-database';
import { curatorTokenHeader, sha256Hex, TEST_ADMIN_TOKEN } from './helpers';

/**
 * Cola de envíos contra el servidor real: un teléfono con dos pestañas, señal que va y viene, falta de espacio,
 * cierres a media escritura y saltos de hasta 30 días. Pase lo que pase:
 * lo que falta enviar sigue en el teléfono, lo borrado no sale, y el equipo nunca recibe dos veces lo mismo.
 */
const DAY = 86_400_000;
const START = Date.parse('2026-12-23T12:00:00Z');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
type Payload = Record<string, unknown> & { idempotency_key: string; written_at: string; phone: string };
type Net = 'ok' | 'sin señal' | 'respuesta perdida' | 'ocupado';
type Tab = typeof import('../src/public/pending');

/** Generador con semilla fija (mulberry32): si algo falla, falla siempre igual. */
function generator(seed: number) {
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
  const upTo = (n: number) => Math.floor(random() * n);
  return { random, upTo, pick: <T,>(from: readonly T[]) => from[upTo(from.length)] };
}

describe('cola de envíos contra el servidor real', { timeout: 120_000 }, () => {
  let dir: string;
  let url: string;
  let close: () => Promise<unknown>;
  const globals = ['indexedDB', 'window', 'XMLHttpRequest', 'crypto'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const realCrypto = globalThis.crypto;
  const setGlobal = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, value });
  const admin = curatorTokenHeader(TEST_ADMIN_TOKEN);
  const team = async (method: string, route = '', body?: unknown) =>
    fetch(url + route, { method, headers: admin, body: body === undefined ? undefined : JSON.stringify(body) });

  before(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ayudaec-cola-'));
    Object.assign(process.env, { UPLOADS_DIR: dir, PERSISTENCE_DIR: '', CURATOR_TOKENS: `super_admin:${sha256Hex(TEST_ADMIN_TOKEN)}` });
    // El almacenamiento del servidor lee su carpeta al cargarse.
    const { createQuickReportsRouter } = await import('../server/quickReports');
    const app = express();
    app.use(express.json({ limit: '10mb' }));
    app.use('/api/v1/quick-reports', createQuickReportsRouter((_req, _res, next) => next()));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/quick-reports`;
    close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  });
  after(async () => {
    mock.timers.reset();
    for (const [name, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await close?.();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('no pierde lo que falta enviar, no envía lo borrado y no duplica', async () => {
    mock.timers.enable({ apis: ['Date'], now: START });
    setGlobal('window', new EventTarget());
    let tabs = 0;
    const openTab = (): Promise<Tab> => import(`../src/public/pending.ts?pestana=${++tabs}`);
    const tally: Record<string, number> = {};
    const seen = (what: string) => { tally[what] = (tally[what] ?? 0) + 1; };

    for (let round = 0; round < 200; round++) {
      const { random, upTo, pick } = generator(4800 + round);
      const log: string[] = [];
      const where = () => `ronda ${round}: ${log.join(' > ')}`;
      let now = START + round * 1000 * DAY;
      mock.timers.setTime(now);
      let net: Net = 'sin señal';
      let made = 0;
      /** Lo que la persona dejó en el teléfono y todavía no ha visto llegar. */
      const kept = new Map<string, Payload>();
      const erasedByPerson = new Set<string>();
      const erasedByTeam = new Set<string>();
      /** Códigos que ya están a la vista. */
      const shown = new Set<string>();
      /** Códigos que dio el servidor para cada clave. Más de uno es un duplicado. */
      const codes = new Map<string, Set<string>>();
      const sentAfterDelete: string[] = [];

      setGlobal('XMLHttpRequest', class {
        upload = {};
        status = 0;
        responseText = '';
        onload?: () => void;
        onerror?: () => void;
        open() {}
        setRequestHeader() {}
        send(body: string) {
          const { idempotency_key: key } = JSON.parse(body) as Payload;
          if (erasedByPerson.has(key)) sentAfterDelete.push(key);
          void this.reply(body, key, net);
        }
        async reply(body: string, key: string, mode: Net) {
          if (mode === 'sin señal') return this.onerror?.();
          if (mode !== 'ocupado') {
            const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
            this.status = res.status;
            this.responseText = await res.text();
            if (res.ok) codes.set(key, (codes.get(key) ?? new Set()).add(JSON.parse(this.responseText).id));
            if (mode === 'respuesta perdida') return this.onerror?.();
          } else {
            this.status = 503;
            this.responseText = '{"error":"ocupado"}';
          }
          this.onload?.();
        }
      });

      const write = (valid = random() < 0.7): Payload => {
        const key = `r${round}-${++made}`;
        return {
          kind: 'ayuda', topic: 'agua_comida', province: 'Manabí', place: 'Junto a la escuela inventada', latitude: null, longitude: null,
          details: `Pedido inventado ñ ${key} ${'x'.repeat(upTo(3) * 400)}`, phone: valid ? '0990000111' : '12', photos: random() < 0.2 ? [PNG] : [],
          lopdp_consent_accepted: true, idempotency_key: key, written_at: new Date(now).toISOString(),
        };
      };
      const old: StoredPending[] = Array.from({ length: upTo(4) }, () => {
        const payload = write();
        kept.set(payload.idempotency_key, payload);
        return { key: payload.idempotency_key, kind: 'ayuda', saved_at: payload.written_at, payload };
      });
      if (random() < 0.3) {
        shown.add('recibo');
        old.push({ key: 'recibo', kind: 'ayuda', saved_at: new Date(now).toISOString(), payload: null, sent: { id: 'AY-0', no_photos: false } });
      }
      const db = memoryDatabase(old);
      const phone = [await openTab(), await openTab()];

      const check = async () => {
        assert.deepEqual(sentAfterDelete, [], `sale algo ya borrado. ${where()}`);
        for (const [key, ids] of codes) assert.equal(ids.size, 1, `${key} está dos veces en el servidor. ${where()}`);
        const rows = new Map(db.rows().map((row) => [row.key, row]));
        for (const key of erasedByPerson) assert.ok(!rows.has(key), `reaparece ${key}, ya borrado. ${where()}`);
        const crypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
        setGlobal('crypto', realCrypto);
        for (const [key, payload] of kept) {
          const row = rows.get(key);
          if (row?.sent) {
            assert.ok(codes.has(key), `${key} dice que llegó y no llegó. ${where()}`);
            kept.delete(key);
            shown.add(key);
            continue;
          }
          assert.ok(row?.payload || row?.sealed, `se perdió ${key}. ${where()}`);
          const content = row.payload ?? await openPending(row.sealed!, row);
          assert.deepEqual({ ...content }, payload, `cambió ${key}. ${where()}`);
        }
        for (const key of shown) assert.ok(rows.get(key)?.sent, `desaparece el código de ${key}. ${where()}`);
        Object.defineProperty(globalThis, 'crypto', crypto);
      };
      const save = async (tab: Tab, payload: Payload) => {
        const key = payload.idempotency_key;
        // La hora la pone la cola al guardar.
        const saved = await tab.savePending('ayuda', key, { ...payload, written_at: undefined }).then(() => true, () => false);
        // Si la pestaña murió al guardar, cuenta lo que quedó en el teléfono: el formulario nunca dijo que se guardó.
        if (saved || db.rows().some((row) => row.key === key)) kept.set(key, payload);
        return saved;
      };
      const forget = async (tab: Tab, key: string) => {
        if (await tab.removePending(key).then(() => true, () => false) || !db.rows().some((row) => row.key === key)) {
          kept.delete(key);
          erasedByPerson.add(key);
        }
      };

      const steps: Record<string, () => Promise<unknown>> = {
        async guardar() {
          const payload = write();
          // El formulario intenta enviar primero: a veces llega y solo se pierde la respuesta.
          if (net === 'respuesta perdida') await new Promise<void>((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.onerror = () => resolve();
            xhr.send(JSON.stringify({ ...payload, written_at: undefined }));
          });
          if (codes.has(payload.idempotency_key)) seen('primer intento sin respuesta');
          await save(pick(phone), payload);
        },
        async señal() { net = pick(['ok', 'ok', 'sin señal', 'respuesta perdida', 'ocupado'] as const); log.push(net); },
        async enviar() { await Promise.allSettled([pick(phone).sendPending()]); },
        async 'enviar en dos pestañas'() { await Promise.allSettled(phone.map((tab) => tab.sendPending())); },
        async recargar() { phone[upTo(2)] = await openTab(); await pendingSnapshot(); },
        async borrar() { const key = pick([...kept.keys()]); if (key) await forget(pick(phone), key); },
        async 'borrar mientras envía'() {
          const key = pick([...kept.keys()]);
          const sending = Promise.allSettled(phone.map((tab) => tab.sendPending()));
          for (let i = upTo(40); i > 0; i--) await null;
          if (key) await forget(phone[0], key);
          await sending;
        },
        async tiempo() { now += Math.ceil(random() * 30 * DAY); mock.timers.setTime(now); await pendingSnapshot(); },
        async espacio() { db.faults.full = random() < 0.25; },
        async cifrado() {
          const broken = async () => { throw new DOMException('falla', 'OperationError'); };
          setGlobal('crypto', random() < 0.75 ? realCrypto : {
            randomUUID: () => realCrypto.randomUUID(), getRandomValues: (a: Uint8Array<ArrayBuffer>) => realCrypto.getRandomValues(a),
            subtle: { generateKey: broken, encrypt: broken, decrypt: broken },
          });
        },
        async 'se cierra a media escritura'() {
          Object.assign(db.faults, { diesAfter: upTo(6), keepsLast: random() < 0.5 });
          const key = pick([...kept.keys()]);
          const action = pick(['abrir', 'enviar', 'guardar', 'borrar'] as const);
          log.push(action);
          if (action === 'abrir') await pendingSnapshot().catch(() => {});
          else if (action === 'enviar') await phone[0].sendPending().catch(() => {});
          else if (action === 'guardar') await save(phone[0], write());
          else if (key) await forget(phone[0], key);
          delete db.faults.diesAfter;
          phone[0] = await openTab();
        },
        async corregir() {
          const wrong = db.rows().find((row) => row.error && kept.has(row.key));
          if (!wrong) return;
          const content = await phone[0].readPending(wrong.key).catch(() => null);
          if (!content) return;
          const fixed = { ...content, phone: '0990000222', idempotency_key: `r${round}-${++made}`, written_at: new Date(now).toISOString() } as Payload;
          if (!await save(phone[0], fixed)) return;
          await forget(phone[0], wrong.key);
          seen('corregido');
        },
        async 'el equipo borra un pedido recibido'() {
          const key = pick([...codes.keys()].filter((k) => !erasedByTeam.has(k)));
          if (!key) return;
          const [id] = codes.get(key)!;
          assert.equal((await team('PATCH', `/${id}`, { archived: true })).status, 200);
          assert.equal((await team('DELETE', `/${id}`)).status, 204);
          erasedByTeam.add(key);
        },
      };

      for (let step = 0; step < 30; step++) {
        const name = pick(Object.keys(steps));
        log.push(name);
        seen(name);
        await steps[name]();
        await check();
      }

      // Todo vuelve a funcionar: lo que esperaba llega, una vez, y del teléfono se va el contenido.
      log.push('todo vuelve');
      net = 'ok';
      db.faults.full = false;
      setGlobal('crypto', realCrypto);
      const waiting = [...kept];
      const last = await openTab();
      await last.sendPending();
      await check();
      const { reports } = await (await team('GET')).json() as { reports: Record<string, any>[] };
      for (const [key, payload] of waiting) {
        const row = db.rows().find((r) => r.key === key)!;
        if (payload.phone === '12') {
          assert.ok(row.error && row.sealed, `${key} fue rechazado y la persona no puede corregirlo. ${where()}`);
          seen('rechazado y conservado');
          continue;
        }
        assert.ok(row.sent && !row.sealed && !row.payload, `${key} no llegó o dejó contenido. ${where()}`);
        const received = reports.filter((r) => r.idempotency_key === key);
        assert.equal(received.length, erasedByTeam.has(key) ? 0 : 1, `${key} en la bandeja. ${where()}`);
        seen(erasedByTeam.has(key) ? 'reenviado después de borrarlo el equipo' : 'entregado');
        if (!received.length) continue;
        assert.equal(received[0].details, String(payload.details).trim());
        const age = Date.parse(received[0].created_at) - Date.parse(payload.written_at);
        if (age > 5 * 60_000 && age < 366 * DAY) {
          assert.equal(received[0].written_at, payload.written_at, `el equipo no ve que ${key} es de días antes. ${where()}`);
          seen('entregado días después');
        }
      }
      now += 30 * DAY;
      mock.timers.setTime(now);
      await pendingSnapshot();
      await check();
    }
    // El generador sí llegó a cada caso que importa.
    for (const what of ['entregado', 'entregado días después', 'primer intento sin respuesta', 'rechazado y conservado', 'se cierra a media escritura', 'corregido', 'borrar mientras envía']) {
      assert.ok((tally[what] ?? 0) >= 5, `caso sin probar: ${what} (${JSON.stringify(tally)})`);
    }
    console.log(`casos: ${JSON.stringify(tally)}`);
  });
});
