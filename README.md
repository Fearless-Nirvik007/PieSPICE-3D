# PieSPICE 3D

A research project for building and simulating electrical circuits across multiple layers. The same editor supports multilayer and single-layer drawings. Memory crossbars are the first specialized application.

**Status — offline editing, netlist export, DC operating points, source sweeps, transient and AC analysis with local ngspice.** Use **Place** to add resistors, [capacitors, inductors](docs/workspace.md#place-capacitors-and-inductors), [independent and controlled sources](docs/workspace.md#place-current-and-controlled-sources), [diodes and transistors](docs/workspace.md#place-diodes-and-transistors) or ground. Enter explicit values such as `4.7k` for resistance or `200 mV` for voltage. Select a part and press **E** to edit it. Choose **Wire** or press **L** on the grid and pick two pins on the active layer. With two or more layers, choose **Via** or press **B**, select contact layers and place the via. Wire each contact on its layer. Press **J** to insert a junction. Choose **Circuit → Trace net** or press **T** to inspect a connection across the stack. Choose **Check** to [inspect errors and warnings](docs/workspace.md#check-connections) across all layers. Use **Ctrl+Z** to undo and **Ctrl+Y** to redo [up to 100 edits](docs/workspace.md#undo-and-redo). Scientific validation remains a future milestone.

The [Python circuit model](core/README.md) now supports versioned circuit records, stable object IDs and explicit connections. It runs independently of the editor.

## Open the workspace

**Inspect your circuit.** Open the [two-layer example](examples/two-layer-divider.piespice.json) with **File → Open project**. Choose **Circuit → View netlist** and **Export .cir**. The [generated circuit](docs/workspace.md#inspect-and-export-a-netlist) covers every layer, including hidden layers, and works offline. Save your editable project separately.

**[Import or export SPICE models](docs/workspace.md#import-and-export-spice-models).** Choose **File → Import SPICE models** and try the [example library](examples/semiconductor-models.lib). Preview coefficients, place a device or reuse a preset. **File → Export SPICE models** downloads one or all supported models as a `.lib` file. Both commands work offline.

**Use the local solver.** After [setup](#development-setup), open [Start-PieSPICE.cmd](Start-PieSPICE.cmd) on Windows, or run `npm run workspace` from the repository root. Keep the terminal open. Choose **Simulate → Check ngspice** in the new tab. The [Log](docs/workspace.md#check-the-ngspice-installation) shows the detected version and two fixed reference circuits. To [calculate a DC operating point](docs/workspace.md#run-a-dc-operating-point), open your project in the launched tab and choose **Run**. In **Results**, choose **SPICE** to see node voltages, source and inductor currents and connected pins. Choose **Devices** to see signed voltage drops and currents by component. Resistor currents are calculated using Ohm’s law. Each run retains the committed circuit and solver files locally under `runs/`. Save any edits before stopping the launcher with Ctrl+C.

**[View a 3D heatmap](docs/workspace.md#voltage-and-current-heatmaps).** After **Run**, choose **Heatmap** in the toolbar. Switch between node voltages and device currents. Move the waveform cursor to follow a sweep or transient through the stack. The scale stays fixed across all layers and samples.

**[Sweep a parameter](docs/workspace.md#sweep-a-parameter).** Open the two-layer divider in the local workspace. Choose **Simulate → Parameter sweep** and enter `.step param R2 10k 50k 10k`. Choose **Run parameter sweep**. Inspect the output at each load, plot it against resistance or repeat an AC, transient or DC source sweep at several values.

**[Plot waveforms](docs/workspace.md#inspect-waveforms).** After a DC sweep, transient or AC analysis, choose **Results → Waveforms**. Compare two voltages or currents, inspect individual solver samples, zoom and measure changes from a reference. AC results also provide phase and, for voltage drives, voltage gain in dB.

**[Run an AC analysis](docs/workspace.md#run-an-ac-analysis).** Open the [two-layer RC example](examples/two-layer-rc-pulse.piespice.json) in the local workspace. Choose **Simulate → AC analysis**, drive V1 at 1 V and 0°, enter `.ac dec 10 1 10k` and click **Run AC**. Inspect the capacitor response across 41 frequencies or probe one frequency in either view.

**[Run a transient analysis](docs/workspace.md#run-a-transient-analysis).** Open the [two-layer RC example](examples/two-layer-rc-pulse.piespice.json) in the local workspace. Choose **Simulate → Transient**, enter `.tran 20u 8m`, select V1 as the pulse drive and enter `PULSE(0 1 1m 100u 100u 3m 10m)`. Choose **Run transient**. Select any sample to probe the circuit at that time.

**[Run a DC sweep](docs/workspace.md#run-a-dc-sweep).** Choose **Simulate → DC sweep**. Set the source and range or enter a single `.dc` directive. In the [two-layer divider](examples/two-layer-divider.piespice.json), try `.dc V1 0 1 0.1`. Select a device to compare readings across the sweep. Pick a point to inspect it with **Probe**.

**If a simulation fails**, [review the diagnostic](docs/workspace.md#diagnose-a-failed-run) in Results. When available, **Locate** selects a pin on the reported node or source branch. Log records the failure stage and run folder. PieSPICE 3D withholds suspect readings and leaves your drawing unchanged.

**Inspect the drawing.** After **Run**, choose [**Probe**](docs/workspace.md#probe-a-drawing). On the active layer, pick a pin, wire, junction or via pad for voltage, or the center of a device for signed current. Switch between the 3D stack and 2D layer without rerunning.

**Use the standalone editor.**

With Node.js and npm available, run `npm ci --ignore-scripts` once from the project root and then `npm run build`. On Windows, use `npm.cmd`. Open **dist/PieSPICE-3D.html** in Chrome or Edge. This file supports offline editing and export. Run requires the local launcher. See the [workspace guide](docs/workspace.md) for keyboard controls and the planned simulation workflow.

**Compare one and two layers.** The [divider examples](examples/README.md#compare-one-and-two-layers) include both layouts with and without a wire bypassing R2. After development setup, `npm run verify:divider` checks all four examples against hand calculations and runs separate ngspice reference inputs. The [verification guide](TESTING.md#one-layer-and-two-layer-divider-verification) explains the local reports.

**Try a complete project.** Choose **File → Open project** and select [two-layer-divider.piespice.json](examples/two-layer-divider.piespice.json). Choose **Check** to inspect the wiring. Use **Ctrl+S** to download a copy of your edits. Verify the download before closing or reloading. See [saving and reopening](docs/workspace.md#save-and-open-projects).

## Development setup

Start in the repository root. The initial Windows checks used Python 3.12, Node.js 26, npm 11 and ngspice 47. Use a Windows terminal with Python, Node.js, Git and ngspice on PATH.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pip check
npm.cmd ci --ignore-scripts
npm.cmd ls --depth=0
ngspice_con.exe --version
$env:Path = (Resolve-Path .venv\Scripts).Path + ";" + $env:Path
npm.cmd run check
```

To check the solver without opening a browser, run `python -m core.ngspice`. If needed, set the `NGSPICE` environment variable to the full path of the console executable before starting the workspace.

The browser check uses an installed copy of Chrome or Edge. See [Testing](TESTING.md) for browser selection, Linux instructions and troubleshooting. Installing dependencies requires registry access or a populated cache. The npm package is marked private to prevent accidental registry publication.

## Project map

- [Application guide](docs/workspace.md) and [earlier design proposal](docs/workspace-design.md)
- [Roadmap](ROADMAP.md) and [current progress](PROGRESS.md)
- [Architecture](ARCHITECTURE.md) and [electrical conventions](PHYSICS.md)
- [Testing](TESTING.md) and [validation requirements](VALIDATION.md)
- [Known issues](KNOWN_ISSUES.md) and [change history](CHANGELOG.md)
- [Contribution guide](CONTRIBUTING.md) and [project license](LICENSE)

Keep real measurement data and credentials outside the repository. Examples must have a documented source, expected values and redistribution permission.
