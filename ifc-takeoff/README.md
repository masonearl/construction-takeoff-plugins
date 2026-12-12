# ifc-takeoff

`ifc-takeoff` reads an IFC file with [web-ifc](https://github.com/ThatOpen/engine_web-ifc) and returns takeoff quantities. It also writes a 3D model package, `model.glb` plus `manifest.json`, that takeoff.bid can import. A stdio MCP server exposes the engine to AI clients.

The package is self-contained. It does not start the takeoff.bid app or its MCP companion, and it does not send data over the network.

## Install

You need Node.js 20 or later.

```sh
cd ifc-takeoff
npm ci
npm test
npm run demo
```

`npm run demo` starts the MCP server, loads `test-models/utility-storm-sewer.ifc`, prints the quantity table, and writes the export to a temp folder.

## Connect an MCP client

Add the server to the MCP configuration of your client. Replace the path with the absolute path of your checkout.

```json
{
	"mcpServers": {
		"ifc-takeoff": {
			"command": "node",
			"args": ["/absolute/path/to/construction-takeoff-plugins/ifc-takeoff/src/server.js"]
		}
	}
}
```

## Tools

Tool arguments use `snake_case`. Results use `camelCase`.

| Tool | Arguments | Result |
|---|---|---|
| `load_ifc` | `path`, optional `mapping_path` | `modelId`, `schema`, `lengthUnit` with `name` and `toMetres`, `defaultUnitSystem`, `elementCount`, `elementCountByClass`, `warnings` |
| `list_elements` | `model_id`, optional filters, `unit_system`, `limit`, `offset` | `total` and `elements`. Each element has `globalId`, `ifcClass`, `name`, `typeName`, `container`, `scope`, `material`, `size`, `properties`, `quantities` |
| `get_quantities` | `model_id`, optional `group_by`, filters, `unit_system` | `rows`. Each row has `group`, `count`, and `quantities` by kind with `value`, `unit`, `basis`, `byBasis` |
| `export_quantities` | `model_id`, optional `format` (`csv` or `json`), `output_path`, `unit_system` | `path`, `rowCount` |
| `export_takeoff_model` | `model_id`, optional `output_dir`, `include_classes`, `unit_system`, `title` | `dir`, `model`, `manifest`, `elementCount`, `assetSHA256`, `skippedWithoutGeometry` |
| `close_model` | `model_id` | `ok`, `closed` |

The filters are `ifc_class` (one exact class name or a list, so `IfcWall` does not match `IfcWallStandardCase`), `name_contains`, `property` (`<Pset>.<Name>`), and `property_value`.

`group_by` is a list of keys: `class`, `scope`, `material`, `size`, `type`, `container`, or `property:<Pset>.<Name>`. The default is `["class"]`.

`unit_system` is `imperial` (`ft`, `sq ft`, `cu yd`) or `metric` (`m`, `sq m`, `cu m`). The default follows the length unit of the IFC file. A file in feet or inches gives `imperial`.

When you omit `output_dir` or `output_path`, the engine writes to `ifc-takeoff/<modelId>/` in the system temp folder.

## Quantity rules

The engine reads IFC2x3, IFC4, and IFC4x3 files. It measures every `IfcElement` except openings, feature elements, and virtual elements.

`src/tables.js` maps each IFC class to a scope and to the quantity kinds that the engine measures. A class that is not in the table gets a count only.

| IFC class | Scope | Measured |
|---|---|---|
| `IfcPipeSegment` | Pipe | length |
| `IfcPipeFitting` | Pipe fitting | count |
| `IfcDistributionChamberElement` | Manhole, Catch basin, or Structure | count |
| `IfcCivilElement` | Civil | volume |
| `IfcWall`, `IfcSlab`, `IfcPavement`, `IfcCourse` | Wall, Slab, Pavement, Course | area, volume |
| `IfcBeam`, `IfcColumn`, `IfcMember`, `IfcPile` | Beam, Column, Member, Pile | length, volume |
| `IfcDoor`, `IfcWindow`, `IfcValve`, fittings | by class | count |

Every quantity records its basis:

- `quantity_set`: the value comes from an `IfcElementQuantity`, for example `Qto_PipeSegmentBaseQuantities.Length`. The engine uses a quantity set first.
- `geometry`: the element has no usable quantity set, so the engine measures the web-ifc mesh. Length is the extrusion depth when the body is one extruded solid with a circular profile, as for most pipes. Otherwise length is the extent of the mesh along its principal axis. Area is the largest planar face. Volume is the volume of the closed mesh.
- `count`: one element.

A grouped row reports `mixed` when it adds values with different bases, and `byBasis` gives the split.

The principal-axis length is too short for curved or multi-segment sweeps, and it is wrong for a segment that is shorter than its width. Review every `geometry` value against the drawings.

A quantity on the element takes priority over a quantity of the same kind on its type. The engine ignores a quantity-set value of zero.

`load_ifc` warns when the file has no length unit, when the length unit is the US survey foot, and when the file has no end marker.

### Material and size keys

The engine reduces each element to a `{material, size}` key so that a later step can match it to a pipe preset, for example `8"` and `HDPE`.

- Material comes from `IfcRelAssociatesMaterial`, then from the type name, then from the element name. `config/default-mapping.json` maps names to short keys such as `HDPE`, `PVC`, and `RCP`.
- Size comes from a property such as `NominalDiameter`, then from the type name or the element name, for example `8" HDPE SDR 17` or `DN200`.

To change the tables, pass `mapping_path` to `load_ifc`. The file can replace `materials`, `sizeProperties`, or `scopeRules`. Use `config/default-mapping.json` as the template.

## Output format: takeoff model package

`export_takeoff_model` writes two files to one folder.

### `model.glb`

- Binary glTF 2.0 (GLB version 2) with one embedded buffer. It has no external files, images, or required extensions.
- Units are metres. The Y axis points up, which is the glTF convention. IFC Z becomes glTF Y.
- Each element is one root node with one mesh. `translation` on the node is the centre of the element, and vertex positions are relative to that centre.
- Each node has `extras.id` equal to the manifest element `id`. It also has `extras.globalId` (the raw IFC GlobalId) and `extras.ifcClass`.

### `manifest.json` (formatVersion 1)

| Field | Type | Rule |
|---|---|---|
| `formatVersion` | number | Always `1`. |
| `id`, `modelID`, `projectID` | string | UUIDs. The engine writes random placeholders. The app that imports the package assigns the real project. |
| `title` | string | 1 to 200 characters. Defaults to the IFC file name. |
| `summary` | string | 1 to 4000 characters. |
| `assetSHA256` | string | SHA-256 of `model.glb` as 64 lowercase hex characters. |
| `elements` | array | At most 20000. |
| `elements[].id` | string | Unique. Matches `[a-zA-Z0-9_.-]{1,120}`. The IFC GlobalId, with each `$` written as `-`. |
| `elements[].node` | integer | Unique. Index of the glTF node for the element, 0 to 99999. |
| `elements[].name` | string | 1 to 200 characters. |
| `elements[].scope` | string | 1 to 200 characters, for example `Pipe` or `Manhole`. |
| `elements[].source` | string | At most 4000 characters, for example `IFC: IfcPipeSegment, Qto_PipeSegmentBaseQuantities.Length`. |
| `elements[].quantities` | array | At most 8. |
| `quantities[].id` | string | Unique in the element. The engine uses the kind. |
| `quantities[].kind` | string | `length`, `area`, `volume`, or `count`. |
| `quantities[].value` | number | 0 to 1e12. A count is a whole number. |
| `quantities[].unit` | string | `ft` or `m` for length. `sq ft` or `sq m` for area. `cu yd`, `cu ft`, or `cu m` for volume. `ea` for count. |
| `quantities[].basis` | string | 1 to 2000 characters that say how the value was measured. |
| `questions` | array | At most 1000. Each has a unique `id`, `elementIDs` that reference manifest elements, and a `prompt`. |

The engine always writes a `scope` question that asks the user to confirm model scope, units, and quantity basis. When any quantity is geometry-derived, it adds a `geometry-basis` question that lists those elements.

IFC GlobalIds use the characters `0-9A-Za-z_$`. The manifest id pattern does not allow `$`, so the engine writes `-` in its place. A GlobalId never contains `-`, so you can reverse the change. If an IFC file repeats a GlobalId, the later element gets the id `express-<expressID>`.

Elements without geometry are not in the package. `export_takeoff_model` returns their GlobalIds in `skippedWithoutGeometry`.

`validateManifest` in `src/manifest.js` checks every rule in this table against the manifest and the GLB. `export_takeoff_model` runs it before it writes the files, and `test/export.test.js` runs it on both test models.

Example element:

```json
{
	"id": "32460Aj7EU3A6VLJg5TTgy",
	"node": 2,
	"name": "SD-1",
	"scope": "Pipe",
	"source": "IFC: IfcPipeSegment, Qto_PipeSegmentBaseQuantities.Length",
	"quantities": [
		{ "id": "length", "kind": "length", "value": 100, "unit": "ft", "basis": "IFC quantity set: Qto_PipeSegmentBaseQuantities.Length." }
	]
}
```

## Test models

[`test-models/`](test-models/README.md) has two synthetic IFC files and `expected-totals.json`. Other IFC work can reuse them. The expected values come from the dimensions in the generator script, not from engine output.

## License

The code in this folder is under the MIT license in [LICENSE](LICENSE). [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists the dependencies. `web-ifc` is MPL-2.0 and stays an unmodified npm dependency.
