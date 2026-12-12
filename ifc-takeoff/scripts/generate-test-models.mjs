#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-models');
const IFC_BASE64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
const FT = 0.3048;
const CU_YD = 0.764554857984;

function globalId(seed) {
  const hash = createHash('sha256').update(seed).digest();
  let id = IFC_BASE64[hash[0] % 4];
  for (let i = 1; i < 22; i++) id += IFC_BASE64[hash[i] % 62];
  return id;
}

const real = (n) => (Number.isInteger(n) ? `${n}.` : String(n));
const str = (s) => (s == null ? '$' : `'${s.replaceAll("'", "''")}'`);
const list = (items) => `(${items.join(',')})`;

class StepFile {
  constructor(schema, name) {
    this.schema = schema;
    this.name = name;
    this.lines = [];
  }

  add(body) {
    this.lines.push(body);
    return `#${this.lines.length}`;
  }

  point(x, y, z) {
    return this.add(`IFCCARTESIANPOINT((${real(x)},${real(y)},${real(z)}))`);
  }

  direction(x, y, z) {
    return this.add(`IFCDIRECTION((${real(x)},${real(y)},${real(z)}))`);
  }

  placement({ at = [0, 0, 0], axis, ref } = {}) {
    const axisRef = axis ? this.direction(...axis) : '$';
    const refRef = ref ? this.direction(...ref) : '$';
    const axes = this.add(`IFCAXIS2PLACEMENT3D(${this.point(...at)},${axisRef},${refRef})`);
    return this.add(`IFCLOCALPLACEMENT($,${axes})`);
  }

  extrusion(profile, depth) {
    const origin = this.add(`IFCAXIS2PLACEMENT3D(${this.point(0, 0, 0)},$,$)`);
    const solid = this.add(`IFCEXTRUDEDAREASOLID(${profile},${origin},${this.direction(0, 0, 1)},${real(depth)})`);
    const shape = this.add(`IFCSHAPEREPRESENTATION(${this.context},'Body','SweptSolid',(${solid}))`);
    return this.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${shape}))`);
  }

  box(x, y, z) {
    const center = this.add(`IFCAXIS2PLACEMENT2D(${this.add('IFCCARTESIANPOINT((0.,0.))')},$)`);
    return this.extrusion(this.add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${center},${real(x)},${real(y)})`), z);
  }

  tube(radius, wall, length) {
    const center = this.add(`IFCAXIS2PLACEMENT2D(${this.add('IFCCARTESIANPOINT((0.,0.))')},$)`);
    const profile = wall
      ? `IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,${center},${real(radius)},${real(wall)})`
      : `IFCCIRCLEPROFILEDEF(.AREA.,$,${center},${real(radius)})`;
    return this.extrusion(this.add(profile), length);
  }

  rel(kind, seed, body) {
    return this.add(`${kind}('${globalId(`${this.name}/${kind}/${seed}`)}',$,$,$,${body})`);
  }

  quantities(element, setName, values) {
    const kinds = { length: 'IFCQUANTITYLENGTH', area: 'IFCQUANTITYAREA', volume: 'IFCQUANTITYVOLUME' };
    const items = values.map(([kind, name, value]) => this.add(`${kinds[kind]}(${str(name)},$,$,${real(value)},$)`));
    const set = this.add(`IFCELEMENTQUANTITY('${globalId(`${this.name}/qto/${element}`)}',$,${str(setName)},$,$,${list(items)})`);
    this.rel('IFCRELDEFINESBYPROPERTIES', `qto/${element}`, `(${element}),${set}`);
  }

  properties(element, setName, values) {
    const items = values.map(([name, value]) => this.add(`IFCPROPERTYSINGLEVALUE(${str(name)},$,${value},$)`));
    const set = this.add(`IFCPROPERTYSET('${globalId(`${this.name}/pset/${element}`)}',$,${str(setName)},$,${list(items)})`);
    this.rel('IFCRELDEFINESBYPROPERTIES', `pset/${element}`, `(${element}),${set}`);
  }

  text() {
    const header = [
      'ISO-10303-21;',
      'HEADER;',
      `FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');`,
      `FILE_NAME('${this.name}.ifc','2026-12-12T00:00:00',('ifc-takeoff'),('ifc-takeoff'),'generate-test-models.mjs','ifc-takeoff','');`,
      `FILE_SCHEMA(('${this.schema}'));`,
      'ENDSEC;',
      'DATA;',
    ];
    const data = this.lines.map((line, i) => `#${i + 1}=${line};`);
    return [...header, ...data, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n');
  }
}

function startProject(file, projectName, units) {
  const origin = file.add(`IFCAXIS2PLACEMENT3D(${file.point(0, 0, 0)},$,$)`);
  file.context = file.add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${origin},$)`);
  const assignment = file.add(`IFCUNITASSIGNMENT(${list(units)})`);
  return file.add(`IFCPROJECT('${globalId(`${file.name}/project`)}',$,${str(projectName)},$,$,$,$,(${file.context}),${assignment})`);
}

function imperialUnits(file, footName, footMetres) {
  const exponents = (l) => file.add(`IFCDIMENSIONALEXPONENTS(${l},0,0,0,0,0,0)`);
  const metre = file.add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const squareMetre = file.add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)');
  const cubicMetre = file.add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)');
  const unit = (dims, type, name, measure, value, base) =>
    file.add(`IFCCONVERSIONBASEDUNIT(${exponents(dims)},.${type}.,${str(name)},${file.add(`IFCMEASUREWITHUNIT(${measure}(${value}),${base})`)})`);
  return [
    unit(1, 'LENGTHUNIT', footName, 'IFCLENGTHMEASURE', footMetres, metre),
    unit(2, 'AREAUNIT', 'SQUARE FOOT', 'IFCAREAMEASURE', footMetres ** 2, squareMetre),
    unit(3, 'VOLUMEUNIT', 'CUBIC FOOT', 'IFCVOLUMEMEASURE', footMetres ** 3, cubicMetre),
  ];
}

function buildingSmall() {
  const file = new StepFile('IFC4', 'building-small');
  const units = [
    file.add('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)'),
    file.add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'),
    file.add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'),
  ];
  const project = startProject(file, 'Small building test model', units);
  const id = (seed) => globalId(`${file.name}/${seed}`);
  const site = file.add(`IFCSITE('${id('site')}',$,'Site',$,$,${file.placement()},$,$,.ELEMENT.,$,$,$,$,$)`);
  const building = file.add(`IFCBUILDING('${id('building')}',$,'Building',$,$,${file.placement()},$,$,.ELEMENT.,$,$,$)`);
  const storey = file.add(`IFCBUILDINGSTOREY('${id('storey')}',$,'Level 1',$,$,${file.placement()},$,$,.ELEMENT.,0.)`);
  file.rel('IFCRELAGGREGATES', 'project', `${project},(${site})`);
  file.rel('IFCRELAGGREGATES', 'site', `${site},(${building})`);
  file.rel('IFCRELAGGREGATES', 'building', `${building},(${storey})`);

  const concrete = file.add(`IFCMATERIAL('Concrete',$,$)`);
  const steel = file.add(`IFCMATERIAL('Steel',$,$)`);
  const timber = file.add(`IFCMATERIAL('Timber',$,$)`);
  const elements = [];
  const expected = [];
  const place = (key, ifcClass, name, at, shape, material, tail, extra = {}) => {
    const guid = id(key);
    const ref = file.add(`${ifcClass.toUpperCase()}('${guid}',$,${str(name)},$,$,${file.placement({ at, ...extra })},${shape},$,${tail})`);
    elements.push(ref);
    file.rel('IFCRELASSOCIATESMATERIAL', key, `(${ref}),${material}`);
    return { ref, guid };
  };

  const slab = place('slab', 'IfcSlab', 'Ground slab', [3000, 2000, -200], file.box(6000, 4000, 200), concrete, '.FLOOR.');
  expected.push({ globalId: slab.guid, ifcClass: 'IfcSlab', name: 'Ground slab', material: 'Concrete', quantities: [
    { kind: 'area', si: 24, basis: 'geometry' }, { kind: 'volume', si: 4.8, basis: 'geometry' }] });

  for (const [key, name, at, length, withQuantitySet] of [
    ['wall-north', 'North wall', [3000, 3900, 0], 6000, true],
    ['wall-south', 'South wall', [3000, 100, 0], 6000, true],
    ['wall-east', 'East wall', [5900, 2000, 0], 3600, false],
    ['wall-west', 'West wall', [100, 2000, 0], 3600, false],
  ]) {
    const alongY = key === 'wall-east' || key === 'wall-west';
    const wall = place(key, 'IfcWall', name, at, file.box(length, 200, 3000), concrete, '.STANDARD.',
      alongY ? { axis: [0, 0, 1], ref: [0, 1, 0] } : {});
    const area = (length / 1000) * 3;
    const volume = area * 0.2;
    if (withQuantitySet) {
      file.quantities(wall.ref, 'Qto_WallBaseQuantities', [
        ['length', 'Length', length], ['area', 'NetSideArea', area], ['volume', 'NetVolume', volume]]);
    }
    const basis = withQuantitySet ? 'quantity_set' : 'geometry';
    expected.push({ globalId: wall.guid, ifcClass: 'IfcWall', name, material: 'Concrete', quantities: [
      { kind: 'area', si: area, basis }, { kind: 'volume', si: volume, basis }] });
  }

  const column = place('column', 'IfcColumn', 'Centre column', [3000, 2000, 0], file.box(300, 300, 3000), concrete, '.COLUMN.');
  expected.push({ globalId: column.guid, ifcClass: 'IfcColumn', name: 'Centre column', material: 'Concrete', quantities: [
    { kind: 'length', si: 3, basis: 'geometry' }, { kind: 'volume', si: 0.27, basis: 'geometry' }] });

  const beam = place('beam', 'IfcBeam', 'Ridge beam', [0, 2000, 3200], file.box(400, 200, 6000), steel, '.BEAM.',
    { axis: [1, 0, 0], ref: [0, 0, 1] });
  file.quantities(beam.ref, 'Qto_BeamBaseQuantities', [['length', 'Length', 6000], ['volume', 'NetVolume', 0.48]]);
  expected.push({ globalId: beam.guid, ifcClass: 'IfcBeam', name: 'Ridge beam', material: 'Steel', quantities: [
    { kind: 'length', si: 6, basis: 'quantity_set' }, { kind: 'volume', si: 0.48, basis: 'quantity_set' }] });

  const doorGuid = id('door');
  const door = file.add(`IFCDOOR('${doorGuid}',$,'Entry door',$,$,${file.placement({ at: [1500, 100, 0] })},${file.box(900, 50, 2100)},$,2100.,900.,.DOOR.,.SINGLE_SWING_LEFT.,$)`);
  elements.push(door);
  file.rel('IFCRELASSOCIATESMATERIAL', 'door', `(${door}),${timber}`);
  expected.push({ globalId: doorGuid, ifcClass: 'IfcDoor', name: 'Entry door', material: 'Timber', quantities: [
    { kind: 'count', si: 1, basis: 'count' }] });

  file.rel('IFCRELCONTAINEDINSPATIALSTRUCTURE', 'storey', `${list(elements)},${storey}`);
  return {
    file,
    expected: {
      file: 'building-small.ifc', schema: 'IFC4', container: 'Level 1',
      lengthUnit: { name: 'MILLIMETRE', toMetres: 0.001 }, defaultUnitSystem: 'metric', elements: expected,
    },
  };
}

function utilityStormSewer() {
  const file = new StepFile('IFC4X3_ADD2', 'utility-storm-sewer');
  const project = startProject(file, 'Storm and sewer utility test model', imperialUnits(file, 'FOOT', FT));
  const id = (seed) => globalId(`${file.name}/${seed}`);
  const site = file.add(`IFCSITE('${id('site')}',$,'Utility corridor',$,$,${file.placement()},$,$,.ELEMENT.,$,$,$,$,$)`);
  file.rel('IFCRELAGGREGATES', 'project', `${project},(${site})`);

  const materials = {
    RCP: file.add(`IFCMATERIAL('Reinforced Concrete Pipe',$,$)`),
    HDPE: file.add(`IFCMATERIAL('HDPE',$,$)`),
    Concrete: file.add(`IFCMATERIAL('Precast Concrete',$,$)`),
  };
  const elements = [];
  const expected = [];
  const place = (guid, ifcClass, name, placement, shape, material, tail) => {
    const ref = file.add(`${ifcClass.toUpperCase()}('${guid}',$,${str(name)},$,${tail.objectType ?? '$'},${file.placement(placement)},${shape},$${tail.predefined ? `,${tail.predefined}` : ''})`);
    elements.push(ref);
    file.rel('IFCRELASSOCIATESMATERIAL', guid, `(${ref}),${materials[material]}`);
    return ref;
  };

  const pipeTypes = {};
  const pipeType = (name) => (pipeTypes[name] ??= { ref: file.add(`IFCPIPESEGMENTTYPE('${id(`type/${name}`)}',$,${str(name)},$,$,$,$,$,$,.RIGIDSEGMENT.)`), members: [] });
  const alongX = { axis: [1, 0, 0], ref: [0, 0, 1] };
  for (const pipe of [
    { key: 'storm-1', name: 'SD-1', type: '12" RCP Class III', material: 'RCP', size: '12"', radius: 0.5, length: 100, at: [0, 0, -6], dir: alongX, nominal: 1, quantitySet: true },
    { key: 'storm-2', name: 'SD-2', type: '12" RCP Class III', material: 'RCP', size: '12"', radius: 0.5, length: 150, at: [100, 0, -6], dir: alongX, nominal: 1, quantitySet: true },
    { key: 'sewer-1', name: 'SS-1', type: '8" HDPE SDR 17', material: 'HDPE', size: '8"', radius: 1 / 3, length: 80, at: [0, 20, -8], dir: { axis: [0.6, 0.8, -0.02], ref: [0.8, -0.6, 0] }, quantitySet: false },
    { key: 'sewer-2', guid: '2Pipe$Seg8inHDPE000001', name: 'SS-2', type: '8" HDPE SDR 17', material: 'HDPE', size: '8"', radius: 1 / 3, length: 45.5, at: [0, -20, -8], dir: alongX, quantitySet: true },
    { key: 'storm-stub', name: 'SD-3 stub', type: '12" RCP Class III', material: 'RCP', size: '12"', radius: 0.5, length: 0.5, at: [250, 0, -6], dir: alongX, nominal: 1, quantitySet: false },
  ]) {
    const guid = pipe.guid ?? id(pipe.key);
    const ref = place(guid, 'IfcPipeSegment', pipe.name, { at: pipe.at, ...pipe.dir }, file.tube(pipe.radius, 0.05, pipe.length), pipe.material, { predefined: '.RIGIDSEGMENT.' });
    pipeType(pipe.type).members.push(ref);
    if (pipe.quantitySet) file.quantities(ref, 'Qto_PipeSegmentBaseQuantities', [['length', 'Length', pipe.length]]);
    if (pipe.nominal) file.properties(ref, 'Pset_PipeSegmentTypeCommon', [['NominalDiameter', `IFCPOSITIVELENGTHMEASURE(${real(pipe.nominal)})`]]);
    expected.push({ globalId: guid, ifcClass: 'IfcPipeSegment', name: pipe.name, typeName: pipe.type, material: pipe.material, size: pipe.size, quantities: [
      { kind: 'length', si: pipe.length * FT, basis: pipe.quantitySet ? 'quantity_set' : 'geometry' }] });
  }
  for (const [name, type] of Object.entries(pipeTypes)) file.rel('IFCRELDEFINESBYTYPE', name, `${list(type.members)},${type.ref}`);

  const count = [{ kind: 'count', si: 1, basis: 'count' }];
  const bend = id('bend');
  place(bend, 'IfcPipeFitting', '8" HDPE 45 bend', { at: [48, 84, -9.6] }, file.tube(0.4, 0, 1), 'HDPE', { predefined: '.BEND.' });
  expected.push({ globalId: bend, ifcClass: 'IfcPipeFitting', name: '8" HDPE 45 bend', scope: 'Pipe fitting', material: 'HDPE', size: '8"', quantities: count });

  const manhole = id('manhole');
  place(manhole, 'IfcDistributionChamberElement', 'MH-1 48" manhole', { at: [100, 0, -8] }, file.tube(2, 0, 8), 'Concrete', { predefined: '.MANHOLE.' });
  expected.push({ globalId: manhole, ifcClass: 'IfcDistributionChamberElement', name: 'MH-1 48" manhole', scope: 'Manhole', material: 'Concrete', size: '48"', quantities: count });

  const basin = id('catch-basin');
  place(basin, 'IfcDistributionChamberElement', 'CB-1 catch basin', { at: [250, 0, -7] }, file.box(3, 3, 7), 'Concrete', { objectType: `'CATCHBASIN'`, predefined: '.USERDEFINED.' });
  expected.push({ globalId: basin, ifcClass: 'IfcDistributionChamberElement', name: 'CB-1 catch basin', scope: 'Catch basin', material: 'Concrete', quantities: count });

  const headwall = id('headwall');
  place(headwall, 'IfcCivilElement', 'Concrete headwall', { at: [-1, 0, -8] }, file.box(1, 6, 4), 'Concrete', {});
  expected.push({ globalId: headwall, ifcClass: 'IfcCivilElement', name: 'Concrete headwall', material: 'Concrete', quantities: [
    { kind: 'volume', si: 24 * FT ** 3, basis: 'geometry' }] });

  file.rel('IFCRELCONTAINEDINSPATIALSTRUCTURE', 'site', `${list(elements)},${site}`);
  return {
    file,
    expected: {
      file: 'utility-storm-sewer.ifc', schema: 'IFC4X3_ADD2', container: 'Utility corridor',
      lengthUnit: { name: 'FOOT', toMetres: FT }, defaultUnitSystem: 'imperial', elements: expected,
    },
  };
}

const DISPLAY = {
  metric: { length: ['m', 1], area: ['sq m', 1], volume: ['cu m', 1], count: ['ea', 1] },
  imperial: { length: ['ft', FT], area: ['sq ft', FT ** 2], volume: ['cu yd', CU_YD], count: ['ea', 1] },
};
const round = (n) => Number(n.toPrecision(12));

function withTotals(model) {
  const display = DISPLAY[model.defaultUnitSystem];
  const totals = {};
  for (const element of model.elements) {
    const key = [element.ifcClass, element.material, element.size ?? ''].join('|');
    const row = (totals[key] ??= { ifcClass: element.ifcClass, material: element.material, size: element.size ?? null, count: 0 });
    row.count += 1;
    for (const quantity of element.quantities) {
      const [unit, divisor] = display[quantity.kind];
      quantity.value = round(quantity.si / divisor);
      quantity.unit = unit;
      quantity.si = round(quantity.si);
      if (quantity.kind === 'count') continue;
      row[quantity.kind] = round((row[quantity.kind] ?? 0) + quantity.value);
      row[`${quantity.kind}Unit`] = unit;
    }
  }
  return { ...model, elementCount: model.elements.length, totalsByClassMaterialSize: Object.values(totals) };
}

mkdirSync(OUT, { recursive: true });
const models = [buildingSmall(), utilityStormSewer()];
for (const { file } of models) writeFileSync(join(OUT, `${file.name}.ifc`), file.text());
writeFileSync(join(OUT, 'expected-totals.json'), `${JSON.stringify({
  note: 'Hand-derived from the dimensions in scripts/generate-test-models.mjs, not from engine output. si values are metres, square metres, cubic metres or a count. Tolerance: exact for quantity_set and count, 0.5% for geometry.',
  geometryTolerance: 0.005,
  models: models.map(({ expected }) => withTotals(expected)),
}, null, 2)}\n`);
console.log(`wrote ${models.length} IFC files and expected-totals.json to ${OUT}`);
