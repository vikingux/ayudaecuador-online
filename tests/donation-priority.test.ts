import assert from 'node:assert/strict';
import test from 'node:test';
import { computePriorityMatches } from '../server/donationsStore.ts';
import { OFFICIAL_MTDH_CENTERS } from '../src/data/officialMtdhCenters.ts';
import { matchesCenterNeeds, type PreviewCenter } from '../src/types/sitedeck.ts';
import { searchInProcess } from '../server/inProcessIndex.ts';
import { startTestServer } from './helpers.ts';

const confirmed = '2026-12-22T09:30:00-05:00';
const now = Date.parse(confirmed);
function center(changes: Partial<PreviewCenter> = {}): PreviewCenter {
  return {
    ...OFFICIAL_MTDH_CENTERS[0], province: 'Pichincha', last_confirmed_at: confirmed, ttl_hours: 48,
    accepted_types: ['agua', 'ropa'], emergency_types: ['inundaciones'],
    needs: [{ category: 'agua', item_name: 'Agua sellada', quantity_needed: '20 cajas', urgency: 'alta' }],
    ...changes,
  };
}

test('reservar sitio para el centro elegido respeta el límite, la provincia, el cupo y la categoría', () => {
  const centers = Array.from({ length: 22 }, (_, i) => center({ slug: 'c' + i, name: String(i).padStart(2, '0') }));
  const query = { province: 'Pichincha', category: 'agua' as const, limit: 20 };
  const normal = computePriorityMatches(query, centers);
  assert.equal(normal.length, 20);
  assert.ok(!normal.some(m => m.center_slug === 'c21'));
  const preferred = { ...query, preferred_center_slug: 'c21' };
  const matches = computePriorityMatches(preferred, centers);
  assert.equal(matches.length, 20);
  assert.deepEqual(matches.slice(0, 19), normal.slice(0, 19));
  assert.equal(matches[19].center_slug, 'c21');
  assert.deepEqual(computePriorityMatches({ ...preferred, preferred_center_slug: 'c0' }, centers), normal);
  for (const change of [
    { operational_status: 'saturado' as const },
    { operational_status: 'cerrado_temporal' as const },
    { province: 'Loja' },
    { needs: [], accepted_types: [] },
  ]) {
    const changed = [...centers.slice(0, 21), { ...centers[21], ...change }];
    assert.deepEqual(computePriorityMatches(preferred, changed), normal);
  }
});

test('la categoría y la urgencia deben corresponder al mismo pedido', () => {
  const c = center();
  assert.equal(matchesCenterNeeds(c, 'ropa', ''), true);
  assert.equal(matchesCenterNeeds(c, 'ropa', 'alta'), false);
  assert.equal(matchesCenterNeeds(c, 'agua', 'alta'), true);
  assert.equal(matchesCenterNeeds(c, 'medicina', ''), false);
  assert.equal(matchesCenterNeeds(c, '', 'alta'), true);
});

test('el catálogo sigue siendo localizable por descripción del producto', () => {
  const result = searchInProcess('botas', { centers: OFFICIAL_MTDH_CENTERS, sources: [], activities: [] });
  assert.ok(result.hits.some(hit => hit.kind === 'center'));
});

test('aceptar agua o cubrir el pedido no acredita una necesidad urgente', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const covered = { ...center().needs[0], urgency: 'cubierta' as const };
  for (const needs of [[], [covered]]) {
    const [match] = computePriorityMatches(
      { category: 'agua', province: 'Manabí', emergency_type: 'inundaciones' },
      [center({ province: 'Manabí', needs })],
    );
    assert.equal(match.matched_need, null);
    assert.equal(match.priority_band, 'media');
    assert.match(match.reasons.join(' '), /[Cc]onfirmar/);
    assert.doesNotMatch(match.reasons.join(' '), /[Uu]rgencia|[Nn]ecesita/);
  }
});

test('una alerta solo da prioridad al pedido de la zona y del tipo de emergencia que atiende el centro', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const match = (c: PreviewCenter) => computePriorityMatches({ category: 'agua' }, [c])[0];
  const local = match(center({ province: 'Manabí' }));
  assert.match(local.reasons.join(' '), /validada/);
  assert.equal(local.matched_need?.quantity_needed, '20 cajas');
  const elsewhere = match(center());
  const unrelated = match(center({ province: 'Manabí', emergency_types: ['sismo'] }));
  assert.doesNotMatch(elsewhere.reasons.join(' '), /validada/);
  assert.doesNotMatch(unrelated.reasons.join(' '), /validada/);
  assert.ok(local.priority_score > elsewhere.priority_score);
  assert.equal(elsewhere.priority_score, unrelated.priority_score);
});

test('al vencer el plazo se conserva la dirección y se pide reconfirmación sin usar la capacidad anterior', t => {
  t.mock.timers.enable({ apis: ['Date'], now: now + 48 * 3_600_000 - 1 });
  const match = (c: PreviewCenter) => computePriorityMatches({ category: 'agua', province: c.province }, [c])[0];
  assert.equal(match(center()).priority_band, 'critica');
  t.mock.timers.tick(1);
  for (const c of [center(), center({ last_confirmed_at: 'inválida' }), center({ ttl_hours: 0 })]) {
    const expired = match(c);
    assert.equal(expired.address_line, c.address_line);
    assert.equal(expired.matched_need, null);
    assert.equal(expired.priority_band, 'media');
    assert.match(expired.reasons.join(' '), /[Cc]onfirmar/);
    assert.doesNotMatch(expired.reasons.join(' '), /[Uu]rgencia|alta capacidad|validada/);
  }
});

test('el directorio mantiene destinos por producto sin inventar solicitudes ni mezclar provincias', async t => {
  const server = await startTestServer();
  t.after(() => server.stop());
  const directory = async (filters: string) => {
    const res = await fetch(server.baseUrl + '/api/public/centers?' + filters);
    assert.equal(res.status, 200);
    return res.json();
  };
  const accepted = await directory('category=agua&province=Manabí');
  assert.ok(accepted.count > 0);
  assert.ok(accepted.centers.every((c: PreviewCenter) => c.accepted_types.includes('agua')));
  const urgent = await directory('category=agua&province=Manabí&urgency=alta');
  assert.equal(urgent.count, accepted.centers.filter((c: PreviewCenter) =>
    c.needs.some(n => n.category === 'agua' && n.urgency === 'alta')).length);
  const res = await fetch(server.baseUrl + '/api/v1/donations/match', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ province: 'manabi', category: 'agua', limit: 20 }),
  });
  assert.equal(res.status, 200);
  const { matches } = await res.json();
  assert.equal(matches.length, accepted.count);
  for (const match of matches) {
    assert.equal(match.province, 'Manabí');
    const c = accepted.centers.find((row: PreviewCenter) => row.slug === match.center_slug);
    if (!c.needs.length) {
      assert.equal(match.matched_need, null);
      assert.equal(match.priority_band, 'media');
    }
  }
  const invalid = await fetch(server.baseUrl + '/api/v1/donations/match', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category: 'desconocida' }),
  });
  assert.equal(invalid.status, 422);
});
