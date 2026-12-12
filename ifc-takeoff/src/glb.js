const pad4 = (n) => (n + 3) & ~3;

export function writeGlb(elements) {
  const chunks = [];
  let byteLength = 0;
  const json = {
    asset: { version: '2.0', generator: 'ifc-takeoff' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  const materialIndex = new Map();

  const view = (typed, target) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    json.bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length, target });
    chunks.push(bytes, Buffer.alloc(pad4(bytes.length) - bytes.length));
    byteLength += pad4(bytes.length);
    return json.bufferViews.length - 1;
  };
  const material = (color) => {
    const key = color.join(',');
    if (!materialIndex.has(key)) {
      materialIndex.set(key, json.materials.length);
      json.materials.push({
        pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0, roughnessFactor: 0.9 },
        ...(color[3] < 1 ? { alphaMode: 'BLEND' } : {}),
      });
    }
    return materialIndex.get(key);
  };

  for (const element of elements) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const { positions } of element.parts) {
      for (let i = 0; i < positions.length; i++) {
        min[i % 3] = Math.min(min[i % 3], positions[i]);
        max[i % 3] = Math.max(max[i % 3], positions[i]);
      }
    }
    const origin = min.map((low, axis) => (low + max[axis]) / 2);
    const primitives = element.parts.map(({ positions, normals, indices, color }) => {
      const local = new Float32Array(positions.length);
      const low = [Infinity, Infinity, Infinity];
      const high = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < positions.length; i++) {
        local[i] = positions[i] - origin[i % 3];
        low[i % 3] = Math.min(low[i % 3], local[i]);
        high[i % 3] = Math.max(high[i % 3], local[i]);
      }
      const count = positions.length / 3;
      json.accessors.push(
        { bufferView: view(local, 34962), componentType: 5126, count, type: 'VEC3', min: low, max: high },
        { bufferView: view(normals, 34962), componentType: 5126, count, type: 'VEC3' },
        { bufferView: view(indices, 34963), componentType: 5125, count: indices.length, type: 'SCALAR' },
      );
      const base = json.accessors.length - 3;
      return { attributes: { POSITION: base, NORMAL: base + 1 }, indices: base + 2, material: material(color), mode: 4 };
    });
    json.meshes.push({ name: element.name, primitives });
    json.scenes[0].nodes.push(json.nodes.length);
    json.nodes.push({
      name: element.name,
      mesh: json.meshes.length - 1,
      translation: origin,
      extras: { id: element.id, globalId: element.globalId, ifcClass: element.ifcClass },
    });
  }

  json.buffers.push({ byteLength });
  const jsonBytes = Buffer.from(JSON.stringify(json));
  const jsonChunk = Buffer.concat([jsonBytes, Buffer.alloc(pad4(jsonBytes.length) - jsonBytes.length, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + byteLength, 8);
  const chunkHeader = (length, type) => {
    const head = Buffer.alloc(8);
    head.writeUInt32LE(length, 0);
    head.writeUInt32LE(type, 4);
    return head;
  };
  return Buffer.concat([header, chunkHeader(jsonChunk.length, 0x4e4f534a), jsonChunk, chunkHeader(byteLength, 0x004e4942), ...chunks]);
}

export function readGlbJson(bytes) {
  const u32 = (offset) => bytes.readUInt32LE(offset);
  if (bytes.length < 20 || u32(0) !== 0x46546c67 || u32(4) !== 2 || u32(8) !== bytes.length || u32(16) !== 0x4e4f534a) {
    throw new Error('Not a GLB v2 file.');
  }
  return JSON.parse(bytes.subarray(20, 20 + u32(12)).toString('utf8'));
}
