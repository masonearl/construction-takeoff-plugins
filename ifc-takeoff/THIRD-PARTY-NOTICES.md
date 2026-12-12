# Third-party notices

The MIT license in `LICENSE` covers the code in this folder. The packages below are separate works under their own licenses. This repository does not contain their source. `npm ci` installs the runtime dependencies from the npm registry.

## Runtime dependencies

### web-ifc 0.0.81

- License: Mozilla Public License 2.0 (MPL-2.0). The full text ships in the package as `node_modules/web-ifc/LICENSE.md` and is at https://www.mozilla.org/MPL/2.0/.
- Source: https://github.com/ThatOpen/engine_web-ifc
- Use: an unmodified npm dependency. This package calls the public API of web-ifc and changes no web-ifc file. If a later change modifies a web-ifc file, that file stays under MPL-2.0 with its notices, and its source must be published.

### @modelcontextprotocol/sdk 1.32.2

- License: MIT. Copyright (c) 2024 Anthropic, PBC.
- Source: https://github.com/modelcontextprotocol/typescript-sdk

### zod 4.6.7

- License: MIT. Copyright (c) 2025 Colin McDonnell.
- Source: https://github.com/colinhacks/zod

## That Open packages for later IFC work

This package does not install or import the packages below. They are listed because the planned web and desktop IFC work uses them with the same test models and output format. Each package declares the MIT license in its `package.json` at the version shown. Copyright belongs to That Open Company and the contributors named in each upstream repository.

| Package | Version checked | License | Source |
|---|---|---|---|
| `@thatopen/components` | 3.6.1 | MIT | https://github.com/ThatOpen/engine_components |
| `@thatopen/fragments` | 3.6.2 | MIT | https://github.com/ThatOpen/engine_fragment |
| `@thatopen/services` | 0.37.7 | MIT | https://github.com/ThatOpen/platform_services |

The MIT license requires that copies of these packages keep their copyright and permission notice. Add the notice from the upstream repository when a package starts to ship one of them.
