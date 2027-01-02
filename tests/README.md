# Tests

- [Heatmap checks](../TESTING.md#heatmap-checks) compare projected readings with solver mappings and analytical references across layers, waveform samples and parameter cases.

- [Model library checks](../TESTING.md#model-library-checks) exercise SPICE text, preset selection, project persistence, direct inclusion of the downloaded file in ngspice and the effect of a changed coefficient.

- [Parameter sweep checks](../TESTING.md#parameter-sweep-checks) cover independent component variants, all four analyses, cross-run comparisons and failed or stale batches.
- [Waveform checks](../TESTING.md#waveform-checks) compare plotted coordinates against solver samples, verify probe and table synchronization and exercise keyboard, mouse and touch controls.
- [AC checks](../TESTING.md#ac-checks) cover complex transfer functions, phase, grid integrity, signed terminal currents, cutoff gain and agreement between graphical controls and `.ac`.
- [Transient checks](../TESTING.md#transient-checks) cover finite-slope pulses, ideal RC and RL responses, current controls, time-series integrity, graphical and directive parity and point-by-point probes.

- [One-layer and two-layer divider verification](../TESTING.md#one-layer-and-two-layer-divider-verification) combines the hand-written cases in `test_ngspice.py` with `browser/divider-verification.ts`, invoked by the existing local solver suite. It checks a direct-wire circuit against the stacked equivalent in series and bypass configurations, including probes, undo, saved projects, electrical balances and a wrong-pin control.

- `test_operating_point.py` exercises signed DC solutions, retained inputs, raw file revisions, reordered vectors, stable device and conductor IDs and invalid raw data. `test_solver.py` checks both local operations. `browser/solver.spec.ts` runs edited projects through the launched workspace and tests both result views, DC probes in both projections, late responses, mismatched mappings, diagnostic navigation and recovery. The solver tests include a real singular deck, controlled failure messages with valid raw files and rejected HTTP uploads.

- `test_netlist.py` checks circuit-only SPICE generation. `browser/netlist.spec.ts` compares actual downloads against the Python generator and hand-written lines, including edits and blocked exports. `test_ngspice.py` also reads the generated stack into the installed solver for a logical listing.

- `browser/projects.spec.ts` opens the published example, checks browser downloads and fresh sessions, compares the circuit with the Python core and checks malformed input, cancellation and unsaved-edit behavior.

- `browser/history.spec.ts` verifies undo and redo against full circuit records, routed paths and Python revisions. The connectivity, diagnostics, objects, vias and wires suites also check recovery in the running editor.

- `test_diagnostics.py` checks ideal DC topology against explicit expectations. `browser/diagnostics.spec.ts` exercises the live report, cross-layer navigation, source edits, repair and agreement with the core.

- `test_connectivity.py` checks conductor groups, ground, aliases, splits, cyclic paths and via ordering. `browser/connectivity.spec.ts` compares independent Python and TypeScript results and checks junction placement, crossings and net tracing in both views.

- `browser/vias.spec.ts` checks explicit via contacts, hidden and skipped planes, moves, edits, deletion, emulated touch and Python model exchange.

- `browser/wires.spec.ts` checks same-layer routing, terminal identity, wire lifecycle, a four-wire divider drawing and explicit wire exchange with Python.

- `browser/sources.spec.ts` checks signed DC inputs, pin identity and polarity, ground references and mixed-component snapshots across layers.

- `browser/resistors.spec.ts` checks placement and edits in both views, SI conversion, IDs, layer scope, emulated touch and Python acceptance of the editor model.

- `test_library.py` checks built-in definitions, SI units, signed inputs, malformed records and versioned lookup.
- `browser/library.spec.ts` checks offline catalog details, search, keyboard access, touch layout and unchanged circuit controls.

- `test_circuit.py` exercises circuit identity, ordered terminals, revision changes, explicit layer contacts, SI value handling and strict in-memory JSON exchange.
- `test_solver.py` covers executable discovery, process records, timeout and diagnostic failures, signed reference readings and the restricted local check endpoint. `browser/solver.spec.ts` exercises the standalone and launched workspaces.
- `test_ngspice.py` runs two independent DC divider cases against the installed console solver.
- `browser/render.spec.ts` builds `browser/cube.ts` with Vite and checks pixels with Playwright in an offline browser context.
- `browser/shell.spec.ts` opens the built HTML file offline and checks application controls, empty states and responsive layout.
- `browser/grid.spec.ts` checks reference positions, projection round trips and coordinate inspection on the offline grid.
- `browser/camera.spec.ts` checks preset directions, fit, projection under navigation, zoom bounds and mouse, keyboard and emulated touch controls.
- `browser/layers.spec.ts` checks layer state, visibility recovery, height-aware projection, commands, dialogs and session reset.
- `browser/planar.spec.ts` checks camera independence, layer selection, planar coordinate inspection, ruler behavior, keyboard controls and emulated touch in a narrow viewport.
- `browser/objects.spec.ts` checks the same markers across both projections, edits on the active layer, rejected drops, gesture cancellation, keyboard operation, deletion and touch controls.

See [Testing](../TESTING.md) for the commands. Keep fixtures small and independent of private measurements. Add application tests alongside each future feature.
