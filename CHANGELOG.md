# Changelog

## Unreleased

- Added [voltage and current heatmaps](docs/workspace.md#voltage-and-current-heatmaps) in the 3D stack and planar view. Inspect signed device currents, node voltages or AC magnitudes at the selected sample. Each quantity keeps one scale across layers and parameter cases.

- Added offline [SPICE model import and export](docs/workspace.md#import-and-export-spice-models) for diodes, NPN and PNP transistors and Level 1 NMOS and PMOS devices. Preview libraries, use a preset or copy a model into one device. Download individual cards or a complete supported library.

- Added [parameter sweeps](docs/workspace.md#sweep-a-parameter) across operating point, DC sweep, transient and AC analyses. Choose one component field, enter a range or ordered list and compare checked responses across runs. Includes numeric `.param` constants and `.step param` input.

- Added [interactive waveforms](docs/workspace.md#inspect-waveforms) for DC sweeps, transients and AC analysis. Compare two signals, zoom, measure differences and share a sample cursor with tables and probes in either circuit view.

- Added [small-signal AC analysis](docs/workspace.md#run-an-ac-analysis) with graphical and `.ac` inputs, linear, decade and octave sweeps, voltage and current phasors, voltage gain and frequency probes in both views.

- Added [transient analysis](docs/workspace.md#run-a-transient-analysis), a pulse drive for one independent voltage or current source, signed time samples, live probes and a [two-layer RC example](examples/two-layer-rc-pulse.piespice.json).

- Added [DC sweeps](docs/workspace.md#run-a-dc-sweep) of independent voltage and current sources. Configure the range graphically or with a `.dc` line, compare signed readings by device and probe individual bias points in either view.

- Added editable diode, NPN, PNP, NMOS and PMOS models, generated SPICE model cards, signed operating-point probes and a [two-layer bias example](examples/semiconductor-bias.piespice.json).

- Fixed a false busy response when a new request arrived immediately after an invalid circuit was rejected.

- Added independent DC current and linear E, G, F and H sources. Added four-pin voltage sensing, cross-layer current controls, feedback wiring checks, signed probe methods and a two-layer [example](examples/controlled-sources.piespice.json).

- Added ideal capacitors and inductors to both editor views, projects, SPICE export, DC checks, operating point tables and probes. Added a two-layer LC divider example and regression tests.

- Added one-layer divider and bypass projects. Extended `npm run verify:divider` to compare direct wiring with the two-layer stack and record the numerical differences.

- Added a two-layer divider bypass example and a repeatable verification command. It checks hand-written ngspice inputs, a 3D wire edit, voltage and current probes, conservation laws, undo, reopening and rejection of a shorted source.

- Added DC failure diagnostics, navigation to recognized singular nodes and source branches, and manual retry. Failed runs retain local evidence and withhold readings. Improved delivery of rejection statuses for in-flight workspace requests.

- Added DC voltage and signed device current probes on the active layer in 3D and 2D. Pick directly on the drawing or choose from a target list. Unsolved conductors and ambiguous crossings have no automatic numeric reading.

- Linked DC readings to the circuit revision and stable IDs. Added device pins to the SPICE table and a Devices view with signed voltage drops, source currents and calculated resistor currents. Stale or mismatched mappings block display.

- Enabled local DC operating points from Run. Added signed readings in Results, job records, independent input checks and stale-response protection. Standalone editing and circuit-only export remain available.

- Added offline SPICE preview and .cir export for committed single-layer and stacked circuits. Trace net shares the generated node numbers. Wiring errors block export and advisories remain visible. Added independent Python generation and a real ngspice listing test.

- Connected the local workspace to the ngspice console executable. Added a Windows launcher, a command-line check, fixed divider readings in Log, per-run evidence and executable failure tests.

- Stabilized the narrow touch test by measuring the current layer and viewport together during redraws.

- Added local project copies, File menu commands and shortcuts, unsaved-edit warnings, validation before replacement and a [two-layer example](examples/two-layer-divider.piespice.json). Reopening restores drawing geometry, circuit identities, layers and both cameras.

- Added shared undo and redo for the last 100 committed drawing edits in 3D and 2D. Restore layer contents, via contacts, wire routes, junctions, components and markers from the toolbar, Edit menu or keyboard.

- Enabled **Check** in 3D and 2D. The live report distinguishes DC topology errors from advisory wiring warnings and links affected pins to the layer and net inspector.

- Added net tracing and automatic branch detection across layers, a shared reference node 0, explicit junction insertion and selective splitting at wire crossings. Cross-checked the editor with a separate Python connectivity implementation.

- Added interlayer via placement, layer selection, editing and movement in both views. Same-layer wires can now terminate at via contacts. The inspector shows wires per layer and deletion warnings include affected wires on other layers.

- Measure wire endpoints and pins together after a camera redraw to avoid stale SVG coordinates in browser checks.

- Enabled same-layer pin-to-pin wires in the 3D and 2D editors. Added bend previews, overlapping pin selection, endpoint inspection and confirmed wire removal. Checked wire snapshots against the Python core.

- Enabled independent DC voltage sources and ground in the 3D and 2D editors. Added signed SI input, polarity indicators, rotation around the ground pin and mixed-component snapshot tests.

- Added resistor placement, value and reference editing, snapped movement, rotation and confirmed deletion across both workspaces. Added library category search and checked resistor snapshots against the Python core.

- Synchronized the camera resize test with the grid redraw before sampling the cursor position.

- Added a shared, versioned component library for the ideal resistor, DC voltage source and ground. The offline editor now supports search and read-only symbol previews. The Python core checks ordered terminals, required inputs, SI units and accepted values.

- Added the Python circuit model with stable UUIDs, ordered terminals, SI quantities, explicit connections, structural validation and deterministic revisions. Added a separate circuit model test stage locally and on GitHub Actions.

- Added direction markers on the active layer with selection, snapped movement, 90° rotation and confirmed deletion in 3D and 2D. The inspector lists markers and shows the selected position and orientation. Layer deletion warns how many markers will be removed.

- Added the 2D active-layer workspace with coordinate rulers, a layer picker, independent pan and zoom, and keyboard switching between 2D and 3D.

- Added session layer creation, selection, naming, visibility, isolation, restoration and confirmed deletion. Grid inspection follows the active Z coordinate and camera fitting includes the visible stack.

- Added camera rotation, pan, zoom, fit, reset and eight preset views with mouse, keyboard and touch controls. Pointer inspection pauses when XY is edge-on.

- Added a right-handed 3D reference grid with live coordinates, pointer and keyboard inspection, grid visibility controls and automated projection tests. The standalone build now includes the Three.js license.

- Added a standalone offline application shell with accessible menus, configurable panels, focus mode, help and empty Results, Netlist and Log views. Added offline browser tests for the shell.

- Added an offline workspace design review and command map with five illustrated states for a two-layer divider.
- Added Ruff, strict TypeScript, two ngspice reference checks and an offline WebGL render test. Added a GitHub Actions workflow with job summaries and failure diagnostics.
- Adopted PieSPICE 3D as the project name.
- Defined the 3D-first architecture and staged development plan.
- Pinned project-local Python and JavaScript development tools.
- Established the repository layout, contribution instructions and research validation criteria.
