import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const modelPath = (file) => fileURLToPath(new URL(`../test-models/${file}`, import.meta.url));
export const expected = JSON.parse(readFileSync(modelPath('expected-totals.json'), 'utf8'));

export function near(actual, wanted, basis) {
  const tolerance = basis === 'geometry' ? expected.geometryTolerance : 1e-9;
  return Math.abs(actual - wanted) <= Math.abs(wanted) * tolerance;
}
