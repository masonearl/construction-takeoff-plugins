# Shared IFC test models

These files are synthetic. `scripts/generate-test-models.mjs` writes them, and they contain no project, customer, or third-party data. They are under the MIT license of this repository, so other IFC readers and importers can reuse them.

| File | Schema | Length unit | License | Content |
|---|---|---|---|---|
| `building-small.ifc` | IFC4 | millimetre | MIT, synthetic | One storey with a slab, four walls, a column, a beam, and a door |
| `utility-storm-sewer.ifc` | IFC4X3_ADD2 | international foot | MIT, synthetic | Five pipes, a bend, a manhole, a catch basin, and a headwall |

To write the files again, run `npm run generate-test-models`. The output is deterministic.

## Expected totals

`expected-totals.json` lists every element by IFC GlobalId with its class, name, material, size, and quantities. Each quantity has the SI value (`si`), the value and unit in the default unit system of the file, and the basis. The file also has totals by class, material, and size.

The generator computes the expected values from the model dimensions. It does not run the engine. Compare `quantity_set` and `count` values exactly. Allow 0.5% on `geometry` values.

One pipe, `SS-2`, has the GlobalId `2Pipe$Seg8inHDPE000001`. Use it to test how a reader handles `$` in an id.

### `building-small.ifc`

| Element | Quantity | Basis | Arithmetic |
|---|---|---|---|
| Ground slab | 24 sq m, 4.8 cu m | geometry | 6 x 4 m, 0.2 m thick |
| North wall, South wall | 18 sq m and 3.6 cu m each | quantity set | 6 x 3 m, 0.2 m thick |
| East wall, West wall | 10.8 sq m and 2.16 cu m each | geometry | 3.6 x 3 m, 0.2 m thick |
| Centre column | 3 m, 0.27 cu m | geometry | 0.3 x 0.3 x 3 m |
| Ridge beam | 6 m, 0.48 cu m | quantity set | 0.2 x 0.4 x 6 m |
| Entry door | 1 ea | count | |

Totals: walls 57.6 sq m and 11.52 cu m, slab 24 sq m and 4.8 cu m.

### `utility-storm-sewer.ifc`

| Element | Material, size | Quantity | Basis |
|---|---|---|---|
| SD-1 | RCP, 12" | 100 ft | quantity set |
| SD-2 | RCP, 12" | 150 ft | quantity set |
| SD-3 stub | RCP, 12" | 0.5 ft | geometry. The stub is shorter than its diameter. |
| SS-1 | HDPE, 8" | 80 ft | geometry. The pipe is skewed in plan and sloped. |
| SS-2 | HDPE, 8" | 45.5 ft | quantity set |
| 8" HDPE 45 bend | HDPE, 8" | 1 ea | count |
| MH-1 48" manhole | Concrete, 48" | 1 ea | count |
| CB-1 catch basin | Concrete | 1 ea | count |
| Concrete headwall | Concrete | 24 cu ft (0.8889 cu yd) | geometry, 1 x 6 x 4 ft |

Totals: 12" RCP 250.5 ft, 8" HDPE 125.5 ft, one fitting, one manhole, one catch basin.
