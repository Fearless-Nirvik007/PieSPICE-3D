# Using the PieSPICE 3D workspace

**Step 8** provides a 3D reference grid. [Build and open the HTML file](../README.md#open-the-workspace) or open an existing build directly in a browser. There are no projects, active layers or electrical results in this build.

## Inspect the grid

The reference plane spans −10 through +10 along X and Y at Z = 0. The arrows show positive directions. Z points up. Each square spans one schematic unit per side and brighter lines mark five-unit intervals. The spacing has no physical scale.

Point or tap inside the plane to inspect an intersection. The amber marker and the X, Y, Z readout retain the last position until you choose another. Coordinates round independently to the nearest integer, with ties away from zero. A half-division margin makes edge points easier to reach.

Click or Tab into the grid to move the cursor with the keyboard. Right increases X and up increases Y. Left and down decrease them. Hold Shift to move five units. Press Home or use the target button beside the readout to return to the origin.

**Grid** toggles lines while leaving axes and coordinate inspection available. The same controls are in **View**. **Reset layout** also shows the lines and returns the cursor to the origin. The camera is fixed for this step.

## Arrange the workspace

- Use **View** or the three buttons in the upper right to show or hide the explorer, output and inspector. The browser remembers these choices locally when storage is available.
- Click the corner icon inside the workspace or press **Shift+F** to temporarily hide the panels. Press **Esc** to restore the previous layout. Choosing a panel exits focus mode. **View → Reset layout** restores all panels and selects Results.
- On narrow screens, scroll down to reach panels below the workspace. Use **Help → Workspace guide** to review each region. Press **?** for shortcuts.
- Use Tab to reach a menu, then Enter or the down arrow to open it. Use the arrows to change menus and items. Escape closes an open menu or dialog first. Dimmed commands are unavailable.

## Inspect the future simulation workflow

Open **Circuit → View netlist** or use **View netlist** in the inspector. Either route reveals the Netlist tab even when output is hidden. Use left and right arrows on the tabs to compare Results, Netlist and Log. Each shows an empty state until the corresponding feature exists.

A netlist is the text description of components, values and connections that ngspice reads. A directive is one instruction within that input. The planned workflow generates the netlist from the drawing and analysis settings so a researcher can review the input without typing it. Both 3D and planar views will use the same connections. Separate layers will only connect through explicit electrical contacts.

| Planned capability | SPICE notation | Roadmap |
| --- | --- | --- |
| Generate the netlist and compute a DC operating point | `.op` | 24–25 |
| Vary a DC source | `.dc` | 34 |
| Simulate voltages and currents over time | `.tran` | 35 |
| Compute small-signal frequency response | `.ac` | 36 |
| Inspect plotted results | Waveform viewer | 37 |
| Define parameters and vary their values across runs | `.param` defines a value. A sweep requires additional run control. | 38 |

The [ngspice tutorial](https://ngspice.sourceforge.io/ngspice-tutorial.html) illustrates the solver input and plots. See the [roadmap](../ROADMAP.md) for sequencing. The application does not run directives yet.

## Compatibility goal

Retain established ngspice and LTspice workflows as new 3D features arrive. Provide graphical settings, direct entry of supported SPICE directives, an inspectable generated netlist and interactive plots. Track coverage separately by simulator version, syntax, device model, analysis and output behavior. Mark unverified capabilities explicitly. Report incompatible or conflicting commands before running and never silently discard them.

For each supported analysis, build the same case through the graphical controls and through directives. Compare the resulting solver input, raw samples and plots with independently prepared references. Record units, signs, tolerances, versions and diagnostics. Keep passing cases as regression tests and include a failure case for each unsupported variant. See [validation](../VALIDATION.md) for the separate research checks.
