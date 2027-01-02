# Using the PieSPICE 3D workspace

**Step 40** adds [voltage and current heatmaps](#voltage-and-current-heatmaps) in both views. [Build and open the HTML file](../README.md#open-the-workspace) or open an existing build directly in a browser. **Save a copy before closing or reloading.** The workspace starts empty on reload. The solver check runs fixed reference circuits. Exporting the drawing does not start an analysis.

## Check the ngspice installation

1. On Windows, open **Start-PieSPICE.cmd** in the project folder. Alternatively run `npm run workspace` from the repository root after [development setup](../README.md#development-setup). This rebuilds the HTML. With an existing build, `python -m core.workspace` also works.
2. Leave the terminal open and use the tab it launches. If your browser does not open, copy the loopback URL printed in the terminal. The port changes between launches. Opening the HTML directly keeps the editor offline and **Check ngspice** displays startup instructions.
3. Choose **Simulate → Check ngspice** or the **Check ngspice** button in Analysis. You do not need an open project. The command sends an empty request to the local launcher. The check runs two fixed 0.2 V dividers with a 10 kΩ upper resistor.
4. Read **Log**. The expected midpoints are 0.1 V and 0.15 V for lower resistors of 10 kΩ and 30 kΩ respectively. Expected currents into the source positive terminal are −10 µA and −5 µA. The negative sign means the source delivers current. See [electrical conventions](../PHYSICS.md).
5. Each check produces a separate folder under `runs/`. Find the job name in Log. Review `report.json` and the version probe, then inspect `equal/` or `unequal/` for `input.cir`, `stdout.log`, `stderr.log` and `process.json`.
6. Save edits before closing the workspace. Press Ctrl+C in its terminal to stop the service.

If the check cannot find the solver, install the console build or set `NGSPICE` to the full path of `ngspice_con.exe` on Windows or `ngspice` on Linux. Restart the launcher after changing the environment. Keep the project folder writable. If a check fails, review that job’s logs before retrying. A pass verifies these two references only. Checking the installation leaves project Results unchanged.

## Voltage and current heatmaps

1. Start the local workspace and open the [two-layer divider](../examples/two-layer-divider.piespice.json). Select **3D stack**, choose **Run**, then select **Heatmap** on the toolbar or under **Simulate**. The control becomes available after the editor checks a complete simulation.
2. Choose **Voltage**. Wires, pins, junctions and vertical connections share the voltage of their electrical node relative to ground. In the divider, follow 200 mV from the source through the first via, find 150 mV between R1 and R2 and follow the return at 0 V. Unsolved conductors appear dashed or hollow.
3. Choose **Current**. R1 and R2 each show +5 µA. V1 shows −5 µA because it supplies the circuit. Check **Results → Devices** for each direction convention. Wires and vias are muted. The model has no separate current reading for an ideal conductor.
4. Rotate or zoom, isolate a layer or switch to **2D layer**. Use **Probe** on the active layer for a precise value, direction or AC phase. Voltage labels appear on selected wire segments where space allows. Overlapping projections can obscure labels. The legend uses all layers, including hidden ones.
5. Try a DC sweep with `.dc V1 -0.2 0.2 0.1`. Reopen **Heatmap**, choose **Current** and move the **Waveforms** cursor. V1 changes from +5 µA through zero to −5 µA. In a parameter sweep the caption includes the selected case. For transient and AC analyses, select a time or frequency sample.

Blue and cyan indicate negative values. Gray marks zero. Yellow and orange indicate positive values. The signed scale extends equally above and below zero. AC shows phasor magnitudes from zero to the maximum. Each scale spans the complete set of samples and parameter cases in the current analysis. The legend collapses to one tick when all readings are zero.

Choose **Close heatmap** to restore the drawing labels. A new run, failure or circuit edit removes the old overlay. The project file stores no heatmap or simulation result. See [conventions](../PHYSICS.md#heatmap-quantities) and [checks](../TESTING.md#heatmap-checks).

## Import and export SPICE models

1. Choose **File → Import SPICE models**. Open the [example library](../examples/semiconductor-models.lib) or paste one or more `.model` cards. Review the normalized coefficients in SI units. An error names the starting line of the affected card. Fix the library before continuing.
2. Choose **Import models** to replace the presets in this tab. **Import and place** also opens the selected device for placement. For a new MOSFET, supply both channel width and length, for example `10u` and `1u` for the example. Click **Choose position** and place the device on the active layer.
3. To reuse a preset, place a compatible part or select one and press **E**. Choose an imported model. For a one-off edit, choose **Import model** inside this form and then **Use model**. This copies only the matching selection into the form and leaves your preset library intact. Check units and existing geometry. **Apply changes** commits the edit. Use **Ctrl+Z** to undo it.
4. Save the project to preserve the applied numbers. Each device has its own copy. Replacing presets leaves existing devices unchanged. Reloading clears presets. Retain original files, licenses and model versions for attribution and reproducibility.
5. Choose **File → Export SPICE models**. Choose project devices across all layers or the current presets. Select one model or all, inspect the exact text and choose **Download .lib**. Project cards use the netlist names such as `PS_M1`. Preset export keeps imported names. Comments and formatting are regenerated. For connections and MOS dimensions, use **Export netlist** separately.

### Accepted model cards

| Family | Required coefficients | Example |
| --- | --- | --- |
| D | IS in A, dimensionless N | `.model DemoD D (IS=10f N=1)` |
| NPN or PNP | IS in A, dimensionless BF | `.model DemoQ NPN (IS=1f BF=100)` |
| NMOS or PMOS | LEVEL=1, signed VTO in V, KP in A/V² | `.model DemoM NMOS (LEVEL=1 VTO=0.5 KP=100u)` |

Use positive values except for VTO, which also accepts zero and negative values. Only Level 1 is supported. It is implicit for diodes and bipolar transistors. Model names are case-insensitively unique, up to 64 ASCII letters, digits, underscores, dots or hyphens, starting with a letter, digit or underscore.

Use literal decimals, scientific notation or SPICE multipliers `T G Meg k m u n p f` without unit labels. Case is ignored, so **M means milli**. Use **Meg** for mega. Both micro signs `µ` and `μ` are accepted as an input convenience. Separate fields with whitespace or commas. Parentheses are optional. Use `*` for a comment line, `;`, `$` or `//` for a trailing comment and a leading `+` to continue a card.

Each UTF-8 library can contain up to 512 models in 256 KiB. Each joined card may use up to 1,024 characters and each number up to 64. Magnitudes must be at most 9,007,199,254,740,991. Nonzero values that round to zero are rejected. For larger projects, select an individual device to export. Unsupported fields, expressions, duplicate names or fields, subcircuits, include directives and analysis commands block the whole import. Keep the source intact if a model requires unsupported physics. See [model assumptions](../PHYSICS.md#spice-model-interchange) and [verification](../TESTING.md#model-library-checks).

## Sweep a parameter

Choose **Simulate → Parameter sweep** in the [local workspace](#check-the-ngspice-installation). You can also turn on **Sweep a parameter** below any analysis in **Analysis settings**. PieSPICE 3D runs that analysis once for each value in a separate copy. Components, pins, model parameters and layer connections keep their existing identities. The drawing and its exported circuit keep their original values.

### Check a load range

1. Open the [two-layer divider](../examples/two-layer-divider.piespice.json). Choose **DC operating point** and set **Component parameter** to **R2 · Resistance** on Layer 2.
2. Select **Linear range**. Enter `10k` for **First**, `50k` for **Last** and `10k` for **Increment**. The directive reads `.step param R2 10k 50k 10k`. Negative increments sweep down. The last value must be reached exactly.
3. Choose **Run parameter sweep**. The **Parameters** table lists five operating points. Across R2 expect 100 mV at 10 kΩ, 150 mV at 30 kΩ and about 166.67 mV at 50 kΩ. The source stays at 0.2 V. Change the device to inspect its signed readings at the same resistances.
4. Use **Waveforms** to inspect voltage or current against resistance. Select Layer 2 and probe R2. Moving the cursor to 30 kΩ selects the 5 µA reading. Use **Log** to find each case's directory and circuit revision.

For uneven spacing choose **List of values** and enter `10k 17k 30k`. The equivalent directive is `.step param R2 list 10k 17k 30k`. To reuse numbers, enter `.param low=10k high=30k` under **Constants** and `.step param R2 list {low} 17k {high}` under **Parameter directive**. Reference every constant. Expressions, dependent constants and arbitrary netlist text are unsupported.

### Compare responses

Open the [RC example](../examples/two-layer-rc-pulse.piespice.json). Select **AC analysis** with V1 at 1 V and 0°, then `.ac dec 10 1 10k`. Sweep `.step param C1 list 10n 100n 1u`. Each run uses the same DC bias. In Results choose a **Parameter run**, then **Waveforms → Voltage gain (dB)** for C1. In the comparison list choose **Same signal** for another capacitance. Increasing the capacitance lowers the cutoff frequency.

For a transient or DC sweep, configure the underlying analysis in the same way. You cannot vary the DC setting of a source overridden by a pulse or the inner DC sweep. The active run controls probes and the sample cursor. Changing runs preserves an exactly matching coordinate, otherwise it selects the first sample. Transient overlays use each run's actual time grid. **No sample** means there is no observation at the primary cursor time. No interpolated measurement is shown.

### Inputs and limits

- Select one numeric field. Single-field devices use the component reference, such as `R2` or `I1`. Use the displayed field for a multi-parameter device, such as `M1.kp` or `Q1.bf`. Model changes apply only to that instance.
- Enter numbers in the indicated SI unit without a unit suffix. Supported multipliers include `f`, `p`, `n`, `u`, `m`, `k`, `Meg` and `G`. Both `m` and `M` mean milli. Use `Meg` for mega. Use lowercase `f` for femto. For 100 nF enter `100n`. Values must fit the device domain. Use 2–32 distinct values in increasing or decreasing order. See [numerical limits](../PHYSICS.md#parameter-sweeps).
- PieSPICE 3D interprets these supported `.param` and `.step param` forms locally and sends checked numeric circuit copies to the existing solver. A failure stops further cases and withholds the whole series. Earlier job records can remain on disk. A circuit edit discards stale results.
- **Run** repeats the current configuration. To return to the original component values, open **Analysis settings**, clear **Sweep a parameter** and run. Settings are session-only.

## Inspect waveforms

Use the local workspace. Run a [transient analysis](#run-a-transient-analysis), [DC sweep](#run-a-dc-sweep) or [AC analysis](#run-an-ac-analysis) and choose **Results → Waveforms**. A single `.op` reading uses the SPICE and Devices tables.

### Compare an input and output

1. Run the [two-layer RC pulse example](#run-a-transient-analysis) with `.tran 20u 8m` and `PULSE(0 1 1m 100u 100u 3m 10m)` on V1. In **Waveforms** choose **Voltage** and **C1**. Under **Compare with…** choose **V1**. The solid trace shows the capacitor charging and discharging. The dashed trace shows the input pulse.
2. Click, tap or drag across the chart. The cursor snaps to the nearest displayed sample along the horizontal axis. With the chart focused, use **←** or **→** for a single sample and **Home** or **End** for the first or last sample in the run. The sample picker, tables and any active [probe](#probe-a-drawing) follow the same sample. Switch to the second layer and probe pin 1 of C1 to check the capacitor voltage.
3. Choose **Δ Measure** to pin a reference, then move the cursor. The legend gives each current reading and the signed change from the reference. The last difference shows elapsed time, frequency change or bias change. **Δ Clear** removes the reference.
4. Use **+** and **−** to change the number of samples visible around the cursor. **Fit waveform** restores the full range. The vertical scale fits the visible values. Use **Expand waveforms** to see more detail. **Close** or **Esc** brings the same plot back to the circuit.

### Read the axes and traces

- A device voltage is the signed pin difference used by **Devices**. Choose a node such as `V(N1)` for voltage relative to ground. The list includes its connected pins. Device currents follow [the table conventions](#read-results-by-device). Both traces share a quantity and axis. Choose the first comparison option to hide the dashed trace.
- The horizontal axis follows the actual sample times, source biases or frequencies. A descending DC sweep runs from higher to lower bias, left to right. Decade and octave sweeps use a logarithmic scale. The axis shows offsets from a labeled origin if absolute ticks would round to identical labels.
- AC quantities include magnitude and phase in degrees. Voltage gain in dB requires a voltage drive. Phase is absolute and wraps at ±180°. The trace breaks at a wrap and at undefined values. At zero magnitude, phase is undefined and voltage gain is −∞ dB.
- Straight segments connect solver samples. Zoom changes the view and never adds samples. To resolve a feature, rerun with a finer sweep or smaller transient maximum step. Plot selections are temporary. A new run or circuit edit clears the previous plot.

## Run an AC analysis

Open the [two-layer RC circuit](../examples/two-layer-rc-pulse.piespice.json) in the [local workspace](#check-the-ngspice-installation). V1 supplies the input on the first layer. A via connects the resistor to C1 on the second layer.

1. Choose **Simulate → AC analysis**. Select V1, set **Magnitude** to `1 V` and **Phase** to `0`. The DC bias stays at 0 V. A transient pulse setting has no effect here.
2. Enter `.ac dec 10 1 10k` or set the spacing, point count and limits in the form. Choose **Run AC**. In **Frequency**, select C1 to read the voltage and current at each frequency. The voltage gain falls as frequency increases.
3. To check the cutoff exactly, reopen **Analysis settings**, enter `.ac lin 5 79.57747154594767 238.73241463784302` and run again. Select sample 3 at 159.154943 Hz. Expect **707.106781 mV ∠ −45°**, **70.7106781 µA ∠ 45°** and **−3.0103 dB** for C1.
4. Choose **Devices** for all components at that frequency or **SPICE** for the vectors. Activate the second layer and **Probe** pin 1 of C1 in 3D or 2D. Changing the frequency sample updates the probe.

`lin` counts total points including both limits. For a single frequency enter equal limits, for example `.ac lin 1 1000 1000`. `dec` and `oct` count steps per factor of ten or two. The last sample can fall below the stop frequency on a partial interval. Read the actual frequencies in the table. In directive text, use `Meg` for a million and `m` for a thousandth. The graphical frequency fields also accept `MHz`.

One independent voltage or current source supplies the AC signal. The drawn DC values set the operating point for all sources. Phases are absolute phasor angles. Subtract the input angle for relative phase. A dash means the magnitude is zero and phase is undefined. **Gain (dB)** uses the device voltage magnitude divided by the voltage drive magnitude and appears only with a voltage drive. Settings are session-only. See [AC assumptions and limits](../PHYSICS.md#ac-response).

## Run a transient analysis

Open [two-layer-rc-pulse.piespice.json](../examples/two-layer-rc-pulse.piespice.json) in the [launched workspace](../README.md#open-the-workspace). Layer 1 has the voltage source and ground. Two vias connect them to a 10 kΩ resistor and a 100 nF capacitor on Layer 2.

1. Choose **Check**, then **Simulate → Transient**. You can also choose **Transient** in **Analysis settings**.
2. Enter `20u` for **Time step** and `8m` for **Stop time**, or type `.tran 20u 8m`. Leave **Save from** and **Max step** blank for this example.
3. Select V1 under **Pulse drive**. Enter `PULSE(0 1 1m 100u 100u 3m 10m)` or fill the fields below. A pulse replaces the selected source's DC setting for this run, starting at **Initial**. The saved drawing keeps its original values. With no pulse, all sources stay constant and an initially settled circuit can give flat readings.
4. Choose **Run transient**. In **Time**, choose C1. Select a numbered row or use **Sample**. **SPICE**, **Devices** and **Probe** now show that instant. Select Layer 2 to probe C1. The current into pin 1 is positive during charging and negative during discharge. The result should approach 0.95 V near 4.1 ms. See the [calculation](../PHYSICS.md#transient-response).
5. **Run** repeats the active settings. To return to the drawn source values, use **Analysis settings → DC operating point**. Transient settings stay in this session. **Log** identifies the local `runs/tran-…/` folder containing the exact executed input, settings, report and available raw data. The circuit-only netlist export omits the time analysis and pulse override.

| Pulse field | Example | Meaning |
| --- | --- | --- |
| Initial, Pulsed | 0 V, 1 V | Baseline and active level. For a current source use amperes. |
| Delay | 1 ms | Time before the first rising edge |
| Rise, Fall | 100 µs each | Duration of each linear transition |
| Width | 3 ms | Time held at the active level |
| Period | 10 ms | Time between starts of successive pulses |

Use `.tran step stop [start [max]]` with times in seconds. The form accepts units such as `ms`, `µs` and `ns`. The step is a suggestion. **Max step** limits the integration interval. Each row shows a real ngspice sample and intervals can vary. **Save from** suppresses earlier output while the solver still starts at zero. The first saved sample may be slightly later than this setting.

Use a positive step and a stop time at least as long as the step. Enter positive rise, fall and width values that fit within one period. For short features, reduce the maximum step and compare reruns. If the output exceeds the [sample limits](../PHYSICS.md#transient-response), shorten the run. Switch between the sample table and [Waveforms](#inspect-waveforms) in Results.

## Run a DC sweep

1. Start the [local workspace](../README.md#open-the-workspace) and open [two-layer-divider.piespice.json](../examples/two-layer-divider.piespice.json). Check the wiring.
2. Choose **Simulate → DC sweep**, or open **Analysis settings** and choose **DC sweep**. Select V1. Enter `-200mV` for Start, `200mV` for Stop and `100mV` for Step. Check the preview for five points across all layers.
3. Alternatively, enter `.dc V1 -0.2 0.2 0.1` in **SPICE directive**. Each field updates from that line. Use a single source name followed by three values separated by spaces. Use `m` for milli, `u` for micro and `Meg` for mega. In the directive, uppercase `M` also means milli. The service receives the source ID and numeric SI settings. It builds the solver input itself.
4. Choose **Run sweep**. Select R2 in the **Sweep** table to see its voltage rise from −150 mV to +150 mV and its current rise from −5 µA to +5 µA. Select a numbered row or use **Point** to inspect one bias in **SPICE**, **Devices** or **Probe**. An active probe updates when the point changes. The drawing continues to show the original source setting.
5. **Run** repeats the selected analysis. To restore the original bias, choose **Analysis settings → DC operating point → Run operating point**. The divider returns to 150 mV across R2. Sweep settings are local to this session. Removing the selected source or switching circuits clears the selection.

For a descending current sweep, open [controlled-sources.piespice.json](../examples/controlled-sources.piespice.json) and use `.dc I1 1m -1m -500u`. At the last point, F1 should read −3 mA. To explore a nonlinear response, open [semiconductor-bias.piespice.json](../examples/semiconductor-bias.piespice.json), run `.dc V3 0.4 0.6 0.05` and select D1. The illustrative anode current rises from about 52 nA to 119 µA.

Use 2 to 1,001 evenly spaced points with both endpoints included. The signed step must reach the stop value. Large circuits may require fewer points. Review [numerical limits](../PHYSICS.md#dc-source-sweeps) before interpreting very small readings. **Log** identifies the `runs/dc-…/` folder. It retains the circuit, normalized settings, executed deck, process logs, raw output when available and report. The **Netlist** tab and circuit export remain independent of analysis settings.

## Run a DC operating point

1. Use the launched workspace as above. The installation check is optional. Choose **File → Open project** and select the [two-layer divider](../examples/two-layer-divider.piespice.json), or draw a circuit with resistors, capacitors, inductors, independent DC sources, controlled sources and ground. Finish any pending edits.
2. Choose **Check**. Resolve wiring errors and review warnings. Choose **Circuit → View netlist** to inspect the device lines. The default **Run** action adds `.op` to its own input. Export still saves the circuit without analysis directives.
3. Choose **Run** on the toolbar or **Simulate → Run**. This sends only the committed circuit to the local launcher. The solver includes hidden layers, even in 2D. Wiring errors reopen Checks before submission. Each job needs a non-ground device node.
4. Read **Results**. In the example, expect V(N1) = 200 mV, V(N2) = 150 mV and I(V1) = −5 µA. Node voltages use ground as the reference. The positive current direction enters the positive terminal of a source. Negative current here means V1 supplies the divider. Compare names with **Trace net**. These labels can change with edits.
5. Change V1 to −0.4 V and apply the edit. The old readings clear. Run again to see −400 mV, −300 mV and +10 µA. Undo and run again to restore the original readings. No results are embedded in a saved project.
6. **Log** identifies the local `runs/op-…/` folder. It contains the committed circuit snapshot, version check and report. Its `dc/` subfolder holds the executed `input.cir`, `op.raw` when produced, both process logs and exit metadata. These files may contain private design data and remain on this computer until you remove them. Keep a separate saved project for continued editing.

A failure clears the readings. Review the message and local logs before retrying. The table rounds to nine significant digits and uses engineering units. The local report records the checked ngspice readings in SI units. A successful run establishes no experimental validity.

## Diagnose a failed run

Read **Results** first. A failed solve clears previous readings and disables Probe. If **Locate** appears, use it to select and trace a pin on the reported net. For a voltage source branch, it takes you to the source’s positive pin. For an inductor branch, it selects pin 1. The indicated pin is a starting point for inspection. The cause may be elsewhere in the circuit.

| Finding | What to check |
| --- | --- |
| Singular matrix | Follow the DC path to ground across every layer and via. Look for loops of ideal voltage sources or inductors or resistances that differ by many orders of magnitude. |
| DC convergence problem | Inspect polarities, connections, values and unit prefixes. Review the solver logs for failed stepping, iteration limits or a failed DC solution. |
| Solver warning, error, interruption or unexpected exit | Compare **Inspect netlist** with the intended circuit. Check the executed input and both process logs. A warning may indicate that ngspice adjusted an input. |
| Missing executable, launch failure or unrecognized version | Check the console executable and the NGSPICE setting, restart the launcher and use **Check ngspice**. |
| Time limit reached | Check which stage timed out. A browser response timeout can leave a job running locally. Inspect the workspace before retrying. |
| DC output rejected or unverified response | Keep the job records. Verify the project, rebuild the local workspace if necessary and start a fresh run. Avoid combining files from different jobs. |

**Review checks** opens the wiring report. Wiring errors block submission. Wiring advisories can accompany a successful solve. A warning from the solver itself blocks readings, even when the process exits successfully and writes a raw file.

For a recorded failure, **Log** identifies the stage, failure code and run folder. Review `report.json` and any available `dc/input.cir`, `dc/process.json`, `dc/stdout.log` and `dc/stderr.log`. Version check logs are in the job root. Keep these records local if they contain private design data. A rejected request can fail before a job exists.

Choose **Run again** for a fresh attempt with the same drawing. Editing the circuit clears old diagnostic controls. Use **Run** after an edit. PieSPICE 3D makes no automatic changes to the circuit or solver tolerances.

## Read results by device

After **Run**, use the two views in **Results**. Switching views reuses the same calculation.

- **SPICE** lists the original solver readings. The Device pins column shows the connections for each voltage or the two terminals of the corresponding source or inductor for a current. For the example, V(N2) is the potential shared by R1.2 and R2.1.
- **Devices** lists the voltage drop and current for each non-ground device. Hover over a component name for its permanent ID. The arrow in the last column gives the voltage subtraction order and positive current direction. Inductor and voltage output currents come from ngspice. Current outputs use the DC setting or a gain multiplied by the control signal. Ideal capacitor current is zero at DC. The editor displays resistor current calculated by the local service from the voltage drop and resistance.

| Example device | Voltage drop | Current | Direction |
| --- | ---: | ---: | --- |
| R1 | 50 mV | 5 µA | 1 → 2 |
| R2 | 150 mV | 5 µA | 1 → 2 |
| V1 | 200 mV | −5 µA | + → − |

Renaming R1 to R_Z can change the node numbers. Run again after renaming. The 50 mV drop should appear on R_Z. Changing the wiring or replacing a device also requires a fresh run. The [local report](../core/README.md#dc-result-mapping) records the circuit revision and links readings to stable IDs. Ground is the zero reference. Unconnected conductors have no solved voltage. Ideal vias and wires have no individual current readings.

## Probe a drawing

1. Launch the local workspace, open the two-layer example and choose **Run**. Once the result checks pass, choose **Probe** on the toolbar or under **Simulate**. With the grid focused, **P** toggles Probe.
2. On Layer 1, pick the center of V1. Read −5 µA and the positive reference direction + → −. Pick its + pin or the Via 1 pad for 200 mV relative to ground. Pick ground for 0 V.
3. Activate Layer 2. Probe stays on and clears the previous pick. Choose the Via 1 pad for the same 200 mV. Pick the wire W3 between the resistors for 150 mV. Pick the center of R1 for 5 µA from pin 1 to 2. The arrow always shows the positive reference direction, even for negative readings.
4. Switch to **2D layer** to inspect the same target. You can also use the arrow keys and Enter on the grid. At a crossing or in a crowded drawing, use the **DC probe target** list below the grid. V denotes voltage and I denotes current. An unsolved conductor has no numeric reading.
5. Choose **Done** or press **Esc** on the grid. Probing reuses the checked result, adds no components and creates no undo entries. Changing the circuit or starting another run clears the reading. After a failure, correct the issue and run again.

## Save and open projects

| Action | Shortcut | Behavior |
| --- | --- | --- |
| File → Save | Ctrl+S | Name the first copy. Later saves request another download with the current project name. |
| File → Save as | Ctrl+Shift+S | Choose another name for the copy and the active project. |
| File → Open project | Ctrl+O | Select a local `.piespice.json` file. |
| File → New project | File menu | Start a new circuit with one layer and fresh identifiers. |

On macOS use Cmd in place of Ctrl. You can also select the project name beside the save icon. Use up to 80 characters and omit the extension.

The header shows **Unsaved** or a dot when the committed drawing has changed since opening or requesting a copy. The browser handles the download and may append a number. **Verify that the copy exists before closing or replacing your work.** If the download was blocked or cancelled, use Save again. The editor cannot confirm completion or overwrite the original directly. There is no autosave.

A copy contains all layers, components, SI values, wires and bends, junctions, vias, markers, both camera views and grid visibility. Changing only the view does not mark a drawing as edited. Use Save to keep a new view. Selection, traces, undo history and unfinished placement or wire previews stay out of the file. Finish the edit before saving.

Open checks the file before replacing the active drawing. Cancel the replacement prompt to keep editing or save a copy. A failed import leaves the existing project and history in place. A successful Open or New clears undo and redo. Electrically incomplete projects can be saved and reopened. Choose **Check** to review them.

Try the [two-layer divider](../examples/two-layer-divider.piespice.json). Expect two layers, two vias, six wires and three nets. The [file format](project-format.md) describes the 10 MiB size limit and how to inspect the circuit data.

## Undo and redo

Use the arrows at the start of the toolbar or choose **Edit → Undo** or **Edit → Redo**. Hover over an arrow to see the next action. The footer confirms the action after it runs.

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Undo | Ctrl+Z | Cmd+Z |
| Redo | Ctrl+Y or Ctrl+Shift+Z | Cmd+Shift+Z |

- The last 100 committed drawing edits are available in this session. A drag, a complete wire with bends, a junction split or a deletion with attached wires each count as one edit. Layer creation, renaming, device parameters, markers and via contacts also participate.
- The editor returns to the layer of the edit. It can reveal that layer and refit the visible stack. You can undo a 3D edit in 2D. Camera adjustments, layer visibility, selection and checks do not consume history.
- **Esc** cancels a preview. **Backspace** steps back along an unfinished wire. Using an available Undo or Redo command drops any preview and applies the history action. Text fields keep browser editing shortcuts.
- A new committed edit clears Redo. Failed, cancelled or unchanged edits leave Redo available. Reloading clears the history. Layer and object numbers can have gaps after undo.

To try it, complete the [two-layer divider](#try-a-two-layer-drawing), choose **Check** and delete L1. The remaining resistors have no ground. Undo once to restore the source, ground, both vias and the affected wires. The report should clear. Redo should bring back the same missing-ground error.

## Check connections

1. Choose **Check** on the toolbar, **Circuit → Check connections**, or the **Checks** tab. The report includes hidden and isolated layers. It ignores unfinished placement and routing previews.
2. Review errors first. A drawing needs a device and a ground reference. Each group of devices needs a DC path to the reference. A shorted source or inductor, or a loop made of voltage sources and inductors, can prevent a unique solution.
3. Choose a button such as **L2 · R1.1** to leave the current tool, reveal that layer, fit the view, select the object and trace its net. This can discard an unfinished preview. A group points to one example pin. Use **Clear trace** in the inspector to stop highlighting.
4. Review warnings for open pins, bypassed resistors or capacitors, unused conductors, dangling junctions and unused via contacts. Leave an intentional open end in place. The visible report updates after each edit.

**No wiring issues found** means the supported checks found no problem. Verify intended pin connections, polarity and values separately. These checks do not run ngspice. See the [DC assumptions](../PHYSICS.md#dc-wiring-checks).

## Trace an electrical net

A net groups endpoints that share one ideal electrical node. The **Connectivity** section of the inspector updates after each edit. It includes isolated endpoints, so a new resistor by itself has two nets. All built-in ground symbols share node **0**, including across layers.

1. Select a wire, junction, via or component. Choose **Circuit → Trace net** or press **T** with the grid focused. For a two-pin device, choose the terminal button you want. You can also select any net from the inspector list.
2. Follow the cyan highlight. The member list includes contacts on hidden layers and layers outside the 2D view. A gold ring and **Branch** mark endpoints with three or more local connections, counting the component lead and each adjoining via segment.
3. Choose **Clear trace** to remove the highlight. A trace follows an endpoint through edits. Removing that endpoint clears the trace. Labels such as N1 may change when the circuit changes.

## Add a junction

- Choose **Place → Junction**, use **Connections → Junction** or press **J** on the grid. Click a point or move with the arrow keys and press **Enter**.
- On empty grid space, this places an unwired dot. Use **Wire** to connect pins or via pads to it. To branch from a pin or pad directly, attach another wire there.
- On a wire, confirm the split. At a crossing choose the wires to join, then choose **Insert junction**. Unchecked wires stay separate. The first section keeps the existing wire ID and the second receives a new ID.
- Moving a junction keeps its attached wires. Moving it over an unrelated wire does not connect that wire. **Delete** removes the junction and its attached sections after confirmation. It does not splice the wires back together.

## Connect layers with vias

1. Choose **Add layer** to create at least two layers. Start on a layer that needs a contact. Choose **Via** on the toolbar, in **Connections** or under **Place**. With the grid focused, press **B**.
2. Check each layer to join. The active layer stays checked. With two layers both start checked. With more layers, choose at least one additional layer. A via from L1 to L3 can pass through L2 without touching it. Include L2 explicitly if it should participate.
3. Click **Choose position**. Click or tap a grid point, or use arrows and **Enter**. **Esc** discards the preview. Choose a position free of object centers on every contacted layer. Overlapping via spans at the same XY are blocked.
4. Use **Wire** on each contacted layer to join a pin to the circular pad. A wire can also join two via pads on the same layer. Matching coordinates alone never create a connection. If a component pin and via pad coincide, use the pin chooser to identify each endpoint.
5. Select a pad, the column in the 3D view, or the via in **Objects** on a contacted layer. The inspector lists all contact layers and their wires, including hidden ones. The 2D view shows only the active pad and identifies its via. In 3D, the shaft joins the visible pads. Use **Show all** to see the full span.
6. Drag a pad or use **M** to move the entire via. **E** changes its contact layers. Remove any wires from a contact before unchecking it. To drop the active contact, first switch to another retained contact layer and reselect the via.
7. **Delete** removes a via and all its attached wires after confirmation. Deleting a layer removes its contacts and local wires. A via with at least two remaining contacts survives. Otherwise the confirmation lists the via and any attached wires that would be lost on other layers.

### Try a two-layer drawing

On L1 place V1 (200 mV) at (−6, 0) and GND1 at (−6, −5). On L2 place R1 (10 kΩ) at (4, 3) and R2 (30 kΩ) at (4, −3). Use **Shift+R** once for each two-pin component so its first pin faces up. Create two vias spanning L1 and L2 at (−2, 5) and (−2, −5), respectively.

| Layer | First wire | Second wire | Third wire |
| --- | --- | --- | --- |
| L1 | V1.+ to Via 1 | V1.- to GND1.0 | GND1.0 to Via 2 |
| L2 | Via 1 to R1.1 | R1.2 to R2.1 | R2.2 to Via 2 |

Expect three nets. Trace Via 1 to see V1.+ and R1.1 along with both via contacts. The midpoint joins R1.2 and R2.1. Node 0 includes V1.-, GND1.0, both Via 2 contacts and R2.2. The ground pin is marked as a branch because two wires meet its lead. Choose **Check**. Expect **No wiring issues found**. To test a fault, leave out both L1 wires to the vias while keeping V1.- wired to GND1.0. Expect one floating group, three open pins and two unused via contacts. Adding the V1.+ connection clears the error and leaves two warnings. Completing the return clears both warnings.

## Wire two pins on a layer

1. Place components on the same layer. Once it contains two or more pins, choose **Wire** in the toolbar, **Connections** or **Place**, or press **L** with the grid focused.
2. Click or tap the first component pin, junction or via contact. The status line identifies it by component and terminal. For example, `V1.+` is the positive terminal of V1. If pins coincide, choose the intended pin in the dialog.
3. Follow the dashed preview to a second pin and click it to finish. For a custom route, click empty grid points along the way. **R** or **Rotate** swaps the order of the next horizontal and vertical segments. **Backspace** takes back the last point. Press **Esc** or select another tool to discard the draft.
4. For precise keyboard wiring, move with arrow keys and press **Enter** at each pin or bend. Zoom in or switch to 2D if targets are close. A layer change cancels the preview.
5. Select a wire on the grid or choose its W number under **Objects**. The inspector identifies both endpoints. **Delete** asks for confirmation. To reroute a finished wire, delete and redraw it. Moving or rotating a component keeps its wires attached. Deleting a component removes its attached wires after confirmation.

Multiple wires may share one pin. A duplicate pair in either order or a wire back to the same pin is rejected. A crossing, a bend or a line passing over a third pin creates no extra contact. Check flags shorted voltage sources or inductors and bypassed resistors or capacitors.

### Try a one-layer divider

Open the [one-layer example](../examples/one-layer-divider.piespice.json) or begin a new project in **2D layer**. The example has a single circuit layer with no vias. Changing the camera on a multilayer project keeps all its layers in the simulation.

Place V1 at (−6, 1), R1 at (3, 4), R2 at (3, −2) and GND1 at (0, −6). Use **Shift+R** once on each two-pin part before placing it so its first terminal points up. For the illustrative second case in [Electrical conventions](../PHYSICS.md), use 200 mV, 10 kΩ and 30 kΩ respectively.

Choose **Wire** for each pair in turn. Join V1.+ to R1.1, R1.2 to R2.1, R2.2 to GND1.0 and V1.- to GND1.0. Check the four entries under **Objects** in both views. In the launched workspace, choose **Run** to solve the drawing. Probe R1.2 for 150 mV.

To [repeat the bypass edit](../examples/README.md#compare-one-and-two-layers), join R1.2 directly to GND1.0. Expect one warning about R2 and a midpoint of 0 V after rerunning.

## Place a DC voltage source and ground

1. Select the active layer and choose **Place → Voltage source**. Keep the proposed reference such as `V1` or enter another unique V-prefixed name.
2. Enter the signed DC voltage. For example, `200 mV` displays as `0.2 V`. The source sets V(+) − V(−). A negative value reverses the voltage difference while the terminal labels stay fixed. Zero is valid and an empty field is rejected.
3. Click **Choose position**, then click or tap the center. Alternatively use the arrow keys and **Enter**. Press **R** to rotate the preview or selected source by a quarter turn. **Shift+R** rotates in reverse. Both pins must stay on the grid.
4. Choose **Place → Ground**. Keep the proposed reference such as `GND1` or enter a unique GND-prefixed name. There is no numerical input. Set the location of the single reference pin, labeled 0 in the model. Rotation turns the symbol around this pin.
5. Select a part and press **E** to edit, **M** to move or **Delete** to review removal. Press **Esc** to cancel. References are case-insensitive and unique across layers. Use up to 24 characters including the prefix, followed by letters, digits or underscores.

The voltage field accepts V, scientific notation and multipliers such as µ, m, k, Meg and G. Use `mV` for millivolts or `MV` for megavolts. A bare uppercase M is rejected. Inputs must be finite with magnitude at most 9007199254740991 V. Values that silently round to zero are rejected.

These are component settings. Placing ground assigns its pin to the common reference node 0. It creates no wire or via. Use the 2D view when signs or pins overlap in a shallow 3D view.

## Place diodes and transistors

1. Search Components for **Diode**, **NPN**, **PNP**, **NMOS** or **PMOS**. Check the pin order in the preview and choose **Place** for that part.
2. Enter the parameters or choose **Load illustrative values** for a starting example. Check the SI preview. Use `10fA` for 10 femtoamperes and `100uA/V^2` for 100 µA/V². In width and length, `10u` and `10 µm` both mean 10 micrometres. A single `m` is the metre unit here. Use `mm` for millimetres.
3. Choose **Choose position** and place the part. Wire the diode from anode to cathode. For a BJT connect collector, base and emitter. For a MOSFET provide a DC path for the gate and explicitly wire the fourth pin B (body). In the example B connects to the same ground as S.
4. Choose **Check**, inspect the generated `.model` cards in **Netlist**, then choose **Run** in the launched workspace. Choose **Devices** to read VAK and anode current, VCE and collector current, or VDS and drain current. Each current is positive into the first named pin. Probe any pin for voltage to ground. The SPICE view preserves the solver's PMOS vector, whose sign is reversed in Devices and Probe.
5. Open the [two-layer example](../examples/semiconductor-bias.piespice.json). On Layer 1 select M1 and press **E**. Change W from 10 to 20 µm and run again. Its drain current should rise from about 125 to 250 µA. M2 should stay near −125 µA.

These [models](../PHYSICS.md#semiconductor-dc-models) use illustrative settings at 27 °C. Verify model parameters and bias range independently before interpreting a physical device.

## Place current and controlled sources

Open **Place** or search Components by the SPICE letter. The circle represents an independent source. A diamond represents a controlled source. The arrow gives the positive current direction. Signed gains can be positive, zero or negative.

| Choose | Enter | Connect |
| --- | --- | --- |
| Current source (I) | DC current, e.g. `1 mA` | Current flows from + to − for a positive value |
| VCVS (E) | Voltage gain, e.g. `2` | Wire output + and −, then C+ and C− to sense voltage |
| VCCS (G) | Transconductance, e.g. `2 mS` | Wire the output to a load and C+ and C− across the controlling voltage |
| CCCS (F) | Current gain, e.g. `3` | Choose a voltage source under **Sense current through**, then wire the output |
| CCVS (H) | Transresistance, e.g. `4k` | Select a voltage source as for F, then wire the voltage output |

Use a plain number for dimensionless gains. For F and H, place an independent voltage source first. A 0 V source in **series** with the branch of interest senses the current entering its + pin. A voltage source on a different layer can be selected. The control link carries information between devices without joining their nets. Rename the source freely. Deleting it clears linked controls and blocks export and simulation until you undo or choose a replacement with **E**.

Open [controlled-sources.piespice.json](../examples/controlled-sources.piespice.json) in the local workspace and choose **Run**. Select **Devices** to see output voltages and currents. Probe F1 and H1 on Layer 2, then switch to Layer 1 for the voltage controls and I1. Compare against the [calculation](../PHYSICS.md#current-and-controlled-sources). In the SPICE table, I(E1) refers to the output branch. The sensing pins have voltage readings only.

## Place capacitors and inductors

1. Choose **Place → Capacitor** or **Place → Inductor**. You can also search Components for **C** or **L**. The grid shortcut **L** still starts a wire.
2. Enter a positive value. Try `100 nF`, `1u` or `1e-6` for capacitance and `2.2 mH` or `10 µH` for inductance. A plain number uses farads or henries. The preview shows the SI value. Use uppercase `F` or `H` for units, `fF` for femtofarads and `m` for milli. Bare `f` and `M` are ambiguous and rejected.
3. Click **Choose position**. Press **R** to rotate and click to place. Wire each pin explicitly. Select the part and press **E** to edit its value. Pin 1 stays first through rotation and determines the positive current direction.
4. Open the [two-layer LC example](../examples/two-layer-lc-divider.piespice.json) in the local workspace. Choose **Run**, select **Devices** in Results and probe C1 or L1 on Layer 2. Expect 150 mV and 0 A for C1, and 0 V and 5 µA for L1. Zoom in or switch views to separate labels.

At the DC operating point each capacitor plate needs its own DC path to ground. An inductor acts as a zero-voltage branch. Changing only C or L invalidates the run, but the ideal DC solution stays the same. Use [Transient](#run-a-transient-analysis) to study charging and discharge. Use [AC analysis](#run-an-ac-analysis) for small-signal frequency response.

## Place and edit a resistor

1. Select a layer, then choose **Place → Resistor**. Alternatively, open **Components → Resistor** and choose **Place resistor**.
2. Keep the proposed reference or enter a unique one such as `Rload`. Use R followed by 1–23 letters, digits or underscores. References ignore case across the entire stack.
3. Enter a positive resistance and check the converted value in ohms. Click **Choose position**. The preview follows the grid cursor. Use **Rotate** or **R** to turn it by 90°.
4. Click or tap to set the center, or use arrow keys and **Enter**. **Esc** cancels. Both terminals must fit on the grid. An object center must be free on the active layer.
5. Select the resistor on the grid or in **Objects**. Press **E** or choose **Edit resistor** to change the reference or value. Drag to move, or press **M**, use arrows and press **Enter**. Use **Shift+R** to turn in reverse. **Delete** asks for confirmation.

The 3D and 2D views show the same resistor. The two circles are terminals 1 and 2. Overlapping symbols or pins create no electrical connections. The delete-layer dialog counts the components, wires and annotations that would be lost.

| Resistance input | Ohms |
| --- | --- |
| `470` | 470 |
| `4.7k` or `4.7 kΩ` | 4700 |
| `2Meg` or `2 MΩ` | 2000000 |
| `2m` or `2 mΩ` | 0.002 |
| `1e-6` | 0.000001 |

This field accepts decimal and scientific notation, optional units (Ω, ohm or ohms), and p, n, u, µ, m, k, Meg and G multipliers. A bare uppercase M is ambiguous. Specify Meg or MΩ for megaohms. Values must be finite, greater than zero and at most 9007199254740991 Ω for transfer to the current circuit model.

## Browse components

Choose **Place → Component library** to focus the search box in the explorer. Search by name, prefix or unit. Try **Ω** for the resistor, **DC** for the voltage source or **GND** for ground. Press **Enter** to open the first match or select a row. **Esc** closes the details. In the search box, **Esc** clears the filter.

Search categories such as **passive**, **independent sources** or **references**. Check the symbol, terminal order, equation and required input in the preview. Use its placement button to add the part. Wire, Junction and Via are listed separately under Connections.

## Edit direction markers

Use a marker to record a location and orientation on one layer. The arrow has no electrical meaning. It creates no terminal, current, net or simulation input.

1. Choose **Marker** or **Place → Direction marker**. Click a point or move the cursor with the arrow keys and press **Enter**. Each marker starts along +X. Only one marker can occupy a point per layer.
2. Click a marker, press **Enter** at its grid point or choose it under **Objects** in the inspector. Check the layer, XYZ and angle there. Other visible layers appear dimmed. Switch the active layer to edit their markers.
3. Drag the marker to a new point and release. Alternatively choose **Move** or press **M**, then click a destination or use the arrows and **Enter**. The position snaps to whole schematic units. An occupied destination or a drop outside the grid preserves the original position.
4. Choose **Rotate** or press **R** for a quarter turn from +X toward +Y. **Shift+R** reverses the turn. The orientation belongs to the layer and stays fixed as the camera rotates.
5. **Esc** cancels an edit or clears the selection. **Delete** opens a confirmation with Cancel focused. Deleting a layer removes all its markers after confirmation. Undo restores the layer and its contents in one action.

With the grid focused, shortcuts act on the selected marker. Drag empty space to navigate. When markers overlap on screen, zoom in or use the inspector. The inspector works even when the plane is edge-on and pointer editing pauses.

## Compare positions across layers

1. Choose **Add layer** twice, then **2D layer** above the grid. The workspace shows only the active plane, with positive X to the right and positive Y up.
2. Point, tap or use the arrow keys to inspect a grid intersection. The rulers show schematic coordinates. The readout below the grid includes the plane's Z value.
3. Choose a different layer in the picker above the grid. X, Y, pan and zoom stay aligned as the height changes. This also works when the explorer is hidden.
4. Choose **3D stack** to return to your previous 3D camera with the same active layer and XY position.

Both modes are available under **View**. With the grid focused, press **2** for 2D or **3** for 3D. In 2D, drag or use W, A, S and D to pan. Scroll, pinch or use + and − to zoom. Fit and Reset camera apply to the current view. **View → Reset layout** restores both cameras and opens the stack.

The explorer and picker share one layer list. The eye buttons, Isolate and Show all control 3D visibility. Switching views preserves these choices. Choosing a hidden layer explicitly reveals it unless isolation is active. Layer changes such as renaming and deletion apply in both views.

## Work with layers

The workspace starts with Layer 1 at Z = 0. Choose **Add layer** twice to see a three-layer stack. Each new plane sits five schematic units above the highest existing plane, including hidden ones. These units are for display only. A stack creates no electrical connections.

- **Select** a name in the explorer to make it active. The uppermost layer appears first. The grid and XYZ readout follow the active layer. The inspector shows its full name and height. Click the layer name below the grid or use **Circuit → Manage layers** to reopen the explorer.
- **Rename** the active layer with the pencil. Names must be unique ignoring case and surrounding whitespace. The identifier beside the name stays the same.
- **Hide or show** a layer with its eye button. Selecting a hidden name also reveals it. At least one layer stays visible. Hiding the active layer selects the nearest visible one, preferring the lower one in a tie.
- **Isolate** shows only the active layer. Select other names to inspect them individually. **Restore** reinstates the previous visibility choices. **Show all** reveals every layer. Adding or deleting a layer ends isolation.
- **Delete** the active layer with the trash button and confirm its name. Cancel or press Escape to keep it. Deleting leaves other heights unchanged. If all survivors are hidden, the nearest is revealed. The final layer is protected.

In 3D, changes to stack visibility refit the camera while keeping its angle. From above or below, multiple layers can coincide. Rotate the stack to see their separation. The small plane labels are suppressed where they would overlap.

## Navigate the 3D workspace

Use the selector above the grid to choose Default, Isometric, Top, Bottom, Front, Back, Right or Left. Each preset recenters and fits the grid. Custom indicates manual rotation. On wider screens, Az shows the azimuth from the front toward the right, and El shows the elevation above the XY plane in degrees.

| Action | Mouse or touch | Keyboard with grid focused |
| --- | --- | --- |
| Rotate about the origin | Drag empty space with the primary button or one finger | A and D change azimuth. W and S change elevation. |
| Pan | Shift-drag, middle-drag, drag with the hand active or slide two fingers | Shift with W, A, S or D |
| Zoom | Scroll around the pointer, pinch around two fingers or use the − and + buttons | − and + zoom about the center |
| Fit at the current angle | Click Fit on the toolbar | F |
| Restore the initial camera | Click the circular arrow beside + | 0 |

Zoom ranges from 25% to 800% of the last fitted scale. Fit recenters the grid at 100% and retains the orientation. Reset camera also restores the default angle and leaves pan mode. Neither command changes grid coordinates. Save a project copy to restore both cameras later.

When XY is seen edge-on, several points coincide on screen. Pointer lookup pauses and the visible axes show the orientation. Choose Top or rotate above or below the plane to resume inspection. Top retains all visible layers and allows rotation. The 2D view locks the camera above the active plane.

## Inspect the grid

The active plane spans −10 through +10 along X and Y at its own Z coordinate. The arrows show positive directions. Z points up. Each square spans one schematic unit per side and brighter lines mark five-unit intervals. The spacing has no physical scale.

Point or tap inside the plane to inspect an intersection. The amber marker and the X, Y, Z readout retain the last position until you choose another. Coordinates round independently to the nearest integer, with ties away from zero. A half-division margin makes edge points easier to reach.

Click or Tab into the grid to move the cursor with the keyboard. Right increases X and up increases Y. Left and down decrease them. Hold Shift to move five units. Press Home or use the target button beside the readout to return to X = Y = 0 on the active layer.

**Grid** toggles lines while leaving axes available. The same controls are in **View**. **Reset layout** also shows the lines, restores the camera and returns the cursor to the origin.

## Arrange the workspace

- Use **View** or the three buttons in the upper right to show or hide the explorer, output and inspector. The browser remembers these choices locally when storage is available.
- Click the corner icon inside the workspace or press **Shift+F** to temporarily hide the panels. Press **Esc** to restore the previous layout. Choosing a panel exits focus mode. **View → Reset layout** restores all panels and selects Results.
- On narrow screens, scroll down to reach panels below the workspace. Use **Help → Workspace guide** to review each region. Press **?** for shortcuts.
- Use Tab to reach a menu, then Enter or the down arrow to open it. Use the arrows to change menus and items. Escape closes an open menu or dialog first. Dimmed commands are unavailable.

## Inspect and export a netlist

1. Choose **Circuit → View netlist**, **View netlist** in the inspector or the **Netlist** tab. The preview follows committed edits across the entire stack, including hidden layers and layers outside the planar view.
2. Use **Review checks** if there are findings. Wiring errors clear the preview and block export. Warnings allow export because an open terminal or unused contact can be intentional. Review the affected pins before using the file.
3. Select a device and trace its pins in the inspector. Compare the displayed nodes with the two node columns in each device line. A voltage source lists + first, then −. Resistors, capacitors and inductors list pin 1 first, then 2. Ground is always node `0`. The other node labels can change after a rename or wiring edit.
4. Choose **Export .cir** or **File → Export netlist**. Check your browser downloads. Save the editable `.piespice.json` project separately to retain geometry, layers and identifiers.

The [two-layer divider](../examples/two-layer-divider.piespice.json) produces this circuit description.

```spice
* PieSPICE 3D
R1 N1 N2 10000
R2 N2 0 30000
V1 N1 0 DC 0.2
.end
```

Here N1 is the supply and N2 is the midpoint. Values use ohms and volts. Ideal wires, junctions and vias connect pins by giving them the same node name. Crossing lines or overlapping coordinates alone have no effect. Layer names and project titles never appear in the file. The preview and download work offline.

## Inspect the future simulation workflow

Use left and right arrows to switch between Results, Netlist, Log and Checks. A netlist describes a circuit. A directive requests an action or configures the solver. The export ends with `.end` and contains no analysis request. **Run** generates its own local DC input.

| Capability | SPICE notation | Roadmap |
| --- | --- | --- |
| Generate the netlist and compute a DC operating point | `.op` | 24–25 |
| Vary a DC source | `.dc` | 34 |
| Simulate voltages and currents over time | `.tran` | 35 |
| Compute small-signal frequency response | `.ac` | 36 |
| Inspect plotted results | Waveform viewer | 37 |
| Define parameters and vary their values across runs | [`.param` and `.step param`](#sweep-a-parameter) | 38 |

The [ngspice tutorial](https://ngspice.sourceforge.io/ngspice-tutorial.html) illustrates the solver input and plots. See the [roadmap](../ROADMAP.md) for sequencing. The workspace supports `.op`, single-source `.dc`, `.tran` with an optional pulse and `.ac` with one excitation. Each dialog accepts its own supported syntax. A [parameter sweep](#sweep-a-parameter) can repeat any of these analyses. More analyses and a general directive editor remain pending.

## Compatibility goal

Retain established ngspice and LTspice workflows as new 3D features arrive. Provide graphical settings, direct entry of supported SPICE directives, an inspectable generated netlist and interactive plots. Track coverage separately by simulator version, syntax, device model, analysis and output behavior. Mark unverified capabilities explicitly. Report incompatible or conflicting commands before running and never silently discard them.

For each supported analysis, build the same case through the graphical controls and through directives. Compare the resulting solver input, raw samples and plots with independently prepared references. Record units, signs, tolerances, versions and diagnostics. Keep passing cases as regression tests and include a failure case for each unsupported variant. See [validation](../VALIDATION.md) for the separate research checks.
