import { createHash, randomUUID } from 'node:crypto';
import { readGlbJson } from './glb.js';
import { displayQuantity } from './quantities.js';
import { MANIFEST_UNITS } from './tables.js';

export const MANIFEST_LIMITS = { elements: 20000, node: 99999, quantities: 8, questions: 1000, name: 200, text: 4000, basis: 2000 };

const KEY = /^[a-zA-Z0-9_.-]{1,120}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;

const BASIS_TEXT = {
  quantity_set: (q) => `IFC quantity set: ${q.source.split(', ').slice(1).join(', ')}.`,
  geometry: (q) => `Derived from model ${q.source.split(', ').slice(1).join(', ')}. Confirm against the drawings.`,
  count: () => 'One IFC element.',
};

const clip = (text, max) => [...text].slice(0, max).join('').trim();

export function manifestElementIds(elements) {
  const seen = new Set();
  return elements.map((element) => {
    let id = element.globalId.replaceAll('$', '-');
    if (!KEY.test(id) || seen.has(id)) id = `express-${element.expressID}`;
    seen.add(id);
    return id;
  });
}

export function buildManifest({ elements, glb, title, unitSystem }) {
  const geometryIDs = elements.filter((e) => e.quantities.some((q) => q.basis === 'geometry')).map((e) => e.id);
  const questions = [{
    id: 'scope',
    elementIDs: [],
    prompt: 'Check the model scope, the units, and the basis of each quantity against the drawings before you use these quantities.',
  }];
  if (geometryIDs.length) {
    questions.push({
      id: 'geometry-basis',
      elementIDs: geometryIDs,
      prompt: `${geometryIDs.length} element(s) had no IFC quantity set, so their quantities were derived from model geometry. Confirm these against the drawings.`,
    });
  }
  const classes = [...new Set(elements.map((e) => e.ifcClass))].sort();
  return {
    formatVersion: 1,
    id: randomUUID(),
    modelID: randomUUID(),
    projectID: randomUUID(),
    title: clip(title.trim(), MANIFEST_LIMITS.name),
    summary: `IFC takeoff model with ${elements.length} element(s) in ${unitSystem} units. Classes: ${classes.join(', ')}.`.slice(0, MANIFEST_LIMITS.text),
    assetSHA256: createHash('sha256').update(glb).digest('hex'),
    elements: elements.map((element, node) => ({
      id: element.id,
      node,
      name: clip(element.name, MANIFEST_LIMITS.name),
      scope: element.scope,
      source: [...new Set(element.quantities.map((q) => q.source))].join('; ').slice(0, MANIFEST_LIMITS.text),
      quantities: element.quantities.slice(0, MANIFEST_LIMITS.quantities).map((quantity) => {
        const { kind, value, unit } = displayQuantity(quantity, unitSystem);
        return { id: kind, kind, value, unit, basis: BASIS_TEXT[quantity.basis](quantity) };
      }),
    })),
    questions,
  };
}

function exactKeys(object, required, optional = []) {
  const keys = Object.keys(object ?? {});
  return required.every((k) => keys.includes(k)) && keys.every((k) => required.includes(k) || optional.includes(k));
}
const unique = (items) => new Set(items).size === items.length;
const boundedText = (v, max) => typeof v === 'string' && v.trim().length >= 1 && v.trim() === v && [...v].length <= max;

export function validateManifest(manifest, glb) {
  const errors = [];
  const check = (ok, message) => { if (!ok) errors.push(message); };
  const m = manifest ?? {};
  check(exactKeys(m, ['formatVersion', 'id', 'modelID', 'projectID', 'title', 'summary', 'assetSHA256', 'elements', 'questions'], ['baseRevisionID', 'baseReviewID']), 'manifest has missing or unknown fields');
  check(m.formatVersion === 1, 'formatVersion must be 1');
  for (const field of ['id', 'modelID', 'projectID']) check(UUID.test(m[field] ?? ''), `${field} must be a UUID`);
  check(boundedText(m.title, MANIFEST_LIMITS.name), 'title must be 1 to 200 characters');
  check(boundedText(m.summary, MANIFEST_LIMITS.text), 'summary must be 1 to 4000 characters');
  check(SHA256.test(m.assetSHA256 ?? ''), 'assetSHA256 must be 64 lowercase hex characters');

  const elements = Array.isArray(m.elements) ? m.elements : [];
  const questions = Array.isArray(m.questions) ? m.questions : [];
  check(Array.isArray(m.elements) && elements.length <= MANIFEST_LIMITS.elements, 'elements must be an array of at most 20000');
  check(Array.isArray(m.questions) && questions.length <= MANIFEST_LIMITS.questions, 'questions must be an array of at most 1000');
  for (const e of elements) {
    const label = `element ${e?.id}`;
    check(exactKeys(e, ['id', 'node', 'name', 'scope', 'source', 'quantities']), `${label}: missing or unknown fields`);
    check(KEY.test(e?.id ?? ''), `${label}: id must match [a-zA-Z0-9_.-]{1,120}`);
    check(Number.isInteger(e?.node) && e.node >= 0 && e.node <= MANIFEST_LIMITS.node, `${label}: node must be an integer from 0 to 99999`);
    check(boundedText(e?.name, MANIFEST_LIMITS.name), `${label}: name must be 1 to 200 characters`);
    check(boundedText(e?.scope, MANIFEST_LIMITS.name), `${label}: scope must be 1 to 200 characters`);
    check(typeof e?.source === 'string' && e.source.length <= MANIFEST_LIMITS.text, `${label}: source must be at most 4000 characters`);
    const quantities = Array.isArray(e?.quantities) ? e.quantities : [];
    check(Array.isArray(e?.quantities) && quantities.length <= MANIFEST_LIMITS.quantities, `${label}: at most 8 quantities`);
    check(unique(quantities.map((q) => q?.id)), `${label}: quantity ids must be unique`);
    for (const q of quantities) {
      check(exactKeys(q, ['id', 'kind', 'value', 'unit', 'basis']), `${label}: quantity has missing or unknown fields`);
      check(KEY.test(q?.id ?? ''), `${label}: quantity id must match [a-zA-Z0-9_.-]{1,120}`);
      check(MANIFEST_UNITS[q?.kind]?.includes(q?.unit), `${label}: unit "${q?.unit}" is not allowed for kind "${q?.kind}"`);
      check(Number.isFinite(q?.value) && q.value >= 0 && q.value <= 1e12, `${label}: value must be from 0 to 1e12`);
      check(q?.kind !== 'count' || Number.isInteger(q?.value), `${label}: count must be a whole number`);
      check(boundedText(q?.basis, MANIFEST_LIMITS.basis), `${label}: basis must be 1 to 2000 characters`);
    }
  }
  check(unique(elements.map((e) => e?.id)), 'element ids must be unique');
  check(unique(elements.map((e) => e?.node)), 'element nodes must be unique');
  check(unique(questions.map((q) => q?.id)), 'question ids must be unique');
  const ids = new Set(elements.map((e) => e?.id));
  for (const q of questions) {
    check(exactKeys(q, ['id', 'elementIDs', 'prompt']), `question ${q?.id}: missing or unknown fields`);
    check(KEY.test(q?.id ?? ''), `question ${q?.id}: id must match [a-zA-Z0-9_.-]{1,120}`);
    check(boundedText(q?.prompt, MANIFEST_LIMITS.text), `question ${q?.id}: prompt must be 1 to 4000 characters`);
    const refs = Array.isArray(q?.elementIDs) ? q.elementIDs : [];
    check(Array.isArray(q?.elementIDs) && unique(refs) && refs.every((id) => ids.has(id)), `question ${q?.id}: elementIDs must be unique and reference manifest elements`);
  }

  if (glb) {
    check(createHash('sha256').update(glb).digest('hex') === m.assetSHA256, 'assetSHA256 does not match the GLB');
    let json = null;
    try { json = readGlbJson(glb); } catch (error) { errors.push(error.message); }
    if (json) {
      check(json.asset?.version === '2.0' && !json.extensionsRequired?.length, 'GLB must be glTF 2.0 without required extensions');
      check((json.buffers ?? []).length <= 1 && (json.buffers ?? []).every((b) => b.uri === undefined), 'GLB must embed its single buffer');
      const visible = new Set();
      const visit = (index) => {
        if (visible.has(index)) return;
        visible.add(index);
        (json.nodes?.[index]?.children ?? []).forEach(visit);
      };
      (json.scenes?.[json.scene ?? 0]?.nodes ?? []).forEach(visit);
      for (const e of elements) {
        const node = json.nodes?.[e?.node];
        check(node && visible.has(e.node) && Number.isInteger(node.mesh), `element ${e?.id}: node ${e?.node} is not a visible mesh node`);
        check(node?.extras?.id === e?.id, `element ${e?.id}: glTF node extras.id does not match`);
      }
    }
  }
  return errors;
}
