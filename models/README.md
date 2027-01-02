# Device models

Include only models with documented origin, license, version, terminal order, parameter units, operating range and validation evidence. Do not commit restricted foundry files.

## Example model cards

The original [example library](../examples/semiconductor-models.lib) uses the MIT-licensed built-in coefficients for the [two-layer bias case](../examples/README.md#two-layer-semiconductor-bias). The matching catalog below defines device versions, terminals and units. Scope is limited to the stated 27 °C bias checks in [PHYSICS.md](../PHYSICS.md#semiconductor-dc-models). The [library tests](../TESTING.md#model-library-checks) check numerical interchange. No measured operating range is established. Keep third-party provenance and permissions with the original files.

## Built-in library

[components.json](components.json) is the shared catalog for the Python core and the offline editor. The original definitions and symbol drawings are by the PieSPICE 3D contributors under the repository's [MIT license](../LICENSE). They implement the project conventions in [PHYSICS.md](../PHYSICS.md). No vendor files or fitted data are included.

| Kind | Ordered terminal names | Required SI values | Scope |
| --- | --- | --- | --- |
| `builtin.resistor.v1` | `1`, `2` | `resistance` in `ohm`, finite and greater than zero | Ideal linear resistor |
| `builtin.capacitor.v1` | `1`, `2` | `capacitance` in `F`, finite and greater than zero | Ideal capacitor, open at DC |
| `builtin.inductor.v1` | `1`, `2` | `inductance` in `H`, finite and greater than zero | Ideal inductor, zero drop at DC |
| `builtin.dc_voltage.v1` | `+`, `-` | `dc` in `V`, any finite value | Independent constant voltage |
| `builtin.dc_current.v1` | `+`, `-` | `dc` in `A` | Independent DC current (I) |
| `builtin.vcvs.v1` | `+`, `-`, `C+`, `C-` | `gain` in `1` | Voltage-controlled voltage source (E) |
| `builtin.vccs.v1` | `+`, `-`, `C+`, `C-` | `transconductance` in `S` | Voltage-controlled current source (G) |
| `builtin.cccs.v1` | `+`, `-` | `gain` in `1` | Current-controlled current source (F) |
| `builtin.ccvs.v1` | `+`, `-` | `transresistance` in `ohm` | Current-controlled voltage source (H) |
| `builtin.diode.v1` | `A`, `K` | `is` in `A`, `n` in `1` | Junction diode (D) |
| `builtin.npn.v1`, `builtin.pnp.v1` | `C`, `B`, `E` | `is` in `A`, `bf` in `1` | Bipolar transistor (Q) |
| `builtin.nmos.v1`, `builtin.pmos.v1` | `D`, `G`, `S`, `B` | `vto` in `V`, `kp` in `A/V²`, `w` and `l` in `m` | Level 1 MOSFET (M) |
| `builtin.ground.v1` | `0` | None | Voltage reference |

Semiconductor inputs must be finite and positive except for signed `vto`. See [bias assumptions](../PHYSICS.md#semiconductor-dc-models). Source values and gains are finite signed numbers. Unit `1` means dimensionless. F and H require a [control link](../docs/project-format.md#controlled-sources) for simulation.

Catalog schema 1 requires a unique versioned kind for each entry. Keep the kind stable for a given electrical definition. A change to terminal semantics, units, value domain or electrical law requires a new versioned kind and regression tests. The editor and netlist generators enforce the reference prefix. No numeric input is defaulted.

The allowed values describe the mathematical inputs. They establish no measured operating range or solver accuracy guarantee. [Library tests](../tests/test_library.py) check record construction and rejection. [Browser tests](../tests/browser/library.spec.ts) check the displayed conventions. The separate ngspice reference fixtures do not consume these definitions yet.

## Library expansion plan

Researchers need a broad selection of familiar electrical components alongside specialized memory devices. Search covers component names, categories, reference prefixes and units. All ten built-ins support placement, editing, same-layer wiring and DC operating points.

| Family | Roadmap coverage |
| --- | --- |
| Passive components | Resistors in Step 15, capacitors and inductors in Step 31 |
| Sources and references | Independent voltage sources and ground in Step 16, current and controlled sources in Step 32 |
| Semiconductors | Diodes and transistor models in Step 33 |
| Imported devices | Supported SPICE model imports in Step 39 |
| Memory and selectors | Fixed-state cells, compact models and selected-cell configurations in Steps 41–51 |

For each family, include an identifiable symbol, ordered pins, searchable category, units, input rules and documented model provenance. Enable each action only after it has working tests. Additional useful candidates for future review include switches, transformers, operational amplifiers, integrated circuits and digital logic.
