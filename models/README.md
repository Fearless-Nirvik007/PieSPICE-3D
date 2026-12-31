# Device models

Include only models with documented origin, license, version, terminal order, parameter units, operating range and validation evidence. Do not commit restricted foundry files.

## Built-in library

[components.json](components.json) is the shared catalog for the Python core and the offline editor. The original definitions and symbol drawings are by the PieSPICE 3D contributors under the repository's [MIT license](../LICENSE). They implement the project conventions in [PHYSICS.md](../PHYSICS.md). No vendor files or fitted data are included.

| Kind | Ordered terminal names | Required SI values | Scope |
| --- | --- | --- | --- |
| `builtin.resistor.v1` | `1`, `2` | `resistance` in `ohm`, finite and greater than zero | Ideal linear resistor |
| `builtin.dc_voltage.v1` | `+`, `-` | `dc` in `V`, any finite value | Independent constant voltage |
| `builtin.ground.v1` | `0` | None | Voltage reference |

Catalog schema 1 requires a unique versioned kind for each entry. Keep the kind stable for a given electrical definition. A change to terminal semantics, units, value domain or electrical law requires a new versioned kind and regression tests. The reference prefix is a display suggestion. No numeric input is defaulted.

The allowed values describe the mathematical inputs. They establish no measured operating range or solver accuracy guarantee. [Library tests](../tests/test_library.py) check record construction and rejection. [Browser tests](../tests/browser/library.spec.ts) check the displayed conventions. The separate ngspice reference fixtures do not consume these definitions yet.
