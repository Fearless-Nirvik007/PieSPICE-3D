# Using the PieSPICE 3D workspace

**Step 7** provides an offline interface. [Build and open the HTML file](../README.md#open-the-workspace) or open an existing build directly in a browser. The artwork marks an empty workspace. There are no projects, active layers or electrical results in this build.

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

The [ngspice tutorial](https://ngspice.sourceforge.io/ngspice-tutorial.html) illustrates the solver input and plots. See the [roadmap](../ROADMAP.md) for sequencing. The interface does not accept arbitrary commands or promise compatibility with every LTspice directive. Future support needs per-analysis reference tests and traceability to the exact circuit revision and input.
