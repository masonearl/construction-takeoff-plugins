#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { closeModel, exportQuantities, exportTakeoffModel, getQuantities, listElements, loadIfc } from './engine.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const modelId = z.string().describe('Model id returned by load_ifc.');
const unitSystem = z.enum(['imperial', 'metric']).optional().describe('Output units. Defaults to the system of the IFC length unit.');
const filter = {
  ifc_class: z.union([z.string(), z.array(z.string())]).optional().describe('IFC class or classes, for example IfcPipeSegment.'),
  name_contains: z.string().optional().describe('Case-insensitive text to find in the element or type name.'),
  property: z.string().optional().describe('Property key as <Pset>.<Name> that the element must have.'),
  property_value: z.union([z.string(), z.number(), z.boolean()]).optional().describe('Required value for the property.'),
};

const TOOLS = [
  {
    name: 'load_ifc',
    description: 'Open an IFC2x3, IFC4 or IFC4x3 file. Returns the model id, schema, length unit, element counts by IFC class and unit warnings.',
    input: {
      path: z.string().describe('Path to the .ifc file.'),
      mapping_path: z.string().optional().describe('Optional JSON file that overrides the material, size and scope mapping tables.'),
    },
    readOnly: true,
    run: loadIfc,
  },
  {
    name: 'list_elements',
    description: 'List elements with IFC GlobalId, class, name, type, spatial container, material, size, properties and quantities.',
    input: { model_id: modelId, ...filter, unit_system: unitSystem, limit: z.number().int().min(1).max(1000).optional(), offset: z.number().int().min(0).optional() },
    readOnly: true,
    run: listElements,
  },
  {
    name: 'get_quantities',
    description: 'Group quantities into a table: count (EA), length, area and volume. Each number states its basis: quantity_set, geometry or mixed.',
    input: {
      model_id: modelId,
      group_by: z.array(z.string()).min(1).optional().describe('Keys: class, scope, material, size, type, container, or property:<Pset>.<Name>. Default: ["class"].'),
      ...filter,
      unit_system: unitSystem,
    },
    readOnly: true,
    run: getQuantities,
  },
  {
    name: 'export_quantities',
    description: 'Write one row per element quantity to a CSV or JSON file. Returns the file path and row count.',
    input: { model_id: modelId, format: z.enum(['csv', 'json']).optional(), output_path: z.string().optional(), unit_system: unitSystem },
    readOnly: false,
    run: exportQuantities,
  },
  {
    name: 'export_takeoff_model',
    description: 'Write model.glb (GLB v2) and manifest.json (formatVersion 1) to a folder. Element ids are IFC GlobalIds.',
    input: {
      model_id: modelId,
      output_dir: z.string().optional().describe('Target folder. Defaults to a folder in the system temp directory.'),
      include_classes: z.array(z.string()).optional().describe('Only export these IFC classes.'),
      unit_system: unitSystem,
      title: z.string().min(1).max(200).optional(),
    },
    readOnly: false,
    run: exportTakeoffModel,
  },
  {
    name: 'close_model',
    description: 'Release a loaded model.',
    input: { model_id: modelId },
    readOnly: false,
    run: closeModel,
  },
];

const server = new McpServer({ name: 'ifc-takeoff', version });
for (const tool of TOOLS) {
  server.registerTool(
    tool.name,
    { description: tool.description, inputSchema: tool.input, annotations: { readOnlyHint: tool.readOnly, openWorldHint: false } },
    async (args) => {
      try {
        return { content: [{ type: 'text', text: JSON.stringify(await tool.run(args), null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    },
  );
}
await server.connect(new StdioServerTransport());
