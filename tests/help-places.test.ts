import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { asShelter, pickHelp, readPlaces } from '../src/public/help.ts';
import { isOld, type Item } from '../src/public/data.ts';
import { ItemList } from '../src/public/ItemList.tsx';
import { decodeReviewedSnapshot, encodeReviewedSnapshot } from '../src/public/reviewedCache.ts';
import { HELP_HOURS, helpExpiresAt, type HelpPlace } from '../src/types/centerHelp.ts';

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const place = (changes: Partial<HelpPlace> = {}): HelpPlace => {
  const confirmed_at = changes.confirmed_at ?? ago(1);
  return {
    slug: 'parroquia', name: 'Parroquia Inventada', province: 'Manabí', canton: 'Manta', address_line: 'Calle 13', latitude: -0.95, longitude: -80.72,
    location_precision: 'verificada', types: ['agua'], hours: '9:00 a 13:00', notes: '', confirmed_at, expires_at: helpExpiresAt(confirmed_at), ...changes,
  };
};
const read = (...places: HelpPlace[]) => readPlaces({ places });
const shelter = (changes: Partial<Item> = {}): Item => asShelter({
  id: 'a-1', title: 'Refugio', sub: 'San Vicente, Manabí', provinces: ['Manabí'], point: null, facts: [], at: ago(2), freshHours: 48, source: null, ...changes,
});
const ids = (items: Item[]) => items.map((i) => i.id);
/** Los mismos albergues, después de guardarlos en el teléfono y volver a abrir la web. */
const reopened = (albergues: Item[]) => decodeReviewedSnapshot(
  encodeReviewedSnapshot({ albergues, centros: [], vias: [], alertas: [], necesidades: [] }, new Date().toISOString())
).data.albergues.map(asShelter);
const rows = (items: Item[]) => renderToStaticMarkup(createElement(ItemList, { items, page: 100, selected: null, onSelect: () => {} })).split('<li').slice(1);

describe('lista de «Dónde hay ayuda»', () => {
  it('cada lugar dice qué entrega, cuándo, qué hay que saber y cómo llegar', () => {
    const [item] = read(place({ types: ['agua', 'comida'], notes: 'Lleva tu botellón.' }));
    assert.deepEqual([item.title, item.sub, item.gives], ['Parroquia Inventada', 'Calle 13. Manta, Manabí', ['agua', 'comida']]);
    assert.deepEqual(item.facts, [['Horario', '9:00 a 13:00'], ['Ten en cuenta', 'Lleva tu botellón.']]);
    assert.match(item.action!.href, /destination=-0\.95%2C-80\.72$/);
    assert.deepEqual(read(place())[0].facts.map(([label]) => label), ['Horario']);
  });

  it('con un punto aproximado guía por la dirección, y lo dice', () => {
    const [item] = read(place({ location_precision: 'aproximada' }));
    assert.match(decodeURIComponent(item.action!.href), /Calle 13, Manta, Manabí, Ecuador$/);
    assert.ok(item.facts.some(([label, value]) => label === 'Ubicación' && /aproximado/.test(value)));
  });

  it('las siglas y códigos de la lista oficial no llegan a la gente', () => {
    const [item] = read(place({ name: 'Punto oficial MTDH en Manta, Los Esteros', address_line: 'Calle Oliva Miranda (ref. 28M2+V6P)' }));
    assert.equal(item.title, 'Punto del Ministerio en Manta, Los Esteros');
    assert.equal(item.sub, 'Calle Oliva Miranda. Manta, Manabí');
  });

  it('una copia guardada en el teléfono no enseña lo que ya venció', () => {
    const items = read(place({ slug: 'viejo', confirmed_at: ago(HELP_HOURS + 1) }), place({ slug: 'nuevo' }));
    assert.deepEqual(ids(pickHelp(items, [], '', null)), ['nuevo']);
  });

  it('filtra por lo que se busca y por provincia', () => {
    const items = [...read(place({ slug: 'agua' }), place({ slug: 'salud', types: ['salud'], province: 'El Oro' })), shelter()];
    assert.deepEqual(ids(pickHelp(items, [], '', null)), ['agua', 'salud', 'a-1']);
    assert.deepEqual(ids(pickHelp(items, ['agua', 'comida'], '', null)), ['agua']);
    assert.deepEqual(ids(pickHelp(items, ['techo'], '', null)), ['a-1']);
    assert.deepEqual(ids(pickHelp(items, ['salud'], 'Manabí', null)), []);
  });

  it('sin ubicación, un centro que entrega ayuda va antes que los albergues, aunque haya muchos', () => {
    const muchos = Array.from({ length: 30 }, (_, n) => shelter({ id: `a-${n}` }));
    assert.equal(pickHelp([...muchos, ...read(place({ slug: 'agua' }))], [], '', null)[0].id, 'agua');
  });

  it('primero lo más cercano; lo que nadie ha confirmado queda al final y lo avisa', () => {
    const near = { lat: -0.95, lng: -80.72 };
    const items = [
      shelter({ id: 'viejo', at: ago(80), point: near }), ...read(place({ slug: 'lejos', latitude: -3.2 }), place({ slug: 'cerca' })), shelter({ id: 'sin-punto' }),
    ];
    assert.deepEqual(ids(pickHelp(items, [], '', near)), ['cerca', 'lejos', 'sin-punto', 'viejo']);
    assert.deepEqual(items[0].state, { tone: 'warn', label: 'Dato de hace 3 días' });
    assert.equal(shelter().state, undefined);
  });

  it('un albergue de la copia muestra su fecha en la fila y no abre un detalle vacío', () => {
    const online = shelter({ text: 'Lleva una cobija.', point: { lat: -1, lng: -80 }, action: { label: 'Buscar en Google Maps', href: 'https://example.com' } });
    assert.match(rows([online])[0], /<button/);
    const [row] = rows(reopened([online]));
    assert.match(row, /Refugio.*San Vicente, Manabí.*<time/);
    assert.doesNotMatch(row, /<button|<a /);
  });

  it('un albergue que cumple 48 horas con la página abierta sigue en la lista y pasa a avisarlo', (t) => {
    const items = [shelter({ at: ago(47) }), shelter({ id: 'nuevo', at: ago(1) })];
    assert.deepEqual(pickHelp(items, ['techo'], '', null).map((i) => i.state?.label), [undefined, undefined]);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * 3_600_000 });
    const later = pickHelp(items, ['techo'], '', null);
    assert.deepEqual(ids(later), ['nuevo', 'a-1']);
    assert.equal(later[1].state?.label, 'Dato de hace 2 días');
  });

  it('con cualquier mezcla y a cualquier hora no se pierde un albergue, y lo viejo siempre avisa', (t) => {
    // Generador con semilla fija (mulberry32): si algo falla, falla siempre igual.
    let seed = 45;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
    };
    const maybe = <T,>(value: T) => (random() < 0.5 ? value : undefined);
    const start = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now: start });
    for (let round = 0; round < 300; round++) {
      t.mock.timers.setTime(start);
      const shelters = Array.from({ length: Math.floor(random() * 6) }, (_, n) => shelter({
        id: `albergue-${n}`, title: `Refugio ñandú ${n}`, at: random() < 0.1 ? '' : ago(random() * 100), text: maybe('Texto'),
        point: maybe({ lat: -1 - random(), lng: -80 }) ?? null, gives: maybe(['salud' as const]), state: maybe({ tone: 'warn' as const, label: 'Por confirmar' }),
      }));
      const places = read(...Array.from({ length: Math.floor(random() * 4) }, (_, n) => place({ slug: `centro-${n}`, confirmed_at: ago(random() * HELP_HOURS) })));
      const saved = reopened(shelters);
      assert.deepEqual(saved.map((i) => [i.id, i.point, i.gives]), shelters.map((i) => [i.id, i.point, i.gives]), `ronda ${round}: la copia cambia el lugar o lo que entrega`);
      const items = [...places, ...(random() < 0.5 ? saved : shelters)];
      t.mock.timers.setTime(start + random() * 72 * 3_600_000);
      const found = pickHelp(items, [], '', maybe({ lat: -0.95, lng: -80.72 }) ?? null);
      assert.deepEqual(ids(found).sort(), [...ids(places.filter((i) => !isOld(i))), ...ids(shelters)].sort(), `ronda ${round}`);
      const html = rows(found);
      found.forEach((i, n) => {
        if (isOld(i)) assert.match(i.state?.label ?? '', /^Dato (de hace \d+ |sin fecha$)/, `ronda ${round}: ${i.id} viejo sin aviso`);
        if (i.id.startsWith('albergue') && i.at) assert.match(html[n], /<time/, `ronda ${round}: ${i.id} sin fecha`);
        const more = !!(i.text || i.facts.length || i.action || i.source);
        assert.equal(/<button/.test(html[n]), more, `ronda ${round}: ${i.id} abre un detalle vacío`);
      });
    }
  });
});
