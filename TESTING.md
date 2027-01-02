# Development checks

Run these checks from the repository root after [dependency setup](README.md#development-setup). The tests exercise the development tools, circuit data model and application shell. Future electrical features and memory models require separate verification and [scientific validation](VALIDATION.md).

## Windows PowerShell

The first two commands select the project environment and keep temporary solver inputs on the project drive for this terminal session.

```powershell
$env:Path = (Resolve-Path .venv\Scripts).Path + ";" + $env:Path
$env:TMP = $env:TEMP = (New-Item -Type Directory -Force scratch/test-tmp).FullName
npm.cmd run check
```

Use Chrome by default. To run the browser check using Edge instead, set `$env:PIESPICE_BROWSER = "msedge"` and run `npm.cmd run test:browser`. If the solver is outside PATH, set `$env:NGSPICE` to the full path of its console executable.

## Linux

With Python 3.12, Node.js 26, npm, ngspice and Google Chrome installed, run the following.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pip check
npm ci --ignore-scripts
npm run check
```

The service regression test holds the first handler after the upload limit rejection reaches the client. A malformed follow-up must receive HTTP 422. A separate test requires HTTP 409 while a real operation holds the lock.

## Heatmap checks

Run `npm run test:browser -- heatmap.spec.ts` with the local solver installed. The [six browser tests](tests/browser/heatmap.spec.ts) exercise the actual projection after response validation.

- Compare the divider’s rendered element IDs, potentials, via landings and signed currents against the solver response and hand calculations. Check colors, camera zoom, isolation, 2D switching, unchanged history and one solver request.
- Set the supply to zero and add a disconnected junction. Require separate unsolved styling and a finite, single-tick zero legend. Check the controls at 320 pixels.
- Sweep V1 from −0.2 V to +0.2 V. Verify the shared cursor, probe, current direction and stable limits. An edit and subsequent undo must leave the overlay disabled.
- Compare capacitor current magnitudes with 1 V / hypot(R, 1/(2πfC)) for a −150° drive and R = 10 kΩ. The scale includes the 10 kHz, 1 µF case while another case is active. Check absolute differences below 10⁻¹² A.
- Compare four native transient samples directly with the solver mapping for C1. Abort a replacement request and verify that no color remains.
- Step M1.kp from 100 to 200 µA/V². Check all five semiconductor signs and estimates within 10⁻⁴ relative error, the 250 µA drain current and shared-rail balance within 3 pA, and the [supply limit](PHYSICS.md#heatmap-quantities) within 0.1 nA.

## Model library checks

Run `npm run test:browser -- spice-models.spec.ts` with the console solver installed. The [six checks](tests/browser/spice-models.spec.ts) cover these cases.

- Round-trip model values, names, continuation lines, comments and multiplier case. Reject malformed, ambiguous, out-of-range or unsupported cards including commands, missing fields and extra coefficients.
- Reject a bad replacement, invalid UTF-8 and oversized files while preserving prior presets. Compare single and whole downloads with their previews. Check family filtering and explicit geometry at 320 pixels.
- Require the downloaded project library to equal the five hand-written reference cards before including it in an independent ngspice deck. At 27 °C, sense anode, collector and drain currents by negating the corresponding separate bias source currents. Compare signed readings with the [analytical estimates](PHYSICS.md#semiconductor-dc-models) within 10⁻⁴ relative error.
- For [the bias project](examples/semiconductor-bias.piespice.json), change only M1.KP to 200 µA/V². Check undo, redo, all-layer netlist agreement and unchanged identities and geometry in the saved circuit. After reopen, require the local operating point to agree with 250 µA within 3 pA, allowing for solver leakage.

These tests establish interchange for the supported cases. Independent measurements and model-specific benchmarks are still needed for research claims.

## Parameter sweep checks

Run `npm run test:browser -- parameters.spec.ts` with ngspice installed. Use the [walkthrough](docs/workspace.md#sweep-a-parameter) for inspection.

- Check the divider voltage and current against the [analytical equations](PHYSICS.md#parameter-sweeps) at 10, 20 and 30 kΩ with 12 and 15 decimal places respectively. Compare the graphical range with the named directive list and a standalone operating point at the original value. Check the 2D probe, waveform and unchanged drawing.
- Compare RC gain at 1 kHz to the analytical response rounded to six decimals. Inspect each actual deck and the original netlist. Confirm that adaptive transient overlays keep their own sample counts and withhold unmatched readings.
- Run a descending load sweep over a single-layer DC source sweep at 320 px width. Check an independent NMOS coefficient against the example currents. Exercise zero crossing, duplicate constants, invalid grids, conflicting sources, replayed data, retry, rename and a mid-run edit.

For an independent console check, create one deck per load with a title, `Vinput in 0 0.2`, `Rfeed in out 10k` and `Rload out 0 10k`. Change only the load for 10 through 50 kΩ in 10 kΩ increments. Run an operating point and compare `V(out)` and `I(Vinput)` at full printed precision. Use absolute limits of 1e−12 V and 1e−15 A. Retain each deck and its process log locally.

## Waveform checks

Run `npm run test:browser -- -g Waveforms` with the local solver. The [walkthrough](docs/workspace.md#inspect-waveforms) uses the same RC example. Test both browsers with the full suite.

- Compare every RC path coordinate with its actual solver time and capacitor reading. Infer voltage from the 0 V and 1 V grid lines. Require less than 1e−10 error in normalized horizontal position and 1e−10 V vertical error before rasterization. This checks the plot transformation. See [transient checks](#transient-checks) for the underlying circuit comparison.
- Compare the input pulse with C1. Verify the active probe and table row, reference differences, expansion, keyboard navigation and zoom without another solver call.
- Drag across a descending divider sweep. Check the signed source current, bias difference, a ground-referenced node and stale clearing after an edit. Keep `.op` tabular.
- Check equally spaced decades to seven decimal places in SVG coordinates, a phase-wrap break, RC cutoff values and a single-frequency marker. A failed retry must clear the active plot. Tap an octave sweep on a 320 px screen and check zero-magnitude phase, the current-drive controls and dialog width.

## AC checks

Run `python -m pytest tests/test_ac.py` with local ngspice and `npm run test:browser -- -g AC.analysis` for the focused UI checks. The full suite also exercises the launcher and the standalone editor.

- Compare complex RC and RL voltages and signed currents on two layers against [independent equations](PHYSICS.md#ac-response) across 41 frequencies and three input phases. Absolute tolerances are 1e−12 V and 1e−15 A. Check the RC cutoff, all three grid modes, the two-point workaround, a planar divider and a phased current source with all four dependent source types.
- Compare the diode and BJT small-signal currents to the example's ideal low-frequency slopes within 1e−4 relative error. Check the undriven MOS branch. These checks cover the supplied models only.
- Require matching grid frequencies within 1e−11 relative error and a complex input within 1e−9 relative error. Reject bad settings, stale titles, incomplete complex pairs, extra samples, wrong excitation, corrupt axes and invalid mappings without displaying partial results.
- Follow the [RC walkthrough](docs/workspace.md#run-an-ac-analysis). Require the same request identity, deck and samples from the graphical and directive paths. Check signed probes in both views, undefined phase at zero, the narrow-screen current drive and the return to DC.

## Transient checks

Run `python -m pytest tests/test_transient.py -s` for the numerical checks and `npm run test:browser -- -g tran` for the interface. The full suite also checks session restrictions and invalid uploads.

- Exercise the [two-layer RC example](docs/workspace.md#run-a-transient-analysis) and the RL substitution against the [finite-ramp solution](PHYSICS.md#transient-response). Require maximum absolute error below 100 µV for capacitor voltage or 10 nA for inductor current. Check source tracking within 1 pV and voltage and current balances within 1 pV and 1 pA. Windows ngspice 47 returned maximum errors of 25.12 µV and 2.52 nA or less in these cases.
- Compare repeated current pulses, controlled currents and transresistance outputs with calculated values. Exercise delayed saving, explicit maximum step, constant semiconductor bias and returning to DC. Reject wrong revisions, altered pulse readings, nonfinite samples, missing endpoints, unordered times, invalid units and incomplete files.
- Run the RC case from both graphical values and text. Compare the request digest, executed decks, raw readings and mapped results. Select the same instant in both views, probe signed currents, switch back to the original DC analysis and block mismatched or late responses. The number of adaptive samples can vary across solver builds.
- Use the solver tests for integration checks. Material properties, memory switching and semiconductor dynamics still require separate validation.

## DC sweep checks

Run `python -m pytest tests -k sweep` for focused solver checks and `npm run test:browser -- -g "DC sweep|late response"` for browser coverage. The full suite also checks the loopback endpoint and malformed uploads. See [equations, units and limits](PHYSICS.md#dc-source-sweeps).

- Compare ascending, descending and 1,001-point divider traces against analytical voltages and source current within 10⁻¹⁰ relative or 10⁻¹⁵ absolute in SI units. Check the original snapshot and retained command. Sweep I1 from +1 to −1 mA and check the signed current source, F1 and H1.
- Compare seven V3 biases in the semiconductor circuit against separate `.op` runs at the returned biases. Use 10⁻⁶ relative or 3 pA / 3 pV absolute. Both paths use ngspice. This checks consistency across analyses, with no experimental device calibration.
- In the [semiconductor example](examples/semiconductor-bias.piespice.json), run V3 through the form at 400 mV to 600 mV by 50 mV. Repeat with `.dc v3 400m 600m 50m`. Compare the two jobs' `dc/input.cir` files and `points` arrays. Windows ngspice 47 produced identical decks and all five points matched.
- Reject invalid sources, grids, oversized jobs, wrong identities, corrupted values, missing points and late replies. Check signed probes while changing points, hidden layers, narrow screens, edits and switching to `.op`. A narrow-screen test initially waited for a symbol on the hidden layer. It now waits for the visible layer's H source.
- A 1 µV step on a −1 V node initially failed when the grid precision was also applied to a difference of two pin voltages. Verify the corrected subtraction allowance with that case and reject unresolved 10⁻¹⁶ V steps at the same bias.

## Semiconductor checks

Run `python -m pytest tests -k semiconductor` and `npm run test:browser -- -g semiconductor` for focused coverage. Use the full commands above for regression checks. The [two-layer example](examples/semiconductor-bias.piespice.json) uses all five devices. Check with the [analytical estimates](PHYSICS.md#semiconductor-dc-models) and a separately written ngspice deck in `test_ngspice.py` with 0 V series sensors oriented into A, C and D.

- Compare generated device voltages within 1 pV and currents within 10⁻⁴ relative or 2 pA absolute. The current allowance accounts for approximate equations and solver constants. Require a residual below 3 pA at each shared rail.
- Check the console sensors against the recorded reference values within 10⁻⁶ relative or 1 pA absolute. A first run rounded the negative PNP reading too early. Setting `numdgt=12` in the reference deck preserved precision without changing tolerances.
- Modify IS, BF, KP and W individually and check current ratios within 10⁻⁵ relative or 3 pA absolute. In the selected reverse and cutoff case expect magnitudes below 1 pA. These thresholds apply to this test circuit only.
- Verify project round trips, SI units, history, disconnected gate detection, generated model cards, both views and signed probes. Reject a substituted base-current vector and a flipped PMOS mapping.

These checks use ngspice for both decks. They test integration and selected analytical limits. They cannot establish the accuracy of a fabricated device or process.

## Current and controlled source checks

The full suite opens the [two-layer example](examples/controlled-sources.piespice.json) and compares the two generators to fixed device lines. Run `python -m pytest tests/test_operating_point.py -k controlled` for the ngspice cases. Run `npm run test:browser -- -g "controlled source|source coefficients"` for focused browser checks.

Verify positive, negative and zero excitation and gains against [hand calculations](PHYSICS.md#current-and-controlled-sources). The limits are relative 10⁻¹⁰ or absolute 10⁻¹⁵ in SI units, with absolute net power below 10⁻¹⁵ W. Separate cases exercise a current-sensed voltage loop and cross-coupled transconductances. Browser checks cover signed unit parsing, rotation, sense-pin identity, cross-layer controls, rename and deletion, undo and redo, saving, reopening, probes and rejection of swapped control IDs. These are ideal linear DC checks.

## Capacitor and inductor checks

The full suite includes the [two-layer LC project](examples/two-layer-lc-divider.piespice.json). For a focused rerun, use `python -m pytest tests/test_operating_point.py -k lc_divider` and `npm run test:browser -- -g "LC |capacitor|capacitance"` with the same environment. Check the exported SI values explicitly because ideal DC readings alone cannot establish capacitance or inductance.

The solver tests check both inductor orientations against [hand calculations](PHYSICS.md#ideal-capacitor-and-inductor-at-dc) with relative tolerance 10⁻¹⁰ and absolute tolerance 10⁻¹⁵ in SI units. A wrong branch name must fail. Browser checks cover the catalog, placement, rejected input, undo and redo, project identity, DC checks, device and vector tables, both probe methods and invalidation after editing. The model suite covers bypassed plates, shorted inductors, floating networks and parallel branches with and without a unique DC solution.

<a id="two-layer-divider-verification"></a>

## One-layer and two-layer divider verification

After setup, run `npm run verify:divider` from the repository root. Use `npm.cmd` in PowerShell. This runs four hand-written inputs through the installed ngspice console, builds the editor and exercises the [one-layer and two-layer examples](examples/README.md#compare-one-and-two-layers) in a local workspace. These tests are also included in the full suite.

The [browser tests](tests/browser/divider-verification.ts) each compare five fresh jobs covering the original project, a wire added through the editor, undo, the saved edit reopened after reload, and the distributed bypass example. Each test checks the submitted snapshot, retained circuit, executed deck, warning list, pin and via mappings, signed device values, probes and revision changes. A separate wrong-pin case must flag a shorted source and block the solver request.

Each passing browser test prints a new report path under `reports/divider/<first-job>.json`. The reports contain job IDs, ngspice versions, circuit revisions, warnings and numerical comparisons in SI units. Look up each job in `runs/<job>/`. The baseline and undo revisions should agree, as should the edit and the reopened copy. The new wire (W5 on one layer or W7 on the stack) receives a new ID when drawn, so the distributed example can have a different revision despite identical electrical behavior. Reports and run directories remain local.

The one-layer test also runs both two-layer examples in the same session for seven jobs in total. It verifies different circuit IDs, a single schematic layer with direct wires and no vias, and the same electrical deck after the revision title. It checks that the source current probe survives a change of projection. In the one-layer report, `absolute_differences` compares the two original drawings and the two saved bypass drawings. Each entry compares unrounded values under the same ngspice version. Expect 13 comparisons for the series pair and 12 for the bypass pair because the grounded midpoint has no separate node balance.

Compare the [analytical predictions](PHYSICS.md#two-layer-divider-and-bypass) with unrounded DC report values. For each voltage, current, power or residual, require absolute error ≤ max(10⁻¹⁵ in its SI unit, 10⁻¹⁰ × |expected|). Apply the same bounds to the absolute differences between layouts. The separately printed ngspice reference rows use 10⁻¹² absolute or 10⁻⁶ relative tolerance for console precision. These bounds apply to the stated cases only. Review the console and Playwright output on failure. A report from a previous run cannot certify a failed attempt.

## What a pass means

Failure tests run a deliberately singular deck through the adapter independently of the editor’s preflight checks. Controlled process tests append diagnostics to real runs with valid raw files. Check both output streams, zero and nonzero exit codes, singular node and branch hints, convergence failures, aborts and ordinary progress. Require preserved evidence, no DC readings on failure and a clean retry in a separate folder. Test rejected uploads with real HTTP requests.

Browser tests inject a failure response bound to the actual submitted request, check removal of probes and tables, locate a reported net, review checks and netlist, and retry with real ngspice. Verify stale, malformed and contradictory reports cannot produce readings. For a Windows ngspice 47 stress case, use a disposable copy of the example, remove W4, set R1 to 10¹⁴ Ω and R2 to 0.001 Ω and run. That build reported a singular matrix at N2 with exit status zero. The exact diagnostic is solver-dependent.

Result mapping tests compare conductor UUIDs across vias, ground, named anchors and a split return. Check a renamed resistor despite node renumbering, reversed terminal assignments, a replacement UUID with identical SPICE text, and a reordered raw variable list. Verify no value is assigned to an unused conductor. Browser tests cover the two result views and reject replies with a changed revision, reversed terminal IDs, missing voltage links, modified current or an earlier request digest. Existing solver and editor checks still apply.

For [DC probes](docs/workspace.md#probe-a-drawing), check pin, wire, ground and via voltages and the signs of both device currents with the local solver. Exercise keyboard, mouse and emulated touch at 320 pixels. Test a crossing with two distinct node voltages and an unsolved junction. Verify that probing preserves the drawing, makes no extra request, follows a renamed device after rerunning and clears obsolete readings. Use `npm run test:browser -- solver.spec.ts` for the focused suite.

Operating-point tests exercise a saved stack at positive, negative and zero bias, a separate two-source circuit and a single unknown voltage. Compare the signed readings with [hand calculations](PHYSICS.md#dc-operating-point). Verify retained inputs, revision and raw output. Reject missing, repeated, malformed, nonfinite and wrong-unit data. The service must reject malformed, oversized and unsupported submissions without starting a job. Browser tests run the loaded stack with a layer isolated, change the source, undo, disconnect and delay a real response until after an edit. The displayed values must clear on invalidation or failure. Python and browser jobs can write local records under the ignored runs directory.

Netlist tests compare the exact device lines of a planar and stacked divider against hand-written expectations. They check contact order, junctions, unused conductors, signed values, reference restrictions and blocked circuits. Browser tests compare downloaded bytes with the preview and Python, cover layer isolation, trace labels, wire cuts, undo, redo and replacement, and check that exports preserve unsaved edits. The solver suite sources the unchanged generated example from an ngspice batch script and requests `listing logical` then `quit`. Compare all three parsed device lines. This test requests no analysis.

The local ngspice adapter is exercised alongside the original standalone references. Check discovery, version and run records, isolation, timeout handling, process diagnostics and both signed source currents. Tests reject missing, repeated, invalid and wrong-sign readings. Local HTTP tests check empty installation requests and structured DC requests, session, origin, host, restricted paths and busy response. Only the launched-workspace browser tests enable network access, with page routing restricted to the local server. They verify that checking the executable leaves a loaded drawing and Results untouched, that a missing solver gives guidance and that stopping the launcher clears old readings on retry. The standalone HTML test requires zero service requests.

Project tests use real browser file inputs and downloads in the offline application. Compare a complete re-exported [divider](examples/two-layer-divider.piespice.json) with its original data and independently parse both circuit records in Python. Require identical revisions and no DC wiring findings. Other cases cover one-layer unfinished circuits, bends, layer gaps, isolation, both cameras, markers, discarded previews, counters, editing after reload and fresh IDs. Malformed and cancelled imports must preserve the current drawing and undo history. File tests do not run a circuit simulation.

History tests traverse a multilayer edit sequence in both directions, comparing every circuit snapshot and routed path exactly. The Python core independently reads the original and undone snapshots and compares their revisions. Browser tests cover one-step drags and wire splits, layer deletion with remote wires, via contact edits, diagnostics and trace refresh, text editing, selection, menus, emulated touch, the 100-edit limit, branching, rejected edits and reload. These checks verify editing and identity preservation. They do not run the drawing through a solver.

DC diagnostic tests cover missing devices and ground, floating groups, open pins, unused contacts, bypasses and loops of ideal sources. Equal and conflicting parallel sources must both fail. A parallel resistor control must pass. Compare exact severity, rule code and target IDs between Python and TypeScript. The browser tests also repair and reopen the [two-layer divider](docs/workspace.md#try-a-two-layer-drawing), locate a hidden fault, edit a shorted source to zero and check that previews and solver output remain separate. A pass establishes behavior on these drawings only.

Connectivity tests compare the Python graph traversal with the TypeScript disjoint sets for a divider, a split, a skipped plane, via branches and a junction split at a bend. Independent expectations cover empty circuits, shared ground, isolated pins, cyclic wiring, named anchors and reordered contacts. Browser checks exercise tracing, edits, cancellation, partial and full junctions, hidden contacts and emulated touch. Netlist tests check the device lines derived from these groups.

Via tests check explicit layer membership, rejected spans and occupied positions, coincident XY on a skipped plane, contact identity across edits, endpoint alignment after a move, deletion warnings, narrow touch and exchange with Python. The [two-layer drawing](docs/workspace.md#try-a-two-layer-drawing) can also be inspected manually. These checks cover structure and editing only.

Same-layer wiring checks exercise both views, signed terminal identity, bends, cancellation, deletion, layer visibility, shared pins, explicit selection at coincident points and emulated touch. A four-wire divider test compares the displayed endpoints with the chosen pins. A separate snapshot with crossing wires on one layer and another wire on an isolated upper layer round-trips through Python without inferred junctions. These checks do not run the drawn circuit.

Source and ground checks cover signed voltages, zero, invalid inputs, polarity under rotation, one-pin reference placement, layer deletion, narrow touch controls and a mixed two-layer snapshot accepted by the Python library. They verify record structure and the editor. The ngspice fixtures remain independent of the drawing.

Resistor checks cover unit conversion, placement, editing, terminal identity and order, cancellation, grid limits, duplicate references, layer deletion and narrow touch controls. The Playwright suite runs a TypeScript snapshot through the Python circuit model and built-in validation. It requires Python on PATH even for the browser suite. This checks data exchange. The standalone ngspice fixtures still use separate hand-written circuits.

Circuit model tests check the identity of edited and replaced records, reference integrity, explicit contacts on stacked planes, terminal order, quantity representation and revision stability. They also reject malformed exchange data and nonzero inputs that would silently round to zero. These are structural checks. Electrical correctness requires separate evidence.

Marker checks exercise selection, snapped movement, projected direction, cancellation, layer separation, confirmation, keyboard use and emulated touch. Tests calculate pointer positions from the displayed plane corners and compare committed coordinates with the inspector. They also interrupt a drag with a second touch and check that the original location survives. No physical touch hardware or electrical behavior is verified by these checks.

Layer checks cover name validation, identity and height after deletion, isolation and visibility recovery, elevated stacks in all camera presets, keyboard and pointer use, modal confirmation, narrow screens and reload. An empty electrical results panel is expected.

Planar checks compare projected corners before and after view changes, verify XY alignment and Z updates, and exercise layer operations, the grid switch, rulers, zoom, keyboard and emulated touch. These checks cover workspace behavior only.

The combined command stops at the first failed stage. Rerun a single stage with the matching command below. Use `npm.cmd` in PowerShell.

| Command | Checks |
| --- | --- |
| `npm run lint` | Ruff checks Python code and formatting under core and tests. It leaves source files unchanged. |
| `npm run typecheck` | Strict TypeScript checks cover editor, browser fixtures and Playwright configuration. |
| `npm run test:model` | pytest checks immutable circuit snapshots, in-memory data exchange, built-in component definitions, terminal order, SI units, parameter domains electrical connectivity and circuit netlists without a solver or browser. |
| `npm run test:solver` | pytest checks both [analytical references](PHYSICS.md), the executable adapter, failure handling, local service, generated circuit listing, DC operating points, sweeps and transient responses. |
| `npm run test:browser` | Builds the standalone application. Playwright checks offline loading, empty states, keyboard controls, panel recovery, blocked storage and layout across eight widths. A separate Three.js fixture checks pixels, WebGL errors and unexpected requests. |

Library browser checks verify offline search, symbol and pin labels, required inputs, keyboard focus, touch layout and preservation of workspace state. The reference solver tests use independent hand-written inputs.

The browser suite also checks the default projection against analytical screen positions and maps all 441 plane intersections back to grid coordinates at three sizes. It exercises half-unit rounding, bounds, keyboard navigation, visibility, reset, pointer and emulated touch at double pixel density. Camera tests check preset directions, fit, edge-on ambiguity, zoom anchors and limits, pointer inspection after resize, keyboard navigation and two-finger gestures. These tests verify geometry and controls only.

The divider tests use 1 part per million relative or 10⁻¹² absolute tolerance in the reported SI unit to allow for printed precision. A missing executable, a timeout, solver diagnostics flagged as errors or warnings, or a missing or duplicate reading fails the test. The tolerance applies only to these ideal cases.

## GitHub Actions and failure handling

[Development checks](.github/workflows/checks.yml) runs for pull requests targeting main, pushes to main and manual dispatches. The workflow uses one standard Ubuntu runner with a ten-minute limit. New runs cancel superseded checks on the same branch or pull request. Private repository runs consume the account's included Actions allowance.

Open the failed run in **Actions → Development checks**. The summary identifies the failing stage. Check the log first. After setup succeeds, later stages can run even if an earlier check fails. The job retains a failing status. On failure, available pytest XML and browser screenshots are uploaded for three days. Setup failures may have logs only.

Repeat the failed command locally at the same commit. Check the Python interpreter, npm lock file, browser channel and ngspice version before changing tolerances. A blank or solid frame fails the rendering test. A missing browser or WebGL context must be fixed explicitly. The Windows checks can use hardware acceleration. Hosted checks request software rendering.
