import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { writeGlb } from './glb.js';
import { loadMapping, readIfc } from './ifc-model.js';
import { MANIFEST_LIMITS, buildManifest, manifestElementIds, validateManifest } from './manifest.js';
import { defaultUnitSystem, displayQuantity, groupQuantities, quantityRows, toCsv } from './quantities.js';

const models = new Map();

function model(id) {
  const found = models.get(id);
  if (!found) throw new Error(`No open model "${id}". Call load_ifc first.`);
  return found;
}

const countBy = (items, read) => items.reduce((counts, item) => ({ ...counts, [read(item)]: (counts[read(item)] ?? 0) + 1 }), {});
const outputDir = (id, dir) => resolve(dir ?? join(tmpdir(), 'ifc-takeoff', id));

function describe(element, unitSystem) {
  const { expressID, parts, quantities, rawMaterial, ...rest } = element;
  return { ...rest, hasGeometry: Boolean(parts), quantities: quantities.map((q) => displayQuantity(q, unitSystem)) };
}

export async function loadIfc({ path, mapping_path: mappingPath }) {
  const file = resolve(path);
  const loaded = await readIfc(file, loadMapping(mappingPath));
  const modelId = `ifc-${randomBytes(4).toString('hex')}`;
  const unitSystem = defaultUnitSystem(loaded.units);
  models.set(modelId, { ...loaded, file, unitSystem });
  return {
    modelId,
    file,
    schema: loaded.schema,
    lengthUnit: { name: loaded.units.length.name, toMetres: loaded.units.length.si },
    defaultUnitSystem: unitSystem,
    elementCount: loaded.elements.length,
    elementCountByClass: countBy(loaded.elements, (e) => e.ifcClass),
    warnings: loaded.warnings,
  };
}

function select(loaded, { ifc_class: ifcClass, name_contains: nameContains, property, property_value: propertyValue }) {
  const classes = ifcClass == null ? null : new Set([ifcClass].flat().map((c) => c.toLowerCase()));
  const needle = nameContains?.toLowerCase();
  return loaded.elements.filter((e) => (!classes || classes.has(e.ifcClass.toLowerCase()))
    && (!needle || e.name.toLowerCase().includes(needle) || (e.typeName ?? '').toLowerCase().includes(needle))
    && (!property || (Object.hasOwn(e.properties, property) && (propertyValue == null || String(e.properties[property]) === String(propertyValue)))));
}

export function listElements({ model_id: modelId, limit = 200, offset = 0, unit_system: unitSystem, ...filter }) {
  const loaded = model(modelId);
  const matched = select(loaded, filter);
  return {
    total: matched.length,
    offset,
    elements: matched.slice(offset, offset + limit).map((e) => describe(e, unitSystem ?? loaded.unitSystem)),
  };
}

export function getQuantities({ model_id: modelId, group_by: groupBy = ['class'], unit_system: unitSystem, ...filter }) {
  const loaded = model(modelId);
  const system = unitSystem ?? loaded.unitSystem;
  return { unitSystem: system, groupBy, rows: groupQuantities(select(loaded, filter), groupBy, system) };
}

export function exportQuantities({ model_id: modelId, format = 'csv', output_path: outputPath, unit_system: unitSystem }) {
  const loaded = model(modelId);
  const rows = quantityRows(loaded.elements, unitSystem ?? loaded.unitSystem);
  const path = resolve(outputPath ?? join(outputDir(modelId), `quantities.${format}`));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, format === 'csv' ? toCsv(rows) : `${JSON.stringify(rows, null, 2)}\n`);
  return { path, format, rowCount: rows.length };
}

export function exportTakeoffModel({ model_id: modelId, output_dir: dir, include_classes: includeClasses, unit_system: unitSystem, title }) {
  const loaded = model(modelId);
  const system = unitSystem ?? loaded.unitSystem;
  const selected = select(loaded, { ifc_class: includeClasses });
  const manifestIds = manifestElementIds(selected);
  const drawn = selected.map((e, i) => ({ ...e, id: manifestIds[i] })).filter((e) => e.parts);
  if (!drawn.length) throw new Error('No elements with geometry match this export.');
  if (drawn.length > MANIFEST_LIMITS.elements) {
    throw new Error(`${drawn.length} elements exceed the manifest limit of ${MANIFEST_LIMITS.elements}. Narrow the export with include_classes.`);
  }
  const glb = writeGlb(drawn);
  const manifest = buildManifest({ elements: drawn, glb, title: title ?? basename(loaded.file), unitSystem: system });
  const errors = validateManifest(manifest, glb);
  if (errors.length) throw new Error(`Manifest failed validation: ${errors.join('; ')}`);

  const out = outputDir(modelId, dir);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'model.glb'), glb);
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return {
    dir: out,
    model: join(out, 'model.glb'),
    manifest: join(out, 'manifest.json'),
    unitSystem: system,
    elementCount: drawn.length,
    assetSHA256: manifest.assetSHA256,
    skippedWithoutGeometry: selected.filter((e) => !e.parts).map((e) => e.globalId),
  };
}

export function closeModel({ model_id: modelId }) {
  return { ok: true, closed: models.delete(modelId) };
}
