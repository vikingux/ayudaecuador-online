import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import { OFFICIAL_ASAMBLEA_CENTERS } from '../src/data/officialAsambleaCenters.ts';
import { OFFICIAL_MTDH_CENTERS } from '../src/data/officialMtdhCenters.ts';
import { PUBLIC_EL_NINO_RECORDS, EL_NINO_2026_CUTOFF } from '../server/elNino2026Seed.ts';
import { buildPaquidermusSyncDocuments } from '../server/paquidermusSync.ts';
import { parsePaquidermusResult } from '../src/lib/parsePaquidermus.ts';

describe('serialización de sincronización Paquidermus', () => {
  it('incluye centers.lnd y el paquete relevante de El Niño sin ruido de voluntariado', () => {
    const documents = buildPaquidermusSyncDocuments({
      centers: [...OFFICIAL_MTDH_CENTERS, ...OFFICIAL_ASAMBLEA_CENTERS],
      emergencies: [],
      elNinoRecords: PUBLIC_EL_NINO_RECORDS,
      factChecks: [],
      volunteerStats: {
        total_volunteers: 9,
        total_activities: 3,
        verified_hours: 12,
        provinces_covered: 2,
      },
      cutoff: EL_NINO_2026_CUTOFF,
    });

    assert.deepEqual(documents.map((doc) => doc.filename), ['centers.lnd', 'offline-pack.lnd']);
    const centers = documents[0];
    const pack = documents[1];
    assert.equal(centers.body.includes('@claim'), true);
    assert.equal(centers.body.includes('Calzado, botas de caucho y zapatos'), true);
    assert.match(centers.body, /^accepted_items: .*botas de caucho/m);
    assert.match(pack.body, /^articulos_aceptados: .*botas de caucho/m);
    assert.equal(centers.body.includes('media_url:'), true);
    assert.equal(pack.body.includes('@block centro-'), true);
    assert.equal(pack.body.includes('elnino_'), true);
    assert.equal(pack.body.includes('resumen-voluntariado'), false);
    assert.equal(pack.body.includes('estado_verificacion: por_confirmar'), false);
    assert.equal(pack.bytes > 0, true);
    assert.equal(pack.sha256.length, 64);
  });

  it('parsea bloques de Paquidermus sin exigir JSON crudo en la UI', () => {
    const cards = parsePaquidermusResult({
      mode: 'hybrid',
      results: [
        {
          id: 'centro-demo',
          title: 'Punto Oficial MTDH',
          source: 'MTDH',
          excerpt: 'Recibe botas de caucho',
          provincia: 'Manabí',
        },
      ],
    });
    assert.equal(cards.length, 1);
    assert.equal(cards[0].title, 'Punto Oficial MTDH');
    assert.equal(cards[0].mode, 'hybrid');
    assert.equal(JSON.stringify(cards).includes('"results"'), false);
  });

  it('publica bloques @claim cerrados y con el hash que el consumidor puede recalcular', () => {
    const documents = buildPaquidermusSyncDocuments({
      centers: [...OFFICIAL_MTDH_CENTERS, ...OFFICIAL_ASAMBLEA_CENTERS],
      emergencies: [],
      elNinoRecords: PUBLIC_EL_NINO_RECORDS,
      factChecks: [],
      volunteerStats: {
        total_volunteers: 0,
        total_activities: 0,
        verified_hours: 0,
        provinces_covered: 0,
      },
      cutoff: EL_NINO_2026_CUTOFF,
    });
    const body = documents[0].body;

    // Cada @claim abre un bloque y se cierra con @@: si un dato trae un salto de
    // línea suelto, el bloque queda abierto y el feed deja de ser legible.
    const bloques = body.split('@claim ').slice(1);
    assert.equal(bloques.length > 0, true);
    for (const bloque of bloques) {
      const fin = bloque.indexOf('\n@@');
      assert.notEqual(fin, -1, 'un bloque @claim quedó sin cerrar');
    }

    // El hash es lo que permite a quien consume el feed comprobar que no le
    // cambiaron el centro: se recalcula sobre las líneas que van tras "hash:".
    const lineas = bloques[0].split('\n@@')[0].split('\n');
    const iHash = lineas.findIndex((l) => l.startsWith('hash: '));
    assert.notEqual(iHash, -1);
    const publicado = lineas[iHash].slice('hash: '.length).trim();
    const cuerpo = lineas.slice(iHash + 1);
    const recalculado = crypto.createHash('sha256').update(cuerpo.join('\n'), 'utf8').digest('hex');
    assert.equal(recalculado, publicado);
  });
});
