# Changelog

## Unreleased

- Added `ifc-takeoff/`, an IFC takeoff engine and stdio MCP server on web-ifc. It writes a GLB v2 plus `manifest.json` (formatVersion 1) model package and ships synthetic IFC test models with expected totals. The plugin packages and archives do not change.

## 0.1.7

- Listing and display names are takeoff.bid. Machine ids that reject dots use takeoff-bid.
- Local and remote MCP inventories are recorded separately. Matching names can mean different tools; this package ships the local companion only.
- Workflow guidance covers takeoff, then pay-item assignment, then an explicit estimate refresh. Newer 0.9.1-dev live helpers are documented only when that dump listed them.
- Minimum companion version is 0.9.1-dev.
- Archives are named takeoff-bid-{client}-0.1.7.

## 0.1.6

- Companion-aware guidance for reviewed plan import, scale proposals, paged reads, project metadata, gas-line tracing and the calculation library.
