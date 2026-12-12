import { UNIT_SYSTEMS } from './tables.js';

const round = (n) => Number(n.toPrecision(12));

export function defaultUnitSystem(units) {
  const feet = units.length.si / 0.3048;
  const imperial = [1, 1 / 12, 3].some((factor) => Math.abs(feet - factor) < 1e-4 * factor);
  return imperial ? 'imperial' : 'metric';
}

export function displayQuantity(quantity, unitSystem) {
  const { unit, si } = UNIT_SYSTEMS[unitSystem][quantity.kind];
  return { kind: quantity.kind, value: round(quantity.si / si), unit, basis: quantity.basis, source: quantity.source };
}

const GROUP_KEYS = {
  class: (e) => e.ifcClass,
  scope: (e) => e.scope,
  material: (e) => e.material,
  size: (e) => e.size,
  type: (e) => e.typeName,
  container: (e) => e.container,
};

export function groupReader(key) {
  if (GROUP_KEYS[key]) return GROUP_KEYS[key];
  if (key.startsWith('property:')) {
    const name = key.slice('property:'.length);
    return (e) => (Object.hasOwn(e.properties, name) ? e.properties[name] : null);
  }
  throw new Error(`Unknown group_by key "${key}". Use ${Object.keys(GROUP_KEYS).join(', ')} or property:<Pset>.<Name>.`);
}

export function groupQuantities(elements, groupBy, unitSystem) {
  const readers = groupBy.map((key) => [key, groupReader(key)]);
  const rows = new Map();
  for (const element of elements) {
    const group = Object.fromEntries(readers.map(([key, read]) => [key, read(element)]));
    const id = JSON.stringify(group);
    const row = rows.get(id) ?? { group, count: 0, quantities: {} };
    rows.set(id, row);
    row.count += 1;
    for (const quantity of element.quantities) {
      if (quantity.kind === 'count') continue;
      const shown = displayQuantity(quantity, unitSystem);
      const total = (row.quantities[quantity.kind] ??= { value: 0, unit: shown.unit, basis: quantity.basis, byBasis: {} });
      total.value = round(total.value + shown.value);
      total.byBasis[quantity.basis] = round((total.byBasis[quantity.basis] ?? 0) + shown.value);
      if (total.basis !== quantity.basis) total.basis = 'mixed';
    }
  }
  return [...rows.values()];
}

const CSV_COLUMNS = ['globalId', 'ifcClass', 'name', 'typeName', 'container', 'scope', 'material', 'size', 'kind', 'value', 'unit', 'basis', 'source'];

export function quantityRows(elements, unitSystem) {
  return elements.flatMap((element) => element.quantities.map((quantity) => ({
    globalId: element.globalId, ifcClass: element.ifcClass, name: element.name, typeName: element.typeName,
    container: element.container, scope: element.scope, material: element.material, size: element.size,
    ...displayQuantity(quantity, unitSystem),
  })));
}

export function toCsv(rows) {
  const cell = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  return [CSV_COLUMNS.join(','), ...rows.map((row) => CSV_COLUMNS.map((column) => cell(row[column])).join(','))].join('\n') + '\n';
}
