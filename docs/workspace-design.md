# PieSPICE 3D workspace design

**Step 6 design proposal.** Open [the offline review](workspace-review.html) in a browser. The pale strip at the top belongs to the review. Its five choices recall fixed example screens. The view switch and menu headings are interactive. The drawing, toolbar, component fields and analysis controls illustrate future behavior. No project is loaded or simulated.

## Layout decision

Give the circuit the largest continuous area. Keep the layer stack beside the components, the selected device beside the canvas, and measurements below it. A researcher can compare one component with the whole circuit without opening a modal dialog. A full-width waveform area can replace the compact readings later.

| Area | Contents and behavior |
| --- | --- |
| Header | PieSPICE 3D, menus and the active project name. Show unsaved edits separately from the electrical result state. |
| Tool row | Undo, redo, select, move, wire, via, probe, fit, check and run. Highlight the active mode. A tool never changes the selected layer implicitly. |
| Left pane | Layer list in physical order, visibility, component search and interlayer connections. Identify the placement layer by name and selection marker. |
| Center | Default 3D stack. A planar view isolates the active layer visually. Keep the other end of a via identifiable even when its layer is hidden. |
| Right pane | Selected component, value and units, layer, terminal nets, analysis type, electrical revision and result status. |
| Bottom | Show current-revision readings with labels and units. The status line identifies the active layer, snap mode, object count and error count. |

The full layout targets 1366 × 768 and larger. Start near 16% for the left pane and 19% for the right. Below 961 pixels, move the inspector below the drawing. Below 671 pixels, put the drawing first and allow vertical scrolling. These narrow examples support review. Precision editing on a small touchscreen remains untested.

## Proposed menus

| Menu | Commands |
| --- | --- |
| File | New project, Open, Save, Save as, Export netlist |
| Edit | Undo, Redo, Select all, Delete |
| View | 3D stack, 2D layer, Fit all, Isolate layer, Show all layers |
| Place | Resistor, Voltage source, Ground, Wire, Via |
| Circuit | Add layer, Manage layers, Check connections, Trace net |
| Simulate | Analysis settings, Run, Stop, Probe, View log |
| Help | Getting started, Keyboard shortcuts, About |

Proposed canvas shortcuts are R for resistor, V for source, G for ground, W for wire, B for via, P for probe, F to fit, 2 and 3 to switch views, and Ctrl+Enter to run. Escape cancels the current tool. Keep shortcuts inactive in text fields. Check browser and operating system conflicts before implementation. Provide a menu path for every shortcut.

## Electrical review

Use the [analytical divider](../PHYSICS.md). L2 carries V1 and R1. The MID net passes through VIA1 to R2 on L1. Both ground symbols refer to the same reference. R2 remains selected throughout the review. The two valid readings below follow Ohm’s law. Display positive delivered current and delivered power, with power equal to the source voltage times the delivered current.

| Screen | Expected presentation |
| --- | --- |
| Stack | Revision 01, both resistors at 10 kΩ. MID is 0.10 V, supplied current is 10 µA and delivered power is 2 µW. |
| Layer | L1 appears alone, with a labeled continuation to L2. The three readings and analysis scope remain unchanged. |
| Edited | Changing R2 to 30 kΩ creates revision 02. Clear the readings and show the reason to rerun. A dash means unavailable. Zero is a measurement. |
| Updated | The illustrative revision 02 result shows 0.15 V, 5 µA and 1 µW. |
| Wiring error | Revision 03 has an unfinished via with no assigned upper endpoint. Mark its location and ID, suppress readings and identify the missing contact. An intentionally open circuit is a separate valid case. |

Changing a view never changes electrical results. A new run should show progress, allow stopping, and keep previous values out of the current display. Accept a completed job only if its revision matches. On a solver error, retain the diagnostic log and identify the relevant component where possible.

## Design review findings

- A filled selection outline initially obscured both resistor leads. The revised symbol keeps each connection visible through the highlight.
- A via with an unassigned end gets a cross, a question mark and a text diagnostic. Color is supplementary.
- Viewing a single layer retains the analysis scope, circuit revision and readings. The fixed screen selector can reset the scenario deliberately.
- Large controls and side panels compete for space at compact widths. The proposal moves secondary information below the diagram. Recheck keyboard navigation, zoom and label overlap with the real application.

## Step 7 handoff

On separate authorization, build only the application shell with its named regions and empty states. Label unavailable controls or disable them. Keep the sample values and review selector out of the application. The 3D grid, camera, layer controls, wiring and simulation remain separate roadmap steps. The layout, palette and keyboard choices remain open for researcher feedback.
