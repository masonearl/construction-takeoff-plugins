import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportTakeoffModel, loadIfc } from '../src/engine.js';
import { readGlbJson } from '../src/glb.js';
import { validateManifest } from '../src/manifest.js';
import { MANIFEST_UNITS } from '../src/tables.js';
import { expected, modelPath, near } from './helpers.js';

async function exportModel(file, options = {}) {
  const { modelId } = await loadIfc({ path: modelPath(file) });
  const result = exportTakeoffModel({ model_id: modelId, output_dir: mkdtempSync(join(tmpdir(), 'ifc-takeoff-export-')), ...options });
  return { result, glb: readFileSync(result.model), manifest: JSON.parse(readFileSync(result.manifest, 'utf8')) };
}

for (const want of expected.models) {
  test(`${want.file}: export_takeoff_model writes a valid GLB v2 and formatVersion 1 manifest`, async () => {
    const { glb, manifest } = await exportModel(want.file);
    assert.deepEqual(validateManifest(manifest, glb), []);

    assert.equal(glb.readUInt32LE(0), 0x46546c67);
    assert.equal(glb.readUInt32LE(4), 2);
    assert.equal(glb.readUInt32LE(8), glb.length);
    assert.equal(manifest.formatVersion, 1);
    assert.equal(manifest.assetSHA256, createHash('sha256').update(glb).digest('hex'));
    assert.equal(manifest.elements.length, want.elementCount);
    assert.equal(manifest.questions[0].id, 'scope');
    assert.match(manifest.questions[0].prompt, /model scope, the units, and the basis of each quantity/);

    const gltf = readGlbJson(glb);
    assert.equal(gltf.asset.version, '2.0');
    assert.equal(new Set(manifest.elements.map((e) => e.id)).size, want.elementCount);
    assert.equal(new Set(manifest.elements.map((e) => e.node)).size, want.elementCount);
    for (const element of manifest.elements) {
      const wanted = want.elements.find((e) => e.globalId.replaceAll('$', '-') === element.id);
      assert.ok(wanted, `manifest id ${element.id} is an IFC GlobalId`);
      assert.equal(gltf.nodes[element.node].extras.id, element.id);
      assert.equal(gltf.nodes[element.node].extras.globalId, wanted.globalId);
      assert.match(element.source, /^IFC: Ifc/);
      for (const quantity of element.quantities) {
        const hand = wanted.quantities.find((q) => q.kind === quantity.kind);
        assert.ok(MANIFEST_UNITS[quantity.kind].includes(quantity.unit));
        assert.equal(quantity.unit, hand.unit);
        assert.ok(near(quantity.value, hand.value, hand.basis));
        assert.ok(quantity.basis.length > 0);
      }
    }
    const geometryQuestion = manifest.questions.find((q) => q.id === 'geometry-basis');
    const geometryIds = want.elements.filter((e) => e.quantities.some((q) => q.basis === 'geometry')).map((e) => e.globalId.replaceAll('$', '-'));
    assert.deepEqual([...geometryQuestion.elementIDs].sort(), geometryIds.sort());
  });
}

test('a GlobalId with "$" becomes a manifest id with "-" and keeps the raw GlobalId on the node', async () => {
  const { glb, manifest } = await exportModel('utility-storm-sewer.ifc');
  const element = manifest.elements.find((e) => e.id === '2Pipe-Seg8inHDPE000001');
  assert.ok(element);
  assert.equal(readGlbJson(glb).nodes[element.node].extras.globalId, '2Pipe$Seg8inHDPE000001');
});

test('GLB positions are metres, Y-up, and each node sits at its element centre', async () => {
  const { glb, manifest } = await exportModel('utility-storm-sewer.ifc');
  const gltf = readGlbJson(glb);
  const pipe = gltf.nodes[manifest.elements.find((e) => e.name === 'SD-1').node];
  const position = gltf.accessors[gltf.meshes[pipe.mesh].primitives[0].attributes.POSITION];
  const size = position.max.map((high, axis) => high - position.min[axis]);
  assert.ok(near(size[0], 100 * 0.3048, 'geometry'));
  assert.ok(Math.abs(size[1] - 0.3048) < 0.01, 'the tessellated 12 inch circle is about 0.3048 m tall');
  assert.ok(near(pipe.translation[0], 50 * 0.3048, 'geometry'));
  assert.ok(near(pipe.translation[1], -6 * 0.3048, 'geometry'));
});

test('include_classes, unit_system and title shape the export', async () => {
  const { manifest, result } = await exportModel('utility-storm-sewer.ifc', { include_classes: ['IfcPipeSegment'], unit_system: 'metric', title: 'Pipes only' });
  assert.equal(result.elementCount, 5);
  assert.equal(manifest.title, 'Pipes only');
  assert.ok(manifest.elements.every((e) => e.quantities.every((q) => q.unit === 'm')));
  assert.ok(near(manifest.elements.find((e) => e.name === 'SD-2').quantities[0].value, 45.72));
});

test('a long element name with a space at the cut still exports', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-long-'));
  const longName = `${'A'.repeat(199)} tail that goes past the limit`;
  const file = join(dir, 'long.ifc');
  writeFileSync(file, readFileSync(modelPath('building-small.ifc'), 'utf8').replace("'Ground slab'", `'${longName}'`));
  const { modelId } = await loadIfc({ path: file });
  const result = exportTakeoffModel({ model_id: modelId, output_dir: dir, title: `${'T'.repeat(199)} x y` });
  const manifest = JSON.parse(readFileSync(result.manifest, 'utf8'));
  assert.equal(manifest.elements.find((e) => e.name.startsWith('AAA')).name, 'A'.repeat(199));
  assert.equal(manifest.title, 'T'.repeat(199));

  const emoji = join(dir, 'emoji.ifc');
  writeFileSync(emoji, readFileSync(modelPath('building-small.ifc'), 'utf8').replace("'Ground slab'", `'${'B'.repeat(199)}\\X2\\D83DDE00\\X0\\ more'`));
  const second = await loadIfc({ path: emoji });
  const written = readFileSync(exportTakeoffModel({ model_id: second.modelId, output_dir: join(dir, 'emoji') }).manifest, 'utf8');
  assert.ok(!/\\ud83d(?!\\ude00)/i.test(written) && written.isWellFormed());
});

test('validateManifest rejects broken manifests', async () => {
  const { glb, manifest } = await exportModel('building-small.ifc');
  const broken = (change) => {
    const copy = structuredClone(manifest);
    change(copy);
    return validateManifest(copy, glb).join('\n');
  };
  assert.match(broken((m) => { m.formatVersion = 2; }), /formatVersion must be 1/);
  assert.match(broken((m) => { m.elements[1].id = m.elements[0].id; }), /element ids must be unique/);
  assert.match(broken((m) => { m.elements[1].node = m.elements[0].node; }), /element nodes must be unique/);
  assert.match(broken((m) => { m.elements[0].id = 'has$dollar'; }), /id must match/);
  assert.match(broken((m) => { m.elements[0].quantities[0].unit = 'yd'; }), /is not allowed for kind/);
  assert.match(broken((m) => { m.elements.find((e) => e.name === 'Entry door').quantities[0].value = 1.5; }), /whole number/);
  assert.match(broken((m) => { m.elements[0].quantities[0].value = -1; }), /value must be from 0/);
  assert.match(broken((m) => { m.elements[0].extra = true; }), /missing or unknown fields/);
  assert.match(broken((m) => { m.projectID = 'project-1'; }), /projectID must be a UUID/);
  assert.match(broken((m) => { m.assetSHA256 = '0'.repeat(64); }), /does not match the GLB/);
  assert.match(broken((m) => { m.questions[0].elementIDs = ['missing']; }), /reference manifest elements/);
  assert.match(broken((m) => { m.elements[0].node = 9999; }), /not a visible mesh node/);
});
