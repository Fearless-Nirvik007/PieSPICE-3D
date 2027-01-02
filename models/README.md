# Device models

Include only models with documented origin, license, version, terminal order, parameter units, operating range and validation evidence. Do not commit restricted foundry files.

## Built-in library

[components.json](components.json) is the shared catalog for the Python core and the offline editor. The original definitions and symbol drawings are by the PieSPICE 3D contributors under the repository's [MIT license](../LICENSE). They implement the project conventions in [PHYSICS.md](../PHYSICS.md). No vendor files or fitted data are included.

| Kind | Ordered terminal names | Required SI values | Scope |
| --- | --- | --- | --- |
| `builtin.resistor.v1` | `1`, `2` | `resistance` in `ohm`, finite and greater than zero | Ideal linear resistor |
| `builtin.capacitor.v1` | `1`, `2` | `capacitance` in `F`, finite and greater than zero | Ideal capacitor, open at DC |
| `builtin.inductor.v1` | `1`, `2` | `inductance` in `H`, finite and greater than zero | Ideal inductor, zero drop at DC |
| `builtin.dc_voltage.v1` | `+`, `-` | `dc` in `V`, any finite value | Independent constant voltage |
| `builtin.ground.v1` | `0` | None | Voltage reference |

Catalog schema 1 requires a unique versioned kind for each entry. Keep the kind stable for a given electrical definition. A change to terminal semantics, units, value domain or electrical law requires a new versioned kind and regression tests. The reference prefix is a display suggestion. No numeric input is defaulted.

The allowed values describe the mathematical inputs. They establish no measured operating range or solver accuracy guarantee. [Library tests](../tests/test_library.py) check record construction and rejection. [Browser tests](../tests/browser/library.spec.ts) check the displayed conventions. The separate ngspice reference fixtures do not consume these definitions yet.

## Library expansion plan

Researchers need a broad selection of familiar electrical components alongside specialized memory devices. Search covers component names, categories, reference prefixes and units. All three built-ins support placement, editing and same-layer wiring. The local DC solver supports all three in ideal circuits.

| Family | Roadmap coverage |
| --- | --- |
| Passive components | Resistors in Step 15, capacitors and inductors in Step 31 |
| Sources and references | Independent voltage sources and ground in Step 16, current and controlled sources in Step 32 |
| Semiconductors | Diodes and transistor models in Step 33 |
| Imported devices | Supported SPICE model imports in Step 39 |
| Memory and selectors | Fixed-state cells, compact models and selected-cell configurations in Steps 41–51 |

For each family, include an identifiable symbol, ordered pins, searchable category, units, input rules and documented model provenance. Enable each action only after it has working tests. Additional useful candidates for future review include switches, transformers, operational amplifiers, integrated circuits and digital logic.
