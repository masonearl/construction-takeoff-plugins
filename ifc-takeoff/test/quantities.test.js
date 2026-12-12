import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { closeModel, exportQuantities, getQuantities, listElements, loadIfc } from '../src/engine.js';
import { expected, modelPath, near } from './helpers.js';

for (const want of expected.models) {
  test(`${want.file}: load_ifc reports schema, length unit and element count`, async () => {
    const loaded = await loadIfc({ path: modelPath(want.file) });
    assert.equal(loaded.schema, want.schema);
    assert.equal(loaded.lengthUnit.name, want.lengthUnit.name);
    assert.ok(near(loaded.lengthUnit.toMetres, want.lengthUnit.toMetres));
    assert.equal(loaded.defaultUnitSystem, want.defaultUnitSystem);
    assert.equal(loaded.elementCount, want.elementCount);
    assert.deepEqual(loaded.warnings, []);
    closeModel({ model_id: loaded.modelId });
  });

  test(`${want.file}: every element matches its hand-derived quantities and basis`, async () => {
    const { modelId } = await loadIfc({ path: modelPath(want.file) });
    const { elements } = listElements({ model_id: modelId });
    assert.deepEqual(elements.map((e) => e.globalId).sort(), want.elements.map((e) => e.globalId).sort());
    for (const wanted of want.elements) {
      const got = elements.find((e) => e.globalId === wanted.globalId);
      assert.equal(got.ifcClass, wanted.ifcClass);
      assert.equal(got.name, wanted.name);
      assert.equal(got.material, wanted.material);
      assert.equal(got.size, wanted.size ?? null);
      assert.equal(got.container, want.container);
      if (wanted.scope) assert.equal(got.scope, wanted.scope);
      if (wanted.typeName) assert.equal(got.typeName, wanted.typeName);
      assert.equal(got.quantities.length, wanted.quantities.length, wanted.name);
      for (const quantity of wanted.quantities) {
        const measured = got.quantities.find((q) => q.kind === quantity.kind);
        assert.equal(measured.basis, quantity.basis, `${wanted.name} ${quantity.kind} basis`);
        assert.equal(measured.unit, quantity.unit);
        assert.ok(near(measured.value, quantity.value, quantity.basis), `${wanted.name} ${quantity.kind}: got ${measured.value}, want ${quantity.value}`);
      }
    }
    closeModel({ model_id: modelId });
  });

  test(`${want.file}: get_quantities totals by class, material and size match`, async () => {
    const { modelId } = await loadIfc({ path: modelPath(want.file) });
    const { rows } = getQuantities({ model_id: modelId, group_by: ['class', 'material', 'size'] });
    assert.equal(rows.length, want.totalsByClassMaterialSize.length);
    for (const total of want.totalsByClassMaterialSize) {
      const row = rows.find((r) => r.group.class === total.ifcClass && r.group.material === total.material && r.group.size === total.size);
      assert.ok(row, `missing row ${total.ifcClass} ${total.material} ${total.size}`);
      assert.equal(row.count, total.count);
      for (const kind of ['length', 'area', 'volume']) {
        if (total[kind] === undefined) {
          assert.equal(row.quantities[kind], undefined);
          continue;
        }
        const got = row.quantities[kind];
        assert.equal(got.unit, total[`${kind}Unit`]);
        assert.ok(near(got.value, total[kind], 'geometry'), `${total.ifcClass} ${kind}: got ${got.value}, want ${total[kind]}`);
        assert.match(got.basis, /^(quantity_set|geometry|mixed)$/);
      }
    }
    closeModel({ model_id: modelId });
  });
}

test('pipe length groups by material and size, split by basis', async () => {
  const { modelId } = await loadIfc({ path: modelPath('utility-storm-sewer.ifc') });
  const { rows } = getQuantities({ model_id: modelId, group_by: ['material', 'size'], ifc_class: 'IfcPipeSegment' });
  const length = (material) => rows.find((r) => r.group.material === material).quantities.length;
  assert.deepEqual(length('RCP'), { value: 250.5, unit: 'ft', basis: 'mixed', byBasis: { quantity_set: 250, geometry: 0.5 } });
  assert.equal(length('HDPE').basis, 'mixed');
  assert.equal(length('HDPE').byBasis.quantity_set, 45.5);
  assert.ok(near(length('HDPE').byBasis.geometry, 80, 'geometry'));
  const metric = getQuantities({ model_id: modelId, group_by: ['material'], ifc_class: 'IfcPipeSegment', unit_system: 'metric' });
  assert.ok(near(metric.rows.find((r) => r.group.material === 'RCP').quantities.length.value, 250.5 * 0.3048));
  closeModel({ model_id: modelId });
});

test('list_elements filters by class, name and property; structures count by scope', async () => {
  const { modelId } = await loadIfc({ path: modelPath('utility-storm-sewer.ifc') });
  assert.equal(listElements({ model_id: modelId, ifc_class: 'IfcPipeSegment' }).total, 5);
  assert.equal(listElements({ model_id: modelId, name_contains: 'hdpe' }).total, 3);
  assert.equal(listElements({ model_id: modelId, property: 'Pset_PipeSegmentTypeCommon.NominalDiameter', property_value: 1 }).total, 3);
  const scopes = getQuantities({ model_id: modelId, group_by: ['scope'], ifc_class: 'IfcDistributionChamberElement' }).rows;
  assert.deepEqual(scopes.map((r) => [r.group.scope, r.count]).sort(), [['Catch basin', 1], ['Manhole', 1]]);
  const byProperty = getQuantities({ model_id: modelId, group_by: ['property:Pset_PipeSegmentTypeCommon.NominalDiameter'] }).rows;
  assert.equal(byProperty.find((r) => r.group['property:Pset_PipeSegmentTypeCommon.NominalDiameter'] === 1).count, 3);
  assert.throws(() => getQuantities({ model_id: modelId, group_by: ['colour'] }), /Unknown group_by key/);
  closeModel({ model_id: modelId });
});

test('load_ifc warns about the US survey foot and about missing units', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-units-'));
  const source = readFileSync(modelPath('utility-storm-sewer.ifc'), 'utf8');

  const survey = join(dir, 'survey.ifc');
  writeFileSync(survey, source.replace("'FOOT'", "'US SURVEY FOOT'").replace('IFCLENGTHMEASURE(0.3048)', 'IFCLENGTHMEASURE(0.3048006096012192)'));
  const surveyed = await loadIfc({ path: survey });
  assert.ok(near(surveyed.lengthUnit.toMetres, 1200 / 3937));
  assert.equal(surveyed.defaultUnitSystem, 'imperial');
  assert.match(surveyed.warnings.join('\n'), /US survey foot/);

  const unitless = join(dir, 'unitless.ifc');
  writeFileSync(unitless, source.replace(/IFCUNITASSIGNMENT\(\([^)]*\)\)/, 'IFCUNITASSIGNMENT(())'));
  const assumed = await loadIfc({ path: unitless });
  assert.equal(assumed.lengthUnit.toMetres, 1);
  assert.match(assumed.warnings.join('\n'), /No length unit/);
});

test('load_ifc rejects a file that is not IFC and warns about a truncated file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-bad-'));
  const notIfc = join(dir, 'notes.ifc');
  writeFileSync(notIfc, 'plain text');
  await assert.rejects(loadIfc({ path: notIfc }), /not an IFC STEP file/);
  const source = readFileSync(modelPath('utility-storm-sewer.ifc'), 'utf8');
  const truncated = join(dir, 'truncated.ifc');
  writeFileSync(truncated, source.slice(0, source.indexOf('IFCPIPEFITTING')));
  assert.match((await loadIfc({ path: truncated })).warnings.join('\n'), /may be truncated/);
});

test('a zero quantity-set value falls back to geometry, and the element beats its type', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-precedence-'));
  const source = readFileSync(modelPath('utility-storm-sewer.ifc'), 'utf8');
  const lengthOf = async (file, name) => {
    const { modelId } = await loadIfc({ path: file });
    return listElements({ model_id: modelId, name_contains: name }).elements.find((e) => e.name === name).quantities[0];
  };

  const zero = join(dir, 'zero.ifc');
  writeFileSync(zero, source.replace("IFCQUANTITYLENGTH('Length',$,$,100.,$)", "IFCQUANTITYLENGTH('Length',$,$,0.,$)"));
  const fromGeometry = await lengthOf(zero, 'SD-1');
  assert.equal(fromGeometry.basis, 'geometry');
  assert.ok(near(fromGeometry.value, 100, 'geometry'));

  const typed = join(dir, 'typed.ifc');
  const last = Math.max(...[...source.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  const typeLine = source.match(/^#(\d+)=IFCPIPESEGMENTTYPE\('([^']+)',\$,'12" RCP Class III',\$,\$,\$/m);
  const withTypeQuantity = source
    .replace(typeLine[0], `${typeLine[0].slice(0, -2)}(#${last + 2})`)
    .replace('ENDSEC;\nEND-ISO', `#${last + 1}=IFCQUANTITYLENGTH('Length',$,$,999.,$);\n#${last + 2}=IFCELEMENTQUANTITY('0TypeQuantitySet0000001',$,'Qto_PipeSegmentBaseQuantities',$,$,(#${last + 1}));\nENDSEC;\nEND-ISO`);
  assert.notEqual(withTypeQuantity, source);
  writeFileSync(typed, withTypeQuantity);
  assert.equal((await lengthOf(typed, 'SD-1')).value, 100);
  const gross = join(dir, 'gross.ifc');
  writeFileSync(gross, withTypeQuantity.replace("IFCQUANTITYLENGTH('Length',$,$,150.,$)", "IFCQUANTITYLENGTH('GrossLength',$,$,150.,$)"));
  assert.equal((await lengthOf(gross, 'SD-2')).value, 150);
  const stub = await lengthOf(typed, 'SD-3 stub');
  assert.deepEqual([stub.value, stub.basis], [999, 'quantity_set']);
});

test('geometry length uses extrusion depth for circular profiles and the mesh axis otherwise', async () => {
  const source = (await loadIfc({ path: modelPath('utility-storm-sewer.ifc') })).modelId;
  const pipes = listElements({ model_id: source, ifc_class: 'IfcPipeSegment' }).elements;
  for (const name of ['SS-1', 'SD-3 stub']) {
    assert.match(pipes.find((e) => e.name === name).quantities[0].source, /extrusion depth of a circular profile/);
  }
  const building = (await loadIfc({ path: modelPath('building-small.ifc') })).modelId;
  const [column] = listElements({ model_id: building, ifc_class: 'IfcColumn' }).elements;
  assert.match(column.quantities[0].source, /principal axis extent of the mesh/);
});

test('a dangling geometry reference does not stop the load', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-dangling-'));
  const source = readFileSync(modelPath('utility-storm-sewer.ifc'), 'utf8');
  const broken = source.replace(/IFCPRODUCTDEFINITIONSHAPE\(\$,\$,\(#\d+\)\)/, 'IFCPRODUCTDEFINITIONSHAPE($,$,(#99999))');
  assert.notEqual(broken, source);
  const file = join(dir, 'dangling.ifc');
  writeFileSync(file, broken);
  assert.equal((await loadIfc({ path: file })).elementCount, 9);
  const headerOnly = join(dir, 'header.ifc');
  writeFileSync(headerOnly, source.slice(0, source.indexOf('DATA;')));
  const garbage = join(dir, 'garbage.ifc');
  writeFileSync(garbage, 'ISO-10303-21;\nHEADER;\ngarbage garbage\n');
  await assert.rejects(loadIfc({ path: garbage }), /web-ifc could not open/);
  await loadIfc({ path: modelPath('building-small.ifc') });
  const empty = await loadIfc({ path: headerOnly });
  assert.equal(empty.elementCount, 0);
  assert.match(empty.warnings.join('\n'), /may be truncated/);
});

test('a custom mapping file changes the material key', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-mapping-'));
  const mapping = join(dir, 'mapping.json');
  writeFileSync(mapping, JSON.stringify({ materials: [{ key: 'Polyethylene', match: ['hdpe'] }] }));
  const { modelId } = await loadIfc({ path: modelPath('utility-storm-sewer.ifc'), mapping_path: mapping });
  const materials = getQuantities({ model_id: modelId, group_by: ['material'], ifc_class: 'IfcPipeSegment' }).rows.map((r) => r.group.material);
  assert.ok(materials.includes('Polyethylene'));
});

test('export_quantities writes one row per element quantity as CSV and JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-rows-'));
  const { modelId } = await loadIfc({ path: modelPath('building-small.ifc') });
  const csv = exportQuantities({ model_id: modelId, format: 'csv', output_path: join(dir, 'q.csv') });
  const json = exportQuantities({ model_id: modelId, format: 'json', output_path: join(dir, 'q.json') });
  const wantRows = expected.models[0].elements.reduce((n, e) => n + e.quantities.length, 0);
  assert.equal(csv.rowCount, wantRows);
  const lines = readFileSync(csv.path, 'utf8').trim().split('\n');
  assert.equal(lines.length, wantRows + 1);
  assert.equal(lines[0], 'globalId,ifcClass,name,typeName,container,scope,material,size,kind,value,unit,basis,source');
  const rows = JSON.parse(readFileSync(json.path, 'utf8'));
  assert.equal(rows.length, wantRows);
  assert.ok(rows.every((r) => ['quantity_set', 'geometry', 'count'].includes(r.basis)));
});

test('tools fail clearly for an unknown model id, and close_model can repeat', async () => {
  assert.throws(() => listElements({ model_id: 'ifc-missing' }), /No open model/);
  const { modelId } = await loadIfc({ path: modelPath('building-small.ifc') });
  assert.deepEqual(closeModel({ model_id: modelId }), { ok: true, closed: true });
  assert.deepEqual(closeModel({ model_id: modelId }), { ok: true, closed: false });
});
