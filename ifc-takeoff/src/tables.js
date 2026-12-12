export const FOOT = 0.3048;
export const CUBIC_YARD = 0.764554857984;

export const SI_PREFIX = {
  EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 10,
  DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9, PICO: 1e-12,
};

export const UNIT_KIND = {
  LENGTHUNIT: { kind: 'length', power: 1 },
  AREAUNIT: { kind: 'area', power: 2 },
  VOLUMEUNIT: { kind: 'volume', power: 3 },
};

export const UNIT_SYSTEMS = {
  imperial: {
    length: { unit: 'ft', si: FOOT },
    area: { unit: 'sq ft', si: FOOT ** 2 },
    volume: { unit: 'cu yd', si: CUBIC_YARD },
    count: { unit: 'ea', si: 1 },
  },
  metric: {
    length: { unit: 'm', si: 1 },
    area: { unit: 'sq m', si: 1 },
    volume: { unit: 'cu m', si: 1 },
    count: { unit: 'ea', si: 1 },
  },
};

export const MANIFEST_UNITS = {
  length: ['ft', 'm'],
  area: ['sq ft', 'sq m'],
  volume: ['cu yd', 'cu ft', 'cu m'],
  count: ['ea'],
};

export const QUANTITY_SET_NAMES = {
  length: ['Length', 'NetLength', 'GrossLength'],
  area: ['NetSideArea', 'NetArea', 'NetSurfaceArea', 'GrossSideArea', 'GrossArea', 'GrossSurfaceArea', 'NetFootprintArea', 'GrossFootprintArea', 'Area'],
  volume: ['NetVolume', 'GrossVolume', 'Volume'],
};

export const QUANTITY_VALUE_FIELD = {
  IfcQuantityLength: { kind: 'length', field: 'LengthValue' },
  IfcQuantityArea: { kind: 'area', field: 'AreaValue' },
  IfcQuantityVolume: { kind: 'volume', field: 'VolumeValue' },
};

export const GEOMETRY_METHOD = {
  length: 'principal axis extent of the mesh',
  area: 'largest planar face',
  volume: 'closed mesh volume',
};

const linear = ['length'];
const linearSolid = ['length', 'volume'];
const planar = ['area', 'volume'];
const solid = ['volume'];
const each = ['count'];

export const CLASS_REGISTRY = {
  IfcPipeSegment: { scope: 'Pipe', measure: linear },
  IfcPipeFitting: { scope: 'Pipe fitting', measure: each },
  IfcDistributionChamberElement: { scope: 'Structure', measure: each },
  IfcCivilElement: { scope: 'Civil', measure: solid },
  IfcDuctSegment: { scope: 'Duct', measure: linear },
  IfcDuctFitting: { scope: 'Duct fitting', measure: each },
  IfcCableSegment: { scope: 'Cable', measure: linear },
  IfcCableCarrierSegment: { scope: 'Cable carrier', measure: linear },
  IfcValve: { scope: 'Valve', measure: each },
  IfcWall: { scope: 'Wall', measure: planar },
  IfcWallStandardCase: { scope: 'Wall', measure: planar },
  IfcSlab: { scope: 'Slab', measure: planar },
  IfcRoof: { scope: 'Roof', measure: ['area'] },
  IfcCovering: { scope: 'Covering', measure: ['area'] },
  IfcPlate: { scope: 'Plate', measure: ['area'] },
  IfcCurtainWall: { scope: 'Curtain wall', measure: ['area'] },
  IfcBeam: { scope: 'Beam', measure: linearSolid },
  IfcColumn: { scope: 'Column', measure: linearSolid },
  IfcMember: { scope: 'Member', measure: linearSolid },
  IfcPile: { scope: 'Pile', measure: linearSolid },
  IfcFooting: { scope: 'Footing', measure: solid },
  IfcDoor: { scope: 'Door', measure: each },
  IfcWindow: { scope: 'Window', measure: each },
  IfcPavement: { scope: 'Pavement', measure: planar },
  IfcCourse: { scope: 'Course', measure: planar },
  IfcKerb: { scope: 'Kerb', measure: linear },
  IfcRail: { scope: 'Rail', measure: linear },
  IfcEarthworksFill: { scope: 'Earthworks fill', measure: solid },
  IfcEarthworksCut: { scope: 'Earthworks cut', measure: solid },
};

export const EXCLUDED_CLASSES = new Set([
  'IfcOpeningElement', 'IfcOpeningStandardCase', 'IfcVoidingFeature', 'IfcProjectionElement',
  'IfcSurfaceFeature', 'IfcFeatureElement', 'IfcFeatureElementAddition', 'IfcFeatureElementSubtraction',
  'IfcVirtualElement',
]);

export function classEntry(ifcClass) {
  return CLASS_REGISTRY[ifcClass] ?? { scope: ifcClass.replace(/^Ifc/, '').replace(/([a-z])([A-Z])/g, '$1 $2'), measure: each };
}
