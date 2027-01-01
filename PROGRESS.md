# PieSPICE 3D progress

**Step 26 of 80.** DC readings now link to stable circuit IDs and the submitted revision.

| Step | Completed work |
| --- | --- |
| 1 | Inspected Windows hardware, installed tools and dependency gaps. |
| 2 | Chose a local TypeScript and Three.js editor, Python and ngspice. |
| 3 | Pinned dependencies and checked a small offline 3D render and an analytical voltage divider. |
| 4 | Established the repository, license, contributor guidance, milestone plan and private GitHub remote. Rebuilt dependencies on the project drive. |
| 5 | Added local lint, strict type checking, two analytical solver cases, offline rendering and a GitHub Actions workflow. |
| 6 | Reviewed the workspace, menu and tool layout using an offline mockup. Compared stack, planar, edited, updated and error examples. |
| 7 | Built the offline shell with menus, collapsible panels, focus mode, help and separate Results, Netlist and Log tabs. |
| 8 | Added a right-handed reference grid, axes, cursor readout and pointer, touch and keyboard inspection on the XY plane. |
| 9 | Added rotation, zoom, pan, fit, reset and eight preset views with mouse, keyboard and touch controls. |
| 10 | Added layer creation, selection, renaming, hiding, isolation, restoration and confirmed deletion. Camera fit covers the visible stack. |
| 11 | Added a locked 2D view with coordinate rulers, active-layer picker and independent pan and zoom. Both views share the cursor and layer state. |
| 12 | Added selection, grid-snapped movement, quarter turns and confirmed deletion for non-electrical markers in both views. |
| 13 | Added immutable circuit snapshots, UUIDs, SI parameters, explicit references, revision tracking and checked in-memory JSON exchange. |
| 14 | Added a shared, read-only library for an ideal resistor, a DC voltage source and ground, with searchable symbol previews and validation of built-in instances. |
| 15 | Added resistor placement and editing, explicit resistance conversion, stable pin IDs and shared 3D and 2D state. Added category search and the library expansion plan. |
| 16 | Added placement and editing for signed DC voltage sources and ground with stable ordered pins across layers and projections. |
| 17 | Added same-layer pin-to-pin wiring, orthogonal routes with optional bends, wire inspection, deletion and snapshot exchange. |
| 18 | Added via placement, explicit contact layers, same-layer wiring to pads, shared movement, editing, deletion and junction exchange with Python. |
| 19 | Added node extraction in TypeScript and Python, stack-wide net tracing, a shared ground node and explicit junctions with selective wire splitting. |
| 20 | Added read-only wiring checks, a live output tab, layer and pin navigation, independent Python checks and fault-and-repair tests. |
| 21 | Added session undo and redo with toolbar, menu and keyboard controls. Restored drawing identities, routes, via contacts, layer contents and selection across both views. |
| 22 | Added File commands, versioned JSON project copies, import validation, unsaved-edit warnings and a reusable two-layer divider. |
| 23 | Added the console adapter, local launcher, solver check in Log, isolated process records and reference checks independent of the active drawing. |
| 24 | Added deterministic circuit netlists in Python and the offline editor. Matched Trace net labels, linked wiring findings and enabled .cir downloads. |
| 25 | Enabled Run for the local workspace, retained DC solver records, displayed vector readings and cleared stale results after edits. |
| 26 | Added revision checks for raw DC files, UUID mappings for conductors and devices, connected pin labels and a signed device table. |

After relocation the checks passed on Windows with Chrome and Edge. Both rendered the offline WebGL sample. The separate ngspice installation test returned 0.5 V and 0.5 mA for a 1 V supply and two 1 kΩ series resistors. These checks cover development tools only.

Step 5 passed locally on Windows with ngspice 47, Chrome and Edge. A deliberately incorrect midpoint in an isolated copy produced the expected test failure. The workflow passed actionlint. Check the Actions run for the exact commit before relying on a hosted result.

The [Step 5 workflow on main](https://github.com/Fearless-Nirvik007/PieSPICE-3D/actions/runs/52934730525) passed on Ubuntu. For Step 6, the [design preview](docs/workspace-review.html) was checked offline in Chrome and Edge at six widths from 320 to 1440 pixels. The preview uses fixed reference values. Design preferences are proposals for review.

Step 7 checks cover [workspace](docs/workspace.md) navigation, empty states, layout recovery and offline operation. The first strict check caught a generic element type in button tooltip setup. The selector now specifies buttons. The smallest layout initially wrapped the last tool and menu onto separate rows. Reduced small-screen spacing keeps them together. Toolchain checks and a static illustration provide no electrical validation.

Step 8 passed the local Chrome and Edge suites. The first strict check caught a mismatch in ray input, corrected by using a Three.js Vector2. Declaring ES modules also removed a Three.js test loading warning. The tests check reference positions and all 441 grid points at three viewport sizes. Touch was emulated. The grid represents schematic positions only. The [compatibility goal](docs/workspace.md#compatibility-goal) records how future graphical and text-driven analyses will be tested.

Step 9 passed 17 tests in each local Chrome and Edge run, plus strict type checking, lint and the two standalone solver tests. Initial camera checks exposed signed zero in rounded test coordinates and a reference to a replaced SVG element. Tests now normalize signed zero and read the origin from the persistent viewport. An immediate tap after an emulated pinch sometimes failed to produce a click. Suppressing the browser's default multi-touch gesture within the grid resolved this in repeated checks. Physical touchscreens remain untested. Edge-on views pause ambiguous pointer lookup.

Step 10 passed the 23-test suite in Chrome and Edge, strict type checking, lint and both standalone solver checks. The active layer shortcut sits below the grid to keep coordinate targets accessible during zoom and pan. The five-unit display spacing has no physical interpretation. Layer state resets on reload. No circuit connectivity or electrical results are produced by these layers.

Step 11 passed 28 tests each in Chrome and Edge, plus lint, strict type checking and two standalone solver reference cases. The first ruler test treated zero-width vertical SVG paths as invisible. Screenshots confirmed drawn ticks. The revised checks verify tick count, stroke and visible scale labels. Tests also exercise the two cameras, XY alignment across heights, layer operations, 800% zoom and emulated touch at 320 pixels. No electrical results are computed by the view.

Step 12 passed 35 browser tests each in Chrome and Edge, lint, strict type checking and the two standalone solver cases. Five initial failures exposed overlapping accessible names for the layer picker and delete controls. Distinct names resolved them with the existing tests unchanged. New tests cover cross-view editing, the same XY point on two layers, invalid moves, selection, deletion and interrupted touch gestures. Touch input was emulated. Marker labels can overlap at low zoom. Markers reset on reload and supply no electrical validation.

Step 13 passed 38 model tests, both standalone solver references and 35 browser tests each in Chrome and Edge. Ruff, strict TypeScript and actionlint passed. A targeted check showed that the JSON decoder rounded 1e-999 to zero. The model now rejects silent underflow and tests genuine zero separately. A long validation line flagged by Ruff was corrected. These checks cover data integrity. The model has no component library, editor bridge or electrical analysis yet.

Running pytest directly initially failed to import the core, while the npm command worked. Setting the repository root as the pytest import path fixed direct invocation.

Step 14 passed 38 circuit model tests, 28 library tests, two standalone solver references and 39 browser tests each in Chrome and Edge, plus lint and strict type checking. Both the development server and offline build displayed the catalog. Tests reject swapped source terminals, wrong units, missing values and unsupported built-in versions. Touch was emulated. The solver fixtures still use independent inputs. These checks provide no electrical validation for library instances.

The first Step 14 run on main failed the existing camera resize test on Ubuntu. Delaying the resize callback locally reproduced the stale marker measurement and the unexpected origin reading. The test now waits for the plane to redraw and verifies both keyboard coordinates before checking the original pointer target. No production behavior or tolerances changed.

Step 15 passed 66 Python circuit and library checks, both standalone solver references, lint, strict type checking and 46 tests each in Chrome and Edge. A two-layer editor snapshot round-tripped through the Python core and library. Browser tests include cancelled and invalid edits, pin order, boundary checks and emulated touch. The editor still has no wiring or simulation. Labels can overlap, and reloading clears the session.

Step 16 passed 66 Python model and library checks, two independent solver references, lint, strict TypeScript and 52 tests in each of Chrome and Edge. A mixed two-layer snapshot round-tripped through the Python library. Polarity, zero and negative voltages, distinct ground pins and touch controls were checked. Touch was emulated. Electrical connectivity and simulation are pending.

Step 17 passed lint, strict TypeScript, 66 Python model and library tests, two independent solver references and 60 browser tests each in Chrome and Edge. A four-wire divider retained its chosen pins in both views. A separate crossing-wire snapshot round-tripped through Python with no implicit junctions. The initial preview test selected the last child instead of the last polyline. The narrow touch test expected all desktop ruler ticks even when clipped. Both selectors now check the intended elements. Touch was emulated. Routes can overlap and drafts are session-only. The drawn circuit has no solver results.

The initial Step 17 Ubuntu run reported a 262.2 pixel discrepancy after hiding a layer. A forced refit reproduced the same offset when the test held a detached SVG wire. Sampling the current wire and its pin together from the persistent viewport measured less than 0.0001 pixel locally. The regression check now uses that viewport and keeps the original 0.01 pixel limit. No drawing code changed for this correction.

Step 18 passed strict TypeScript, lint, 66 Python circuit and library tests, two independent ngspice references and 67 browser tests each in Chrome and Edge. Type checking initially caught assignments to read-only via contact geometry. Moves now update the shared column and rotation is disabled for vias. The first hidden-layer check used the visible caption instead of the accessible button name. The corrected check passed. A three-layer snapshot with the middle layer skipped round-tripped through Python. A two-layer drawing with two vias was inspected in both views. Touch was emulated. These checks do not validate a simulation of the drawing.

Step 19 passed lint, strict TypeScript, 70 Python model tests, two independent solver references and 74 tests each in Chrome and Edge. Initial type checking caught component-only editing and rotation assumptions for junctions. The corrected controls support moving and deleting junctions. Python and TypeScript agreed on endpoint groups and branch IDs before and after a divider edit. Both views were checked with a traced two-layer divider. Touch was emulated. Net labels are temporary, and no simulation of a drawn circuit has been validated.

Step 20 passed lint, strict TypeScript, 82 Python model checks, two standalone ngspice references and 78 tests each in Chrome and Edge. The first narrow-layout test looked up Run by accessible name while that disabled control was hidden. The corrected test inspects the disabled toolbar control directly. The first manual repair attempt targeted the layer selected by the fault link. Returning to L1 before wiring cleared the report. The browser regression now explicitly navigates to the L1 via contact. A complete two-layer divider passed, and cutting the return restored warnings. These checks cannot verify intended wiring, predicted currents or physical behavior. Solver references still run independently of the drawing.

Step 21 passed lint, strict TypeScript, 82 model tests, two standalone ngspice references and 83 tests each in Chrome and Edge. Every snapshot and wire path in a multilayer edit sequence matched after undo and redo. Python revisions matched the originals on undo. In the offline two-layer divider, deleting L1 produced a missing-ground error and two warnings. Undo restored both vias and cleared the report. Redo reproduced the findings. The first implementation cleared wire selection on restoration. Selection now returns with the wire and has a regression check. No test failures were observed. Touch was emulated. History resets on reload, and memory usage for large arrays remains unmeasured.

Step 22 passed lint, strict TypeScript, 82 Python model tests, two standalone ngspice references and 89 tests each in Chrome and Edge. The two-layer example reopened with the same circuit revision, six wires, two vias, three nets and no wiring findings. An initial numerical rejection test used a comma that did not follow the example voltage, leaving its test input unchanged. The corrected test targets the actual field and verifies each mutation. Invalid and cancelled imports preserved the current drawing and history. The editor can request a download but cannot confirm that the user kept the file. Version 1 limits project files to 10 MiB. Simulation of saved drawings is still pending.

The initial Step 22 Ubuntu PR run passed 88 of 89 browser tests. The existing narrow touch test measured a detached plane after a redraw. A forced redraw at 320 pixels reproduced the missing parent while the persistent SVG still had all four current corners. The test now reads both geometries together from that SVG. The same touch test passed ten repeated Chrome runs. Its coordinate expectations and application code are unchanged.

Step 23 passed lint, strict TypeScript, 82 model tests, 19 solver and local service tests and 92 browser tests each in Chrome and Edge. On Windows, ngspice 47 returned 0.1 V and 0.15 V at the midpoints and −10 µA and −5 µA into the sources. The Windows launcher was checked with the browser handoff captured for an HTTP request. Separate browser tests used the live service. Stopping the launcher cleared the previous report on retry. No local test failures were observed. The fixed check does not simulate project files. Solver records stay local and require manual storage management.

Step 24 passed lint, strict TypeScript, 96 model tests, 20 solver and service checks and 95 tests each in Chrome and Edge. A planar equivalent and the two-layer example produced identical netlists. The browser download matched Python and the hand-written reference byte for byte. ngspice 47 listed both resistors and the source with the expected nodes and values. A cut return split the node and raised warnings. A second cut blocked export and cleared the preview. Undo restored the original output. The 320-pixel preview fit the viewport. The initial Windows run passed. No project operating point was requested or validated.

The first Ubuntu Step 24 run passed all 95 browser tests. ngspice 42 listed all three expected devices but interactive mode emitted a missing graphics interface error on the headless runner. The listing test now sources the unchanged export from a separate batch script. The device assertions and error detection remain intact. Windows ngspice 47 listed the same devices in batch mode with empty standard error. Ruff flagged a long line in the new test input. Shortening its title resolved the finding.

Step 25 passed Ruff, strict TypeScript, 96 model tests, 36 solver and service checks and 98 browser tests each in Chrome and Edge. A Windows ngspice 47 experiment showed that generic print-all output could label a single voltage as “all” and show constants for an all-ground drawing. Run uses an ASCII raw file with explicit vector checks and requires a non-ground device node. The editor returned 150 mV and −5 µA for the example and −300 mV and +10 µA after changing the source to −0.4 V. Delayed replies, failed retries and edits left no stale readings. These are development checks on ideal circuits. No research accuracy claim is made.

The [initial Ubuntu run](https://github.com/Fearless-Nirvik007/PieSPICE-3D/actions/runs/53181815909) passed the solver checks and 97 of 98 browser tests. An existing project-file test timed out waiting for the Ctrl+O file chooser after saving a fresh blank project. Its screenshot showed the new name and a closed save dialog. The same test passed 12 consecutive local runs with software rendering. The cause remains uncertain. The test and its timeout are unchanged.

Step 26 passed strict TypeScript, Ruff, 96 model tests, 41 solver and service checks and 100 browser tests each in Chrome and Edge. Ruff initially flagged a long comment, which was shortened. Windows ngspice 47 returned the expected two-layer voltages. The device view showed drops of 50 mV and 150 mV, calculated resistor currents of 5 µA and source current of −5 µA. Renaming R1 to R_Z changed the vector order and preserved its UUID and drop. Reversing the pin assignment reversed the resistor signs. Tests also covered split connections, unused conductor IDs, reordered raw vectors, mismatched revisions and an earlier HTTP response. The browser view was checked at 320 pixels. These tests cover ideal DC cases. Calculated resistor currents can lose precision for nearly equal terminal potentials.

**Next step upon request** — Step 27. Inspect voltage and current probes.
