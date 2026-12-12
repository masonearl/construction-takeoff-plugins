import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { modelPath } from './helpers.js';

test('the stdio MCP server lists six tools and runs a full takeoff', async () => {
  const client = new Client({ name: 'ifc-takeoff-test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../src/server.js', import.meta.url))],
  }));
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['close_model', 'export_quantities', 'export_takeoff_model', 'get_quantities', 'list_elements', 'load_ifc']);

    const loaded = await call('load_ifc', { path: modelPath('utility-storm-sewer.ifc') });
    assert.equal(loaded.schema, 'IFC4X3_ADD2');
    assert.equal(loaded.lengthUnit.name, 'FOOT');
    assert.equal(loaded.elementCountByClass.IfcPipeSegment, 5);

    const model_id = loaded.modelId;
    assert.equal((await call('list_elements', { model_id, ifc_class: 'IfcDistributionChamberElement' })).total, 2);
    const { rows } = await call('get_quantities', { model_id, group_by: ['material', 'size'], ifc_class: 'IfcPipeSegment' });
    assert.equal(rows.find((r) => r.group.material === 'RCP').quantities.length.value, 250.5);

    const dir = mkdtempSync(join(tmpdir(), 'ifc-takeoff-mcp-'));
    const rowsFile = await call('export_quantities', { model_id, format: 'csv', output_path: join(dir, 'quantities.csv') });
    assert.equal(rowsFile.rowCount, 9);
    const exported = await call('export_takeoff_model', { model_id, output_dir: dir });
    assert.ok(existsSync(exported.model) && existsSync(exported.manifest));
    assert.deepEqual(await call('close_model', { model_id }), { ok: true, closed: true });

    const afterClose = await client.callTool({ name: 'get_quantities', arguments: { model_id } });
    assert.equal(afterClose.isError, true);
    assert.match(afterClose.content[0].text, /No open model/);
  } finally {
    await client.close();
  }
});
