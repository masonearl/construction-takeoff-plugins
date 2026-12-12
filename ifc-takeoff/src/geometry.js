function principalAxis(covariance) {
  const a = covariance.map((row) => [...row]);
  const vectors = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 32; sweep++) {
    let off = 0;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      off += Math.abs(a[p][q]);
      if (Math.abs(a[p][q]) < 1e-18) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.hypot(theta, 1));
      const c = 1 / Math.hypot(t, 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p];
        const akq = a[k][q];
        a[k][p] = c * akp - s * akq;
        a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k];
        const aqk = a[q][k];
        a[p][k] = c * apk - s * aqk;
        a[q][k] = s * apk + c * aqk;
        const vkp = vectors[k][p];
        const vkq = vectors[k][q];
        vectors[k][p] = c * vkp - s * vkq;
        vectors[k][q] = s * vkp + c * vkq;
      }
    }
    if (off < 1e-15) break;
  }
  const best = [0, 1, 2].reduce((m, i) => (a[i][i] > a[m][m] ? i : m), 0);
  return [vectors[0][best], vectors[1][best], vectors[2][best]];
}

function principalExtent(positions) {
  const count = positions.length / 3;
  const mean = [0, 0, 0];
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) mean[k] += positions[i + k] / count;
  const covariance = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < positions.length; i += 3) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) covariance[r][c] += (positions[i + r] - mean[r]) * (positions[i + c] - mean[c]);
    }
  }
  const axis = principalAxis(covariance);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const along = positions[i] * axis[0] + positions[i + 1] * axis[1] + positions[i + 2] * axis[2];
    min = Math.min(min, along);
    max = Math.max(max, along);
  }
  return max - min;
}

export function measureMesh(parts) {
  const faces = new Map();
  const all = [];
  let volume = 0;
  for (const { positions, indices } of parts) {
    for (const value of positions) all.push(value);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      const [ax, ay, az] = [positions[a], positions[a + 1], positions[a + 2]];
      const [bx, by, bz] = [positions[b], positions[b + 1], positions[b + 2]];
      const [cx, cy, cz] = [positions[c], positions[c + 1], positions[c + 2]];
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
      const doubleArea = Math.hypot(nx, ny, nz);
      if (doubleArea === 0) continue;
      const key = [nx, ny, nz].map((n) => Math.round((n / doubleArea) * 100)).join(',');
      faces.set(key, (faces.get(key) ?? 0) + doubleArea / 2);
    }
  }
  if (!all.length) return null;
  return {
    length: principalExtent(all),
    area: Math.max(0, ...faces.values()),
    volume: Math.abs(volume),
  };
}

export function collectMeshes(api, modelID) {
  const meshes = new Map();
  api.StreamAllMeshes(modelID, (flatMesh) => {
    const parts = [];
    for (let i = 0; i < flatMesh.geometries.size(); i++) {
      const placed = flatMesh.geometries.get(i);
      const geometry = api.GetGeometry(modelID, placed.geometryExpressID);
      const vertices = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize());
      const indices = Uint32Array.from(api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize()));
      geometry.delete();
      if (!indices.length) continue;
      const m = placed.flatTransformation;
      const positions = new Float64Array(vertices.length / 2);
      const normals = new Float32Array(vertices.length / 2);
      for (let v = 0, o = 0; v < vertices.length; v += 6, o += 3) {
        const [x, y, z, nx, ny, nz] = [vertices[v], vertices[v + 1], vertices[v + 2], vertices[v + 3], vertices[v + 4], vertices[v + 5]];
        positions[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
        positions[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        positions[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        const wx = m[0] * nx + m[4] * ny + m[8] * nz;
        const wy = m[1] * nx + m[5] * ny + m[9] * nz;
        const wz = m[2] * nx + m[6] * ny + m[10] * nz;
        const scale = Math.hypot(wx, wy, wz) || 1;
        normals[o] = wx / scale;
        normals[o + 1] = wy / scale;
        normals[o + 2] = wz / scale;
      }
      const { x: r, y: g, z: b, w: alpha } = placed.color;
      parts.push({ positions, normals, indices, color: [r, g, b, alpha] });
    }
    if (parts.length) meshes.set(flatMesh.expressID, parts);
  });
  return meshes;
}
