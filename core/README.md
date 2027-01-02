# Circuit core

The Python module [circuit.py](circuit.py) defines version 1 of the in-memory circuit model. It uses only the Python standard library. Both a single plane and a stack use `Circuit`. The offline editor currently manages its own workspace. The [project file](../docs/project-format.md) embeds the circuit record. The [ngspice adapter](ngspice.py) supports fixed installation checks, DC operating points, source sweeps, transient and AC analysis.

## Local solver

Run `python -m core.ngspice` to print the installation report and return a nonzero status on failure. Run `python -m core.workspace --no-browser` to serve an existing bundle and print its local URL. Omit `--no-browser` to open the default browser. See [setup and expected readings](../docs/workspace.md#check-the-ngspice-installation).

`run_batch` accepts only trusted application-prepared input from Python callers. Always pass a fresh job directory. A successful process exit alone cannot validate a solution. `check_installation` independently verifies the two fixed readings per case. For a project, call `core.operating_point.run_operating_point(circuit)` with a validated schema 1 circuit. Wiring or model errors raise `ModelError` before any job. Check `passed` before reading the returned SI vector values in `readings`. Solver failures carry a message and no readings. The job directory retains the input snapshot, report, version check and DC process records. See [DC operating point](../ARCHITECTURE.md#dc-operating-point).

## AC analysis

Call `core.operating_point.run_ac(circuit, spec)` with `core.ac.AC(source_id, magnitude, phase_deg, scale, points, start_hz, stop_hz)`. Use an independent source UUID, volts or amperes, degrees, `lin`, `dec` or `oct`, an integer count and frequencies in hertz. The loopback POST to `/ngspice/ac` takes exactly `circuit` and `ac` with those seven fields.

Each job stores `circuit.json` and `report.json`, with `ac/input.cir` and `ac/ac.raw` when produced. Compare `command` (requested) with `executed` (solver input) for [two-point linear and single-sample decade sweeps](../PHYSICS.md#ac-response). Check `passed` before reading `points`. Each point has `frequency_hz` and separate `real` and `imag` records containing `readings` and `mapping`. A failure withholds the complete series.

## Transient analysis

Use `core.operating_point.run_transient(circuit, settings)` with `core.transient.Transient(step, stop, start=0, maximum=None, pulse=None)`. All times are seconds. The optional `Pulse(source_id, initial, level, delay, rise, fall, width, period)` takes an independent source UUID and levels in volts or amperes. See the [RC example](../docs/workspace.md#run-a-transient-analysis).

The loopback `/ngspice/tran` POST takes exactly `circuit` and `transient`, with all five transient fields explicit. Use null for an automatic maximum or absent pulse. A successful report stores `command`, `drive`, `transient` and a `points` list. Each point has `time_s`, `readings` and `mapping`. Capacitors and independent current sources use saved current vectors in this analysis. A failed transient omits the whole list. See `tran/input.cir` and `tran/tran.raw` under the job directory for the deck and raw output, when produced.

## DC source sweeps

Pass `core.dc_sweep.Sweep(source_id, start, stop, step)` and a validated circuit to `core.operating_point.run_dc_sweep(circuit, sweep)`. Use SI numbers and an independent source UUID. The local `/ngspice/dc` operation accepts exactly `circuit` and `sweep` in a JSON object. The latter has those four fields. The same parsing and request limits as `/ngspice/op` apply.

A successful `.dc` report has `sweep`, `unit`, `command` and ordered `points`. Each point has the solver axis value `value_si` and the same `readings` and `mapping` as an operating point. Failed runs omit `points`. The raw file keeps the adapter's existing name `dc/op.raw`. See [checks and limits](../PHYSICS.md#dc-source-sweeps).

## Failed jobs

A solver job with `passed: false` includes a workspace-safe `message` and a `failure` object. The DC runner omits both `readings` and `mapping`. An installation check can retain previously completed reference cases for review.

- `stage` identifies discovery, version check, DC execution (`dc`), transient execution (`tran`), result parsing (`results`) or a fixed reference (`equal` or `unequal`).
- `code` distinguishes `missing_solver`, `launch_failed`, `invalid_version`, `timeout`, `nonzero_exit`, `solver_error`, `solver_warning`, `aborted`, `singular_matrix`, `convergence` and `invalid_output`.
- `exit_code` records the process status for a diagnostic found at exit. Otherwise it is null. See the corresponding `process.json` for process evidence.
- `target` is a recognized node, voltage source branch or inductor branch token from a singular matrix message, or null. Only the matching submitted drawing can resolve it.

See [failure handling](../docs/workspace.md#diagnose-a-failed-run) before interpreting records. A raw file can survive a failed job.

## DC result mapping

A successful `.op` report retains the original `readings` and a version 1 `mapping` for its `circuit_id` and `revision`. Load the same run’s `circuit.json` to look up names and units.

- `voltage_by_id` maps terminal, junction, wire, via and anchored net UUIDs to the corresponding voltage vector key in `readings`. Ground components and all grounded members use the special string `"0"` for a constant zero volts. A missing entry means no mapped voltage. Never substitute zero for an absent value.
- `devices` maps each non-ground device UUID to ordered `terminal_ids`, signed `voltage_v`, signed `current_a` and `current_vector`. Voltage uses the first pin minus the second, except for Q and M which use the first minus the third. Current enters the first pin. D, Q and M name saved internal vectors. For PMOS the signed drain current equals the negative of that raw vector. V, E, H and L name a signed ngspice branch vector. A null vector denotes a derived current for R, C, I, G or F. See [current and controlled sources](../PHYSICS.md#current-and-controlled-sources).
- To recheck the raw file, pass its path, the corresponding validated circuit and its generated netlist to `core.dc_results.parse_dc_results`. The input and raw title must carry the same revision. Earlier runs without revision tags require a fresh solve. Do not mix files from different jobs.

## Circuit netlists

Call `core.netlist.generate_netlist(circuit)` on a validated `Circuit`. It returns an immutable record with `text`, `revision`, `warnings`, non-ground device `nodes` and the immutable `node_by_id` pairs. Unsupported models, invalid device references and wiring errors raise `ModelError`. Device tokens use their R, C, L, V, I, E, G, F, H, D, Q or M prefix followed by 1–23 ASCII letters, digits or underscores. The preview and core independently implement the [same numbering convention](../ARCHITECTURE.md#circuit-netlist). No solver is launched.

## Build and revise a circuit

Run this example from the repository root with Python 3.12. It creates two coincident contacts, explicitly links them and verifies that a layer rename preserves contact identity.

```python
from dataclasses import replace
from core.circuit import Circuit, Junction, Layer, Via

base = Layer(name="Base", z=0)
upper = Layer(name="Upper", z=5)
a = Junction(layer_id=base.id, x=2, y=3)
b = Junction(layer_id=upper.id, x=2, y=3)
separate = Circuit(layers=(base, upper), junctions=(a, b))
link = Via(junction_ids=(a.id, b.id))
joined = replace(separate, vias=(link,))
renamed = replace(joined, layers=(base, replace(upper, name="Read plane")))

assert separate.vias == ()
assert renamed.vias[0].junction_ids == (a.id, b.id)
assert renamed.id == separate.id
assert len({separate.revision, joined.revision, renamed.revision}) == 3
assert Circuit.from_json(renamed.to_json()) == renamed
```

Records are frozen. Use tuples for collections and `dataclasses.replace` to edit an existing object. Create a fresh instance for a new object. Constructing or replacing a circuit validates the entire candidate and raises `ModelError` on a structural error. References must be updated or removed in the same revision as any deletion.

## Schema and identity

| Record | Meaning |
| --- | --- |
| Circuit | One or more layers, component instances, junctions, wires, vias, named nets and a schema version. |
| Layer | Unique name and integer schematic height. Visibility and camera state stay in the editor. |
| Component | Unique display reference, kind key, layer ID, integer XY, quarter-turn orientation, ordered terminals and named parameters. |
| Terminal | Pin with its own ID and a name unique within the component. Terminal order is significant for signed quantities. |
| Parameter | A named value owned by a component. Supply a finite number in the indicated SI unit. For example, 10 kΩ is represented by 10000 and `ohm`. |
| Junction | Explicit contact point on one layer. |
| Wire | References two distinct terminal or junction IDs on one layer. |
| Via | References at least two junctions at equal XY, each on a different layer. An intervening layer needs its own listed contact to participate. |
| Net | A unique name and a terminal or junction anchor. The connectivity module derives membership from the anchor. |

All records except parameters have canonical UUIDv4 identifiers unique within a circuit, including nested terminals. Names are compared with Unicode normalization and case folding. Parameters are keyed by name within a component. Schematic coordinates have no physical scale.

The accepted unit tokens are `1` (dimensionless), `V`, `A`, `ohm`, `S`, `F`, `H`, `s`, `Hz`, `K` and `m`. The model uses binary64 numbers. JSON input rejects overflow, nonfinite values and nonzero values that would become zero.

## Use a built-in definition

Use a [versioned kind](../models/README.md) to obtain the ordered terminals and SI units. Supply every required value explicitly. The example uses the illustrative resistance from the divider reference.

```python
from core.circuit import Circuit, Layer
from core.library import definition, validate_library

base = Layer(name="Base", z=0)
resistor = definition("builtin.resistor.v1").create(
    reference="R1", layer_id=base.id, x=2, y=3, values_si={"resistance": 10_000}
)
circuit = Circuit(layers=(base,), components=(resistor,))
validate_library(circuit)
assert resistor.parameters[0].unit == "ohm"
assert tuple(pin.name for pin in resistor.terminals) == ("1", "2")
```

Each call to `create` assigns fresh IDs. Use `replace` to preserve IDs during edits. Constructing a circuit checks the pin order, parameter names, units and domains of built-ins. Use `validate_library` when all kinds must resolve. Unknown custom kinds may be stored in generic structural fixtures.

## Inspect electrical nodes

Use `from core.connectivity import extract_nodes` and call `extract_nodes(circuit)` on a validated snapshot. Each immutable result contains sorted endpoint, wire, via and branch UUIDs, a ground flag and any net names anchored in that group. The groups include isolated pins and junctions. The function leaves the circuit and revision unchanged. See [electrical conventions](../PHYSICS.md#connectivity-conventions).

## Check DC wiring

Call `check_circuit(circuit)` from `core.diagnostics`. It validates the built-in catalog and returns an immutable tuple of diagnostics sorted by severity, code and endpoint IDs. A global issue has no endpoint IDs. Unsupported kinds raise `ModelError`. An empty tuple only means the [current rules](../PHYSICS.md#dc-wiring-checks) found no issue.

## Exchange and revisions

`to_json()` and `from_json()` exchange circuit records in memory. The only optional field is `control_id` on F and H. Pass an independent voltage source UUID to `Definition.create` as `control_id` to link it. A missing link blocks the solver. IDs and empty collections are mandatory. Unexpected fields, duplicate keys and unknown versions fail validation. Read the nested `circuit` record when exchanging data with a complete project. The editor validates workspace metadata separately.

`revision` is the SHA-256 digest of the Python model's normalized JSON representation including schema version and IDs. Collections are sorted by ID, parameters by name and via contacts by junction ID for this calculation. Terminal order is preserved. Renames, moves and value changes produce a new revision. Restoring identical content restores its revision. Electrically equivalent circuits can have different revisions. Future result mapping must also account for analysis settings and solver inputs.

Run `npm run test:model` to check the contract independently of ngspice.
