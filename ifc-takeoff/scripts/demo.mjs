#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const ifc = resolve(process.argv[2] ?? join(root, 'test-models', 'utility-storm-sewer.ifc'));
const out = resolve(process.argv[3] ?? join(tmpdir(), 'ifc-takeoff-demo'));

const client = new Client({ name: 'ifc-takeoff-demo', version: '0.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(root, 'src', 'server.js')] }));
const call = async (name, args) => {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
};
const cell = (total) => (total ? `${total.value} ${total.unit} (${total.basis})` : '');

const { tools } = await client.listTools();
console.log(`$ tools/list\n${tools.map((t) => t.name).join(', ')}\n`);

const loaded = await call('load_ifc', { path: ifc });
console.log(`$ load_ifc ${ifc}`);
console.log(`schema ${loaded.schema}, length unit ${loaded.lengthUnit.name} (${loaded.lengthUnit.toMetres} m), ${loaded.elementCount} elements`);
console.log(`${JSON.stringify(loaded.elementCountByClass)}\n`);

const model_id = loaded.modelId;
const { rows, unitSystem } = await call('get_quantities', { model_id, group_by: ['scope', 'material', 'size'] });
console.log(`$ get_quantities group_by scope, material, size (${unitSystem})`);
console.table(rows.map((r) => ({
  scope: r.group.scope, material: r.group.material, size: r.group.size ?? '', count: r.count,
  length: cell(r.quantities.length), area: cell(r.quantities.area), volume: cell(r.quantities.volume),
})));

const csv = await call('export_quantities', { model_id, format: 'csv', output_path: join(out, 'quantities.csv') });
console.log(`\n$ export_quantities\n${csv.rowCount} rows in ${csv.path}\n`);

const exported = await call('export_takeoff_model', { model_id, output_dir: out });
const manifest = JSON.parse(readFileSync(exported.manifest, 'utf8'));
console.log(`$ export_takeoff_model\n${exported.model}\n${exported.manifest}`);
console.log(`formatVersion ${manifest.formatVersion}, ${manifest.elements.length} elements, assetSHA256 ${manifest.assetSHA256}`);
console.log(JSON.stringify(manifest.elements[0], null, 2));

console.log(`\n$ close_model\n${JSON.stringify(await call('close_model', { model_id }))}`);
await client.close();
