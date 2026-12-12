import { readFileSync } from 'node:fs';
import * as WebIFC from 'web-ifc';
import { collectMeshes, measureMesh } from './geometry.js';
import {
  EXCLUDED_CLASSES, FOOT, GEOMETRY_METHOD, QUANTITY_SET_NAMES, QUANTITY_VALUE_FIELD,
  SI_PREFIX, UNIT_KIND, classEntry,
} from './tables.js';

const DEFAULT_MAPPING = JSON.parse(readFileSync(new URL('../config/default-mapping.json', import.meta.url), 'utf8'));

let apiPromise;
function webIfc() {
  apiPromise ??= (async () => {
    const api = new WebIFC.IfcAPI();
    await api.Init();
    return api;
  })();
  return apiPromise;
}

const value = (field) => field?.value ?? field?._representationValue ?? null;
const text = (field) => {
  const v = value(field);
  return typeof v === 'string' && v.trim() ? v.trim() : null;
};

function unitToSi(unit) {
  const type = value(unit?.UnitType);
  const power = UNIT_KIND[type]?.power;
  if (!power) return null;
  if (unit.ConversionFactor) {
    const base = unitToSi(unit.ConversionFactor.UnitComponent);
    const factor = Number(value(unit.ConversionFactor.ValueComponent));
    return base && Number.isFinite(factor) ? { name: text(unit.Name) ?? type, si: factor * base.si } : null;
  }
  const prefix = value(unit.Prefix);
  const name = value(unit.Name);
  if (typeof name !== 'string' || !name.endsWith('METRE')) return null;
  return { name: `${prefix ?? ''}${name}`, si: (prefix ? SI_PREFIX[prefix] : 1) ** power };
}

function readUnits(api, modelID, warnings) {
  const units = {};
  const assignments = api.GetLineIDsWithType(modelID, WebIFC.IFCUNITASSIGNMENT);
  if (assignments.size()) {
    for (const unit of api.GetLine(modelID, assignments.get(0), true).Units ?? []) {
      const kind = UNIT_KIND[value(unit?.UnitType)]?.kind;
      const parsed = kind && unitToSi(unit);
      if (parsed) units[kind] = parsed;
    }
  }
  if (!units.length) {
    units.length = { name: 'METRE', si: 1 };
    warnings.push('No length unit found in the IFC file. Assumed metres; confirm before using quantities.');
  }
  const { name, si } = units.length;
  if (/survey/i.test(name) || Math.abs(si - 1200 / 3937) < 1e-9) {
    warnings.push(`Length unit "${name}" is the US survey foot (${si} m). It differs from the international foot by 2 parts per million.`);
  }
  units.area ??= { name: `${name}^2`, si: si ** 2 };
  units.volume ??= { name: `${name}^3`, si: si ** 3 };
  return units;
}

function indexRelations(api, modelID, type, relatedField, relatingField) {
  const index = new Map();
  const ids = api.GetLineIDsWithType(modelID, type, true);
  for (let i = 0; i < ids.size(); i++) {
    const relation = api.GetLine(modelID, ids.get(i));
    const relating = value(relation[relatingField]);
    if (relating == null) continue;
    for (const related of relation[relatedField] ?? []) {
      const list = index.get(related.value) ?? [];
      list.push(relating);
      index.set(related.value, list);
    }
  }
  return index;
}

function materialName(api, modelID, expressID) {
  const line = api.GetLine(modelID, expressID, true);
  const nested = line.ForLayerSet?.MaterialLayers?.[0]?.Material
    ?? line.MaterialLayers?.[0]?.Material
    ?? line.ForProfileSet?.MaterialProfiles?.[0]?.Material
    ?? line.MaterialProfiles?.[0]?.Material
    ?? line.MaterialConstituents?.[0]?.Material
    ?? line.Materials?.[0];
  return text(nested?.Name) ?? text(line.Name);
}

function materialKey(mapping, candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const lower = candidate.toLowerCase();
    const hit = mapping.materials.find((m) => m.match.some((term) => new RegExp(`(^|[^a-z])${term}([^a-z]|$)`).test(lower)));
    if (hit) return hit.key;
  }
  return candidates[0] ?? null;
}

const formatNumber = (n) => String(Number(n.toFixed(3)));

function sizeOf(mapping, properties, names, units) {
  for (const wanted of mapping.sizeProperties) {
    const hit = Object.entries(properties).find(([key]) => key.split('.').pop() === wanted);
    if (!hit) continue;
    const [, raw] = hit;
    if (typeof raw === 'number' && raw > 0) {
      const metres = raw * units.length.si;
      const imperial = Math.abs(units.length.si - FOOT) < 1e-3 || Math.abs(units.length.si - FOOT / 12) < 1e-4;
      return imperial ? `${formatNumber(metres / (FOOT / 12))}"` : `${formatNumber(metres * 1000)} mm`;
    }
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  for (const name of names) {
    if (!name) continue;
    const inches = name.match(/(\d+(?:\.\d+)?)\s*(?:"|''|-?\s*in(?:ch(?:es)?)?\b)/i);
    if (inches) return `${formatNumber(Number(inches[1]))}"`;
    const millimetres = name.match(/(?:\bDN\s*(\d+)\b)|(?:(\d+(?:\.\d+)?)\s*mm\b)/i);
    if (millimetres) return `${formatNumber(Number(millimetres[1] ?? millimetres[2]))} mm`;
  }
  return null;
}

function scopeOf(mapping, ifcClass, element) {
  const matches = (pattern, subject) => subject != null && new RegExp(pattern, 'i').test(subject);
  const rule = mapping.scopeRules.find((r) => r.ifcClass === ifcClass
    && (r.predefinedType === undefined || r.predefinedType === element.predefinedType)
    && (r.namePattern === undefined || matches(r.namePattern, element.name))
    && (r.objectTypePattern === undefined || matches(r.objectTypePattern, element.objectType)));
  return rule?.scope ?? classEntry(ifcClass).scope;
}

function readPropertyDefinitions(api, modelID, definitionIDs, units) {
  const properties = {};
  const quantitySets = [];
  for (const id of definitionIDs) {
    const set = api.GetLine(modelID, id, true);
    const setName = text(set.Name) ?? `#${id}`;
    for (const property of set.HasProperties ?? []) {
      const name = text(property?.Name);
      const nominal = value(property?.NominalValue);
      if (name && nominal != null) properties[`${setName}.${name}`] = nominal;
    }
    for (const quantity of set.Quantities ?? []) {
      const entry = QUANTITY_VALUE_FIELD[quantity?.constructor?.name];
      const amount = entry && Number(value(quantity[entry.field]));
      if (!entry || !Number.isFinite(amount) || amount <= 0) continue;
      const unit = (quantity.Unit && unitToSi(quantity.Unit)) || units[entry.kind];
      quantitySets.push({ kind: entry.kind, name: text(quantity.Name), setName, si: amount * unit.si });
    }
  }
  return { properties, quantitySets };
}

const CIRCULAR_PROFILES = new Set(['IfcCircleProfileDef', 'IfcCircleHollowProfileDef']);

function circularExtrusionDepth(api, modelID, line, units) {
  if (line.Representation == null) return null;
  const shape = api.GetLine(modelID, line.Representation.value, true);
  const items = (shape?.Representations ?? []).flatMap((representation) => representation?.Items ?? []);
  const [solid] = items;
  if (items.length !== 1 || solid?.constructor?.name !== 'IfcExtrudedAreaSolid') return null;
  if (!CIRCULAR_PROFILES.has(solid.SweptArea?.constructor?.name)) return null;
  const depth = Number(value(solid.Depth));
  return depth > 0 ? depth * units.length.si : null;
}

function measure(ifcClass, own, inherited, mesh, readDepth) {
  const quantities = [];
  const gaps = [];
  for (const kind of classEntry(ifcClass).measure) {
    if (kind === 'count') {
      quantities.push({ kind, si: 1, basis: 'count', source: `IFC: ${ifcClass}, one element` });
      continue;
    }
    const pick = (sets) => QUANTITY_SET_NAMES[kind]
      .map((name) => sets.find((q) => q.kind === kind && q.name === name))
      .find(Boolean);
    const fromSet = pick(own) ?? pick(inherited);
    const depth = fromSet || kind !== 'length' ? null : readDepth();
    if (fromSet) {
      quantities.push({ kind, si: fromSet.si, basis: 'quantity_set', source: `IFC: ${ifcClass}, ${fromSet.setName}.${fromSet.name}` });
    } else if (depth) {
      quantities.push({ kind, si: depth, basis: 'geometry', source: `IFC: ${ifcClass}, geometry (extrusion depth of a circular profile)` });
    } else if (mesh) {
      quantities.push({ kind, si: mesh[kind], basis: 'geometry', source: `IFC: ${ifcClass}, geometry (${GEOMETRY_METHOD[kind]})` });
    } else {
      gaps.push(kind);
    }
  }
  return { quantities, gaps };
}

export function loadMapping(path) {
  if (!path) return DEFAULT_MAPPING;
  return { ...DEFAULT_MAPPING, ...JSON.parse(readFileSync(path, 'utf8')) };
}

export async function readIfc(path, mapping = DEFAULT_MAPPING) {
  const bytes = readFileSync(path);
  if (!bytes.includes('ISO-10303-21')) {
    throw new Error(`${path} is not an IFC STEP file. Expected an ISO-10303-21 header.`);
  }
  const api = await webIfc();
  let modelID;
  try {
    modelID = api.OpenModel(new Uint8Array(bytes));
  } catch (error) {
    throw new Error(`web-ifc could not open ${path}: ${error.message}`, { cause: error });
  }
  if (modelID < 0) throw new Error(`web-ifc could not open ${path}`);
  try {
    const warnings = [];
    if (!bytes.includes('END-ISO-10303-21')) {
      warnings.push('The file has no END-ISO-10303-21 marker. It may be truncated, so elements can be missing.');
    }
    const units = readUnits(api, modelID, warnings);
    const meshes = collectMeshes(api, modelID);
    const definitions = indexRelations(api, modelID, WebIFC.IFCRELDEFINESBYPROPERTIES, 'RelatedObjects', 'RelatingPropertyDefinition');
    const types = indexRelations(api, modelID, WebIFC.IFCRELDEFINESBYTYPE, 'RelatedObjects', 'RelatingType');
    const materials = indexRelations(api, modelID, WebIFC.IFCRELASSOCIATESMATERIAL, 'RelatedObjects', 'RelatingMaterial');
    const containers = indexRelations(api, modelID, WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE, 'RelatedElements', 'RelatingStructure');

    const elements = [];
    const ids = api.GetLineIDsWithType(modelID, WebIFC.IFCELEMENT, true);
    for (let i = 0; i < ids.size(); i++) {
      const expressID = ids.get(i);
      const line = api.GetLine(modelID, expressID);
      const ifcClass = api.GetNameFromTypeCode(line.type);
      if (EXCLUDED_CLASSES.has(ifcClass)) continue;

      const typeID = types.get(expressID)?.[0];
      const type = typeID == null ? null : api.GetLine(modelID, typeID);
      const typeSets = (type?.HasPropertySets ?? []).map((ref) => ref.value);
      const own = readPropertyDefinitions(api, modelID, definitions.get(expressID) ?? [], units);
      const inherited = readPropertyDefinitions(api, modelID, typeSets, units);
      const properties = { ...inherited.properties, ...own.properties };
      const materialID = materials.get(expressID)?.[0] ?? (typeID == null ? undefined : materials.get(typeID)?.[0]);
      const rawMaterial = materialID == null ? null : materialName(api, modelID, materialID);
      const containerID = containers.get(expressID)?.[0];
      const parts = meshes.get(expressID) ?? null;

      const element = {
        expressID,
        globalId: text(line.GlobalId) ?? `express-${expressID}`,
        ifcClass,
        name: text(line.Name) ?? `${ifcClass} #${expressID}`,
        typeName: text(type?.Name),
        objectType: text(line.ObjectType),
        predefinedType: text(line.PredefinedType),
        container: containerID == null ? null : text(api.GetLine(modelID, containerID).Name),
        rawMaterial,
        properties,
        parts,
      };
      element.material = materialKey(mapping, [rawMaterial, element.typeName, element.name]);
      element.size = sizeOf(mapping, properties, [element.typeName, element.name], units);
      element.scope = scopeOf(mapping, ifcClass, element);
      const { quantities, gaps } = measure(ifcClass, own.quantitySets, inherited.quantitySets, parts && measureMesh(parts), () => circularExtrusionDepth(api, modelID, line, units));
      element.quantities = quantities;
      if (gaps.length) warnings.push(`${ifcClass} "${element.name}" (${element.globalId}) has no quantity set and no geometry for: ${gaps.join(', ')}.`);
      elements.push(element);
    }
    return { schema: api.GetModelSchema(modelID), units, elements, warnings };
  } catch (error) {
    throw new Error(`web-ifc could not read ${path}: ${error.message}`, { cause: error });
  } finally {
    api.CloseModel(modelID);
  }
}
