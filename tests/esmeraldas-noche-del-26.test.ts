import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EL_NINO_2026_RECORDS } from '../server/elNino2026Seed.ts';

describe('Esmeraldas, noche del 26', () => {
  it('las personas fallecidas por cantón suman el total del título', () => {
    const { title, summary } = EL_NINO_2026_RECORDS.find((r) => r.id === 'v-63')!;
    const total = Number(/(\d+) personas fallecidas/.exec(title)![1]);
    const [, ciudad, atacames] = /dejaron (\d+) personas fallecidas .* y (\d+) en Súa/.exec(summary)!;
    assert.equal(Number(ciudad) + Number(atacames), total);
  });
});
