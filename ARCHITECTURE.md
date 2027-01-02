# Architecture decisions

The planned application runs locally. The editor uses TypeScript, Three.js and Vite. Python manages the circuit model and ngspice jobs. GitHub is for development and distribution. It is not a runtime dependency.

## Data flow

1. The editor places devices, terminals, conductors and vias with stable identifiers. Spatial position alone never defines an electrical connection.
2. The circuit model records named nets, explicit connections, device orientation, layers and SI quantities in versioned project data.
3. The local Python service runs installation checks, DC operating points, DC source sweeps, transient and AC analyses. The editor and Python core generate circuit descriptions independently. The service validates structured circuit data and regenerates its own solver input. Run ngspice in an isolated job directory with explicit arguments, logs and a timeout.
4. Match signed results to component IDs and the circuit revision. Reject missing outputs and mark results stale after electrical changes. Planar and 3D views share the same data.

## Circuit model

The [Python circuit core](core/README.md) holds immutable, versioned snapshots. A stable UUID identifies each circuit, layer, component, terminal, junction, wire, via and named net. References use these IDs independently of display labels, coordinates or array positions. Wire endpoints, via contacts and net anchors are explicit. No connectivity is inferred here.

The core checks record structure and reference integrity when a snapshot is constructed or exchanged in memory. Its content revision includes component orientation, ordered terminals and SI values. Camera and marker state remain outside the model. Each editor layer has a UUID alongside its short numeric label. Components and ordered terminals receive stable UUIDs on creation. The editor can assemble a schema 1 snapshot of committed components and all layers, including hidden ones. Source outputs stay ordered + then −. The E and G controls follow as C+ then C−. F and H refer to an independent voltage source by component UUID. A rename resolves to the new reference at export. Deleting the source clears the link in the same history entry, including across layers. Ground has one pin named 0 and no numeric parameters. A test checks the snapshot against the Python library. The standalone editor has no running Python service.

## Local project files

[Project format 1](docs/project-format.md) embeds a schema 1 circuit snapshot and separate drawing, stack and view data. The editor downloads a local JSON copy. The [file reader](editor/project-format.ts) rejects invalid record shapes and ambiguous numeric or duplicate-field inputs. The [project loader](editor/project.ts) builds a detached graph, resolving device terminals and via contacts by ID. It checks layer membership, placement, counters, drawing order, routes, parameter units and the built-in catalog before installation.

The [File commands](editor/project-panel.ts) request confirmation before replacing a changed drawing. A successful load replaces the existing stack and object collections, clears history, selection, previews and trace, recomputes connections and restores both projections. UI layout preferences remain browser-local. The change indicator compares committed circuit and drawing content with the last opened or downloaded snapshot, excluding counters and view changes. Download completion is outside the editor’s control.

## Component library

The [built-in catalog](models/components.json) is the only source of component kind keys, terminal order, parameter rules and preview text. The editor bundles this data into the offline HTML and supplies symbol geometry. The Python [library](core/library.py) reads the same file relative to the source package. The browser can inspect the catalog without running Python.

Versioned kind keys are part of the circuit revision. The core checks reserved `builtin.` kinds during circuit construction and JSON exchange. The strict library check also rejects unresolved custom kinds. Generic circuit records remain available for structural tests. The library does not infer connections, generate a netlist or execute a solver.

## Project locations

| Directory | Responsibility |
| --- | --- |
| editor/ | 3D interface and planar editing |
| core/ | Circuit model, project storage and solver adapter |
| models/ | Device definitions with provenance and supported ranges |
| examples/ | Reproducible, redistributable sample circuits |
| tests/ | Automated verification and regression cases |
| docs/ | Developer and user guides |

The first electrical model uses explicit resistor values. The diagram does not infer fields, parasitics or temperature from geometry.

## Workspace coordinates

The editor uses right-handed schematic coordinates. X and Y span the horizontal plane and +Z points up. The origin is a spatial reference, independent of electrical ground. Three.js projects reference geometry through an orthographic camera. An SVG overlay draws the projected lines and labels in CSS pixels. Ray intersections with the active layer use the same camera and viewport. No screen-space measurement creates a connection or sets a device parameter.

### Layers

The editor owns a project stack ordered by increasing Z. Identifiers increase monotonically within the session. Names and visibility can change independently of identity and height. Isolation temporarily overrides the hidden flags. Active-layer grid inspection is independent of drawing order. The five-unit display interval carries no physical or electrical assumptions.

### Session edit history

The [editor history](editor/history.ts) wraps one committed drawing operation at a time. The layer stack and workspace objects register their editable fields and ordered collections. The history compares their values before and after the operation and retains changed fields and copied lists of references. Restoring those references preserves the original instances, UUIDs, terminal order and contact ownership. A junction split replaces the affected route segments. Committed bends and pins are treated as immutable. Layer deletion prunes dependent wires and contacts before the history entry closes.

Undo and redo restore the edit's active layer and selection. The editor drops previews, refreshes the layer controls, rebuilds connectivity and updates visible checks. Navigation, visibility and isolation are outside drawing history. The active layer can be revealed to show the edit. Display counters continue increasing after undo. No history is written into the schema 1 circuit or browser storage.

The last 100 edits are retained. A new change clears the redo stack. Empty changes create no entry. Comparing fields and lists takes time proportional to drawing size per commit. Measure the memory cost of retained lists before scaling to large generated arrays.

### Same-layer wires

Each committed wire has a UUID and a pair of ordered terminal references. The editor accepts two distinct pins of committed components on the active layer, rejects repeat pairs in either order and permits multiple wires to share a pin. Moving or rotating a part reprojects the same pins. Deleting a part or layer removes its wires in the same update.

Grid waypoints and bend direction belong to the project drawing. Only the wire UUID and the two endpoint UUIDs enter the schema 1 snapshot. Drafts, crossings and bends alone never add contacts. An explicit junction command uses the active layer and snapped route points to offer wires to split. Confirmation replaces the selected paths with sections sharing a new junction UUID. Other paths remain independent.

### Electrical connectivity

The [editor](editor/connectivity.ts) groups endpoints with disjoint sets. The [Python core](core/connectivity.py) independently traverses an adjacency graph. Both consume the same schema and return endpoint, branch, wire and via IDs, ground status and anchored names per node. Results are sorted by endpoint UUID for cross-checks. No derived node is written into the snapshot or assigned a stored net name.

The [inspector](editor/net-panel.ts) recomputes groups from committed data on object refresh, including hidden layers. It holds an endpoint UUID for the active trace. Display numbers match netlist node names and can change after edits. Projection and camera changes only repaint highlights. See [electrical conventions](PHYSICS.md) for the ground and branch rules.

### Wiring diagnostics

The inspector and Checks tab share one committed snapshot, endpoint label map and extracted node list per editor refresh. The editor checks all layers regardless of the current camera. Labels only affect display. Selecting a finding navigates by endpoint ID and reuses the inspector trace. Report data is transient and never enters a circuit revision or solver output.

The TypeScript checker uses separate disjoint sets for DC paths, current balance, voltage dependence and ideal voltage constraints. Capacitors contribute pins without creating DC paths. Inductors constrain the DC voltage difference to zero and keep a separate current branch. The Python checker validates catalog membership and traverses the device graph independently for reachability. Both check voltage branches in UUID order for loops of fixed constraints or freely circulating currents. Nonzero controlled sources contribute to the balance and voltage checks according to their output and control ports. These structural checks let the solver evaluate possible feedback paths. Findings carry severity, a stable rule code and sorted endpoint IDs. The panel chooses one target in drawing order for navigation. See [DC wiring checks](PHYSICS.md#dc-wiring-checks).

### Interlayer vias

A via owns one XY position and one contact per selected layer, sorted by height. Each contact is a selectable wire endpoint on its own layer. The model snapshot represents the contact as a junction and the via as an explicit list of those junction IDs. No synthetic components or wires are created. Intervening layers have no contact unless selected. Visibility does not change the snapshot.

Moving the via changes the shared XY. Editing membership retains existing contact IDs and refuses to drop a wired contact. Deletion removes the via, its junctions and all incident wires together. A layer deletion keeps a reduced via when at least two contacts survive. Otherwise the whole via and its remaining wires are removed after the layer warning.

### Direction markers

Both cameras project a single collection of project annotations. Each marker belongs to a layer by reference and has integer XY coordinates and an angle in quarter turns expressed in degrees. Its Z comes from that layer. The active layer limits picking and occupancy checks. A drag preview changes only the display until a valid drop. Changing active layers clears selection and removing a layer discards its markers. Session marker labels have no role in circuit identity, connectivity or solver input.

### Camera navigation

The workspace starts in 3D. Both modes share the layer stack, active layer, grid visibility, coordinate cursor and output panels. Planar mode projects only the active layer through a separate orthographic camera locked to +Z looking down. The layer picker and explorer use the same selection action. Switching modes changes the projection without modifying the layer visibility flags. Each mode retains its own framing, pan and zoom for the session.

The orthographic camera orbits the midpoint of the visible stack. Azimuth is measured from −Y toward +X. Elevation spans −90° to +90°. An explicit rotation defines the camera basis at both poles. The fitted scale covers the projected XY footprint, visible Z span and axis tips. Pan offsets and zoom anchors use fractions of the viewport relative to its center. Rotation, zoom and pan change only the projection. Edge-on views suppress ambiguous XY pointer hits.

## Model libraries

`editor/spice-models.ts` parses a restricted numeric grammar against the component catalog. Validate every logical card, field and unique name before replacing the in-memory preset list. `editor/model-panel.ts` reviews local text and decodes files with a byte limit and strict UTF-8. A later selection, text edit or dialog session supersedes pending reads. The device form copies compatible coefficients into its draft. Existing project validation, IDs, history and solver boundaries apply on commit. Project schema and local service endpoints are unchanged.

Standalone project export and the circuit netlist share one card writer. Export reads the committed snapshot across the stack without requiring complete wiring. It uses one `PS_<reference>` card per device. Preset export retains the imported identifier. No source text, foreign model names, commands or filesystem paths are interpolated into solver input. The Python core emits its own cards from numeric parameters.

## Circuit netlist

The [editor generator](editor/netlist.ts) works offline. It shares node numbering with Trace net and consumes the committed snapshot and connectivity used by Checks. The [panel](editor/netlist-panel.ts) invalidates its cached output on each object refresh. Visible previews update immediately. Both export controls use the current generation and never mark the project as saved.

The independent [Python generator](core/netlist.py) validates the library and wiring before returning circuit text, warnings and the input revision. Both implementations visit devices in ASCII order by uppercase reference, preserving spelling and ordered pins. Only editor-safe resistor, capacitor, inductor, source and semiconductor identifiers can enter a device line. Assign `0` to global ground and `N1`, `N2`, … to other groups on first encounter. Unused groups appear only in the inspector. Names, coordinates, angles and layer visibility never create electrical connections.

Both versions emit the same ASCII title, device lines with decimal SI values and final `.end` with LF termination. Errors prevent generation. The checks and export are independent of the local service. The circuit export contains no analysis directives.

## Local ngspice execution

The optional [workspace launcher](core/workspace.py) serves the bundled HTML from a random port on IPv4 loopback. The standalone HTML has no service session and never probes local ports. The launcher adds a per-process token to the HTML in memory. All POST operations require the expected host, origin and session header. A shared lock rejects simultaneous jobs. The installation check at `/ngspice/check` requires an empty body. The `/ngspice/op` endpoint accepts a bounded JSON circuit snapshot only. The `/ngspice/dc` endpoint accepts the circuit and structured sweep fields. The `/ngspice/tran` endpoint accepts the circuit and structured timing and pulse fields. The `/ngspice/ac` endpoint accepts the circuit, one excitation and a frequency range. All endpoints exclude executable paths, file paths, directive strings and netlist text.

The [Python adapter](core/ngspice.py) resolves the trusted console executable before changing the working directory. It records the version probe and two fixed batch runs. Each process receives an argument list, closed standard input, separate byte logs, a local temporary directory and a finite timeout. The `-n` flag skips the user startup file. A fresh directory separates records from prior attempts. The solver runs with the local user’s permissions. Only trusted internally prepared decks belong in the adapter.

The [editor](editor/solver-panel.ts) displays fixed reference readings only in Log. It clears the last report while checking and on a connection error. The active drawing, project identity and Results remain untouched. The version and reference checks do not interpret arbitrary simulation results.

## DC operating point

[Run](editor/operating-point.ts) checks a committed snapshot across all layers. Python independently reconstructs a schema 1 circuit, checks the library and wiring, and regenerates the device lines. The [DC runner](core/operating_point.py) adds a fixed ASCII output option and `.op` before `.end`. The adapter requests a fresh raw file in the job directory. For `.op`, only one real point with a complete, finite set of expected node voltages, branch currents and requested device currents can reach Results.

For D, Q and M both generators derive a separate `PS_<reference>` model from the shared catalog and named SI values. MOS geometry belongs on the instance. The internal deck adds 27 °C operating and nominal temperatures, `.save all` and one device current request per semiconductor. Only that deck includes analysis and save commands. The browser checks raw vectors and signed pin readings against the submitted circuit before display. See [model conventions](PHYSICS.md#semiconductor-dc-models).

The local report records ngspice vector names and the circuit revision. The editor compares submitted circuit content on committed changes and before rendering. It clears superseded readings and drops late responses. Changing the camera, visibility or selection preserves readings. The project format stays unchanged.

### Results and circuit identity

The Python generator preserves the node assignments it used to create device lines. Every solved conductor member maps by UUID to the exact node name, including all explicit via contacts. Ground maps to a known zero. Unused, ungrounded conductors have no result. Derived node names are temporary and never become persistent circuit identifiers.

The internal DC deck includes the input revision in its title. The [DC parser](core/dc_results.py) checks the raw title, variable list, units and finite values before creating [per-device results](core/README.md#dc-result-mapping). It matches the indexed values by vector name even when the solver changes variable order. No partial map is returned on failure. The circuit-only export is unchanged.

The local HTTP response also carries a SHA-256 digest of the exact request bytes, separate from the normalized circuit revision. The [editor](editor/dc-results.ts) checks that digest, the circuit ID, the report and mapping revisions, and the complete ID associations against its own connectivity and device order. It cross-checks the signed device values before presenting either view. These checks detect mismatches within a trusted local workflow. They do not authenticate external files.

## Solver failure handling

The [process classifier](core/solver_errors.py) checks both output streams and the exit code before the adapter accepts any DC output. Singular matrix and convergence messages take precedence over secondary errors or a nonzero exit. Launch and timeout failures retain their process metadata. The solver check and DC runner record the stage, a stable category, any classified exit code and an optional restricted node or branch token. Raw process output stays in local files.

The editor checks the request digest and report shape before offering diagnostic actions. The [failure controls](editor/solver-failure.ts) resolve a reported target against the editor’s independently numbered pins and reuse wiring navigation. A failed attempt cannot populate the probe mapping. An edit invalidates the actions and a retry creates a new job. Browser timeouts, invalid responses and service rejection stay separate from convergence findings.

After a solver operation or input error the service releases the lock before sending response headers, so an immediate retry can proceed. For an authenticated request rejected for format or contention, the loopback service returns the HTTP status before discarding a bounded upload outside the solver lock. This reduces connection resets while a client is still sending data. Oversized and ambiguously framed requests remain excluded from this handling.

## DC probes

[Probe](editor/probes.ts) consumes the same checked result as the two tables. The object editor resolves clicks, taps and keyboard picks on the active layer using the current projection. The target list also exposes each pin, wire, junction, via landing and supported device by ID. Coincident picks on different electrical nodes require an explicit choice. The screen position never establishes connectivity.

A probe holds a temporary selection and uses the checked voltage or device mapping. Camera redraws restore the highlight by ID. A layer change clears the selection. Circuit changes, replacement runs and failures remove the probe data. Probing makes no solver requests, changes no history and writes no project data.

## DC source sweeps

The [analysis dialog](editor/dc-sweep.ts) converts the form and single-line `.dc` entry into one specification. A source UUID survives renames. Each run binds the submitted circuit and settings to the request digest. The [core](core/dc_sweep.py) independently checks the source and range, limits the result size, and constructs a single native `.dc` request using a checked device reference. The title contains a digest of the revision and normalized command. The committed source value stays unchanged.

The [raw reader](core/dc_results.py) requires a real transfer characteristic, exactly the requested grid and the expected vectors at each sequential index. Each point reuses the DC device and conductor mapping. A swept current source uses the actual scale value. A swept voltage source must reproduce the bias across its pins. The [browser](editor/dc-results.ts) independently checks the whole series before activating the table or probes. Point changes reuse those results without submitting another request. Any invalid point blocks the entire report.

## Transient analysis

The [transient form](editor/transient.ts) converts the graphical inputs and optional `.tran` and `PULSE` text into SI numbers. The [timing validator](core/transient.py) checks the request independently. A pulse identifies one independent source by UUID. Only the private solver deck changes. The raw title binds the circuit revision, normalized command, source reference and drive. The operating point, sweep and transient paths share the job lock, checks, diagnostics and output identity rules.

Transient samples have an adaptive time axis. The [reader](core/dc_results.py) enforces the output budget and checks ordered indices, elapsed times, maximum gaps, terminal time, actual pulse and every device vector. It maps capacitor and current-source readings from saved ngspice currents. The editor verifies the series before making any sample available to a table or probe. The solver records preserve the original sample times. Project files and exported circuit netlists stay unchanged.

## AC analysis

The [AC form](editor/ac.ts) and `.ac` text produce one structured request. The [solver planner](core/ac.py) validates the selected source UUID, excitation, frequency grid and sample budget. The private deck keeps the drawn DC bias, adds the selected AC excitation and inserts ideal series current sensors where required. Explicit `.save` lines exclude internal sensor nodes. The title binds the circuit revision, requested sweep, source reference, magnitude and phase.

The [reader](core/dc_results.py) requires one complex AC plot and checks every frequency, vector and input phasor. The [AC solver](https://github.com/imr/ngspice/blob/ngspice-42/src/spicelib/analysis/cktacdum.c#L26-L39) sets a real frequency and the [batch writer](https://github.com/imr/ngspice/blob/ngspice-42/src/frontend/outitf.c#L616-L623) emits a complex pair. Require two finite numeric fields, using only the first for the frequency axis. For voltages and currents the reader maps the real and imaginary parts separately to the same stable circuit IDs. The [editor](editor/dc-results.ts) checks each mapping and the excitation again before combining the parts into magnitudes and angles. Device voltage differences and controlled-source equations use signed components before conversion to polar form. Tables and probes share the selected sample. The circuit file and exported netlist are unchanged.

## Parameter sweeps

The [parameter planner](editor/parameters.ts) binds a target to a component UUID and catalog parameter name. The [analysis dialog](editor/dc-sweep.ts) converts graphical inputs and the supported `.param` and `.step param` text into the same ordered SI values. References resolve within the current drawing. Refreshing a renamed component updates the command from the stored identity. Validation rejects collisions with a DC or pulse drive that would override the stepped value.

The [editor runner](editor/operating-point.ts) substitutes one field in a temporary snapshot, checks the variant and sends one ordinary numeric request per case, sequentially. There is no new interpreter in the solver service. The existing four endpoints validate and generate each case independently. Every reply must match its own request digest, variant and analysis. Jobs and circuit revisions must be distinct, and the solver version must be consistent. Circuit edits invalidate the parent request. Any failure stops the remaining jobs and withholds the combined result. Log lists the command, values, revisions and individual job directories on success.

Operating points use the parameter itself as the table and plot axis. For other analyses a run selector changes the active series. The comparison trace projects its own native samples onto the shared physical axis. A cursor value is available only at an exact matching coordinate. No fixed time increment is assumed. See [sweep limits and conventions](PHYSICS.md#parameter-sweeps).

## Heatmaps

After the entire batch passes validation, [operating-point.ts](editor/operating-point.ts) publishes the selected point, run collection and sample caption to the workspace. The probe and [heatmap](editor/heatmap.ts) consume the same checked point as the table and waveform. Scan the batch once to obtain separate absolute limits for node voltage and device current. Changes of projection, visibility or sample reuse those limits.

After each projection draw, resolve wire, via, landing, junction and pin UUIDs through `voltages`. Resolve device UUIDs through a separate signed current map. Screen geometry chooses label positions only. Trace and probe outlines retain the underlying measurement color. The overlay has no solver calls, history entries, project fields or separate sample index. Clearing a published point invalidates both probes and heatmaps.

## Interactive waveforms

The [waveform controls](editor/waveforms.ts) receive a single verified series and a callback for selecting a sample. Device UUIDs identify menu items and resolve to the same checked device order at each point. Voltage vectors identify nodes within one result only. The sample picker, plot, tables and probe share one index. The [reading helpers](editor/readings.ts) keep SI formatting and voltage gain consistent with the tables.

The [SVG renderer](editor/wave-plot.ts) projects the real analysis coordinates into the current chart width, preserving adaptive spacing and descending sweeps. It draws every selected sample in the visible interval and searches the projected coordinates for the nearest sample. Cursor movement updates only the markers and readouts while the view is unchanged. Zoom, resizing and quantity changes redraw the affected plot. The expanded dialog reuses the same panel. Hiding the view or replacing results disconnects the resize observer. The viewer makes no network requests and stores no project or solver data on disk.

## Planned simulation controls

The graphical analysis settings and supported text directives share one checked simulation specification. Preserve the exact input and solver diagnostics with each run. The [compatibility goal](docs/workspace.md#compatibility-goal) calls for independent checks by dialect and analysis, including regression checks for plots.
