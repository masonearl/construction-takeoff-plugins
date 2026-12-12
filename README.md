# takeoff.bid plugins

Plugin distribution source for construction takeoffs and estimating in Cursor, Grok Bot, Codex, Claude Code/Cowork, and Claude Desktop. This repository contains workflow instructions, client manifests and launchers. The takeoff.bid app and MCP companion are separately installed and licensed.

**Release candidate: packages prepared; no public directory listing or host certification yet.** macOS local sessions only. Installing a plugin does not install takeoff.bid. Cloud agents, Grok Bot cloud sessions, and Cowork sandbox access to the Mac companion have not been verified.

## Requirements and setup

1. Install [takeoff.bid for Mac](https://apps.apple.com/us/app/construction-takeoff/id6751007895?mt=12). Open **3D Model → AI tools**, export AI setup, and follow its companion installation instructions. This installs `~/.local/bin/takeoff-mcp` with its runtime. The app is a separately licensed prerequisite. Plugin workflows require a build with AI setup/companion export; compatibility with the current App Store release still needs verification.
2. Save a project in the Takeoff project library. Unsaved changes are not visible to the companion.
3. Install the client package below. For Desktop, choose the saved project library directory when prompted. Other clients use the companion's configured/default library (`TAKEOFF_PROJECTS_DIR` can override it in a local launch environment).
4. Reload the client. Ask: “Use takeoff.bid health and capabilities, then list my saved projects. Do not make changes.”

| Client | Package | Preview installation |
|---|---|---|
| Cursor | `packages/cursor` | Copy this directory into `~/.cursor/plugins/local/takeoff.bid` after backing up any existing plugin; reload Cursor. Public marketplace submission uses this repository's catalog. |
| Grok Bot | `packages/grok-bot` | Install the takeoff.bid companion first. Then install this Cursor-format plugin from `packages/grok-bot` or via Cursor Marketplace / Grok Bot Plugins once public. Grok Bot uses `.cursor-plugin/plugin.json` (no separate grok-only schema). Cloud-only Grok Bot sessions cannot reach the Mac companion without a separately supported bridge. |
| Claude Code | `packages/claude` | From the repository: `claude plugin marketplace add .` then `claude plugin install takeoff-bid@takeoff-bid-plugins`. |
| Claude Cowork | Same Claude plugin | Intended for the plugin directory; host access to the separately installed Mac companion still needs verification. |
| Codex | `packages/codex` | From the repository: `codex plugin marketplace add .` then `codex plugin add takeoff-bid@takeoff-bid-plugins`. Public directory submission is blocked on remote MCP or approved local support. |
| Claude Desktop chat | `dist/takeoff-bid-desktop-0.1.7.mcpb` | Open Desktop Settings → Extensions and install the bundle; set the project directory. Optional local installer only; new Desktop extension directory listings are deprecated. It exposes tools but does not install the Code/Cowork skill. |

Disable any older local plugin that registers the same companion before enabling this package, so tools are not duplicated.

## Workflow

Load plan PDFs into a new project (`propose_project_import` stages a checksummed bundle the user applies in **File → Review AI Project Import…**; companions without it fall back to importing in the app). Inspect saved projects, sheets, calibration and quantities; trace plan linework; assign takeoff groups to pay items; refresh the estimate; prepare model, calculation and estimate proposals. takeoff.bid's native review applies proposal-file changes and supplies Undo. Live companions may apply a previewed estimate batch through native save and Undo. The launcher forces legacy direct writes off. A staged proposal is not an applied project change or submitted bid. Use native exported quantities when available and report calibration and coverage gaps.

## Build and verify

Version 0.1.7 renames the listing to takeoff.bid, records local versus remote tool names, and requires companion **0.9.1-dev** or later for the newer live helpers. The source of the expected interfaces is
`shared/companion-requirements.json`, copied into every generated package:

| Workflow | Description |
|---|---|
| plan-import | Reviewed multi-PDF project import |
| page-scales | Page-scale evidence, suggestions and reviewed proposals |
| paged-reads | Paged sheet/calculation/quantity reads and bounded linework results |
| project-metadata | Runtime tool availability and reviewed project metadata |
| gas-tracing | Layer/style/region gas tracing, rotation and text-gap guidance |
| calculation-library | Reviewed natural-gas calculation library |

Tools are discovered from the separately installed companion. Updating this
repository or plugin does not install new MCP code. Update the app, reinstall its
exported companion, update the client plugin, then reload the client. Missing
interfaces are reported as compatibility gaps; existing supported workflows stay
usable. Native review/apply/Undo and plan accuracy still require their own QA.

Requires Python 3 for packaging/tests; Node 18+ for Desktop launcher tests (the Desktop host provides its runtime).

```sh
python3 scripts/build.py
python3 scripts/audit_tools.py                         # connection plus per-ticket compatibility
python3 scripts/audit_tools.py --require-mcp-workflows  # release interface gate for all six tickets
python3 scripts/audit_tools.py --require-plan-import    # narrower plan-import check, retained for compatibility
python3 -m unittest discover -s tests -v
python3 scripts/smoke.py  # requires the separately installed companion
npx --yes @anthropic-ai/mcpb@2.1.2 validate packages/desktop/manifest.json
claude plugin validate packages/claude --strict
```

`dist/` contains four ZIPs, a Desktop MCPB ZIP, and SHA256SUMS. Archives use deterministic timestamps and include only generated package files. Edit `shared/` and rebuild; do not edit `packages/` directly. No private application source, sample customer projects or credentials belong here. The synthetic smoke test creates isolated temporary projects, checks proposal and stale-revision behavior, and removes only its own temporary data. It does not exercise native review/Undo.

Audit any client with `--plugin packages/<client>` (including `desktop`). A default
audit can pass baseline connectivity while `mcp_workflow_interfaces_ready` is false;
use `--require-mcp-workflows` before claiming the new workflows are supported. That
gate checks tool names, argument presence, proposal annotations and runtime
availability. It does not execute the new workflows or establish result accuracy.
Current installed-companion results and remaining native checks are in
[validation notes](docs/VALIDATION.md).

## IFC takeoff engine

[`ifc-takeoff/`](ifc-takeoff/README.md) is a self-contained Node package that is separate from the plugin packages. It reads IFC files with web-ifc, returns takeoff quantities through a stdio MCP server, and writes a GLB v2 plus `manifest.json` model package. It does not need the takeoff.bid app or companion, and `scripts/build.py` does not package it.

```sh
cd ifc-takeoff
npm ci
npm test
```

The folder has its own MIT `LICENSE` and [third-party notices](ifc-takeoff/THIRD-PARTY-NOTICES.md). web-ifc is MPL-2.0 and stays an unmodified npm dependency. [`ifc-takeoff/test-models/`](ifc-takeoff/test-models/README.md) has synthetic IFC files with expected totals that other IFC work can reuse.

See [submission checklist](docs/SUBMISSION.md) and [privacy](PRIVACY.md). Report issues at https://github.com/masonearl/construction-takeoff-plugins/issues or hi@masonearl.com. MIT applies to plugin code and instructions only; see NOTICE.

Public local-preview setup and download: https://www.masonearl.com/pages/construction-takeoff/plugin.html

Version 0.1.7 extends the 0.1.6 workflow contract with a local/remote profile, newer live helpers from the 0.9.1-dev dump, and the takeoff.bid listing name. These packages are prepared for companion integration; they do not imply that the app/MCP changes have shipped. Version 0.1.3 includes a self-contained Codex marketplace catalog for ZIP installs.
Store submission is blocked at the publisher-identity gate; see docs/SUBMISSION.md.
