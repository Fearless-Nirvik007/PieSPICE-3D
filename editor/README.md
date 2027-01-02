# Editor

`heatmap.ts` colors the projected conductors or device symbols using the verified sample selected in Results. Camera changes reuse the same UUID associations and scale. See [heatmaps](../ARCHITECTURE.md#heatmaps).

`spice-models.ts` parses and writes the [supported model cards](../docs/workspace.md#accepted-model-cards). `model-panel.ts` manages local preview, session presets and downloads. `component-form.ts` applies numeric coefficients to drafts and preserves independent MOS dimensions.

`netlist.ts` assigns the node labels shared by Trace net and the circuit preview. `netlist-panel.ts` renders the current committed deck and controls offline export. Keep the output identical to the Python generator, including line endings and signed numeric values. The export contains no analysis requests.

`solver-panel.ts` exposes the fixed installation check through the Simulate menu and Analysis section. Only the local launcher supplies a session. The standalone editor displays startup guidance without issuing requests. The Log panel shows the latest check or solver job.

`operating-point.ts` handles Run, checks the snapshot, sends it to the local service and renders signed SI readings in engineering units. `dc-results.ts` checks returned identities and readings against the submitted snapshot. The SPICE and Devices views share one checked result. Both solver actions share a busy state. A changed snapshot clears prior readings and prevents stale responses from updating Results.

`parameters.ts` validates one numeric parameter sweep and constructs temporary circuit variants. `operating-point.ts` submits each to the existing analysis endpoint, verifies each reply and presents only complete sweeps. See [parameter sweeps](../ARCHITECTURE.md#parameter-sweeps).

`waveforms.ts` shares the selected sample with the results table and probe. `wave-plot.ts` draws the SVG axes, paths and markers at checked sample positions. `readings.ts` shares formatting and voltage gain between tables and plots. See the [waveform checks](../TESTING.md#waveform-checks).

`project-panel.ts` handles the File commands, download requests, unsaved edits and replacement confirmations. `project-format.ts` checks the closed JSON schema. `project.ts` maps validated records to a detached graph and installs it after confirmation. Update both directions and the [file format](../docs/project-format.md) when a persisted field changes.

`library.ts` imports the [component catalog](../models/components.json) at build time. It searches names, categories, prefixes and units. Each enabled preview and its Place menu entry use the same command.

`history.ts` records reversible drawing changes. Wrap a new committed operation in `history.edit` and register new mutable fields or ordered collections in the relevant `track` method. Nested mutable records need their own tracking or replacement as a whole. Keep previews outside the operation. See [session edit history](../ARCHITECTURE.md#session-edit-history).

`objects.ts` stores markers, components, wires and vias and builds circuit snapshots. `object-editor.ts` connects selection, preview, confirmation and keyboard actions to the toolbar, menus and inspector. `navigation.ts` routes drags to the editor and cancels a drag when a second pointer takes over. The two views share one collection.

`diagnostics.ts` checks the DC topology of a committed drawing. `check-panel.ts` displays findings, keeps the visible report current and links a representative endpoint to layer selection and net tracing. No Python service is required by the offline editor.

`junctions.ts` holds explicit dots and splits chosen wire paths at grid points. `junction-form.ts` collects the wire selection. `connectivity.ts` extracts ideal electrical nodes from committed records. `net-panel.ts` tracks one endpoint for highlighting and lists stack-wide membership in the inspector.

`wires.ts` maps ordered pins to schematic positions and snapshot endpoint IDs. `wire-editor.ts` manages draft points and overlapping pin choices. `wire-view.ts` draws and picks projected routes. `WorkspaceObjects` commits and removes wires alongside their owners. No bend or screen position enters the electrical model.

`vias.ts` holds a shared via position and one endpoint per contacted layer. `via-form.ts` collects explicit layer choices. `via-view.ts` projects the visible contacts and handles shaft selection. `objects.ts` checks the entire span, edits layer membership, removes dangling wires on deletion and exports junction and via records.

`components.ts` handles resistance and DC voltage conversion, component IDs and ordered terminal data. `component-form.ts` collects references and required values. `component-view.ts` projects two-pin parts two divisions to either side of the center and places the single ground pin at the anchor. Source polarity follows the projected pins. These drawing conventions have no physical length or electrical effect.

`layers.ts` owns project layer state. `layer-panel.ts` binds the explorer, planar layer picker, inspector and layer dialogs to this state. The grid uses visible heights for 3D framing and the active height for inspection in both modes. Navigation keeps separate 3D and locked top-down 2D cameras.

Run `npm run dev` from the repository root to preview changes on loopback. Run `npm run build` to package the [offline workspace](../docs/workspace.md). The build inlines the stylesheet and a single JavaScript bundle. Keep assets local and check the resulting file offline.

The HTML defines the workspace regions. TypeScript controls menus, panel visibility, tabs and help. `coordinates.ts` handles projection and inverse lookup with Three.js. `navigation.ts` manages the camera controls, gestures and keyboard navigation. `grid.ts` draws reference geometry as SVG and handles coordinate inspection. The grid redraws on resize and camera changes and updates only the marker and guides during inspection. Screen coordinates must never determine electrical contact.
