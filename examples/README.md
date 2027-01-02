# Examples

For a [parameter sweep](../docs/workspace.md#sweep-a-parameter), open the [two-layer divider](two-layer-divider.piespice.json). At the operating point use `.step param R2 list 10k 20k 30k`. The R2 voltage should increase from 100 mV to 150 mV. Use the RC example with `.step param C1 list 10n 100n 1u` to compare AC responses.

To [compare waveforms](../docs/workspace.md#inspect-waveforms), run the RC pulse below, then choose **Waveforms → Voltage**. Plot C1 with V1 as the comparison. Use **Δ Measure** at the start of the pulse to inspect charging.

For a frequency response, open the [same RC drawing](two-layer-rc-pulse.piespice.json) and follow the [AC instructions](../docs/workspace.md#run-an-ac-analysis). With a 1 V AC drive on V1 at 0°, C1 reads about 707.1 mV at −45° at the 159.155 Hz cutoff.

Open the [two-layer RC pulse circuit](two-layer-rc-pulse.piespice.json) and follow the [transient instructions](../docs/workspace.md#run-a-transient-analysis). Use `.tran 20u 8m` and give V1 the pulse `PULSE(0 1 1m 100u 100u 3m 10m)`. The saved drawing alone uses a constant 0 V source.

For [DC sweep instructions](../docs/workspace.md#run-a-dc-sweep), try the two-layer divider (`.dc V1 -0.2 0.2 0.1`), controlled sources (`.dc I1 1m -1m -500u`) or the semiconductor circuit (`.dc V3 0.4 0.6 0.05`).

## Two-layer semiconductor bias

[semiconductor-models.lib](semiconductor-models.lib) supplies the five illustrative models in this example. Use [File → Import SPICE models](../docs/workspace.md#import-and-export-spice-models) to inspect them independently. To reproduce the gain check, edit M1 and import `.model Test NMOS (LEVEL=1 VTO=.5 KP=200u)`. Keep W and L fixed. Run the operating point again. The expected drain current increases from 125 µA to 250 µA.

Open [semiconductor-bias.piespice.json](semiconductor-bias.piespice.json) in the launched workspace. Choose **Check**, **Run**, then **Devices**. Layer 1 provides ±1 V to the MOSFETs and, through two vias, to the BJT collectors on Layer 2. V3 biases the diode and the NPN base at +0.6 V. V4 biases the PNP base at −0.6 V.

| Device | Pin voltage difference | Current entering first pin |
| --- | ---: | ---: |
| D1 | VAK = 0.6 V | 118.72 µA |
| Q1, Q2 | VCE = +1 V, −1 V | +11.87 µA, −11.87 µA |
| M1, M2 | VDS = +1 V, −1 V | +125 µA, −125 µA |

See the [calculation and assumptions](../PHYSICS.md#semiconductor-dc-models) and [checks](../TESTING.md#semiconductor-checks). All five examples use illustrative values.

## Independent and controlled sources

Open [controlled-sources.piespice.json](controlled-sources.piespice.json) with the local launcher and choose **Check**, then **Run**. On Layer 1, a 1 mA source and 1 kΩ resistor provide 1 V to E1 and G1. A series 0 V source measures the current for F1 and H1 on Layer 2. Each output drives its own 1 kΩ load. The control links use the voltage source ID across layers.

| Device | Output voltage | Current entering + |
| --- | ---: | ---: |
| I1 | −1 V | 1 mA |
| E1 | 2 V | −2 mA |
| G1 | −2 V | 2 mA |
| F1 | −3 V | 3 mA |
| H1 | 4 V | −4 mA |

Try editing I1 to `-1 mA`. Run again and check that all five rows reverse sign. See [source conventions](../PHYSICS.md#current-and-controlled-sources).

## Two-layer LC divider

Open [two-layer-lc-divider.piespice.json](two-layer-lc-divider.piespice.json) in the local workspace. The supply and ground are on Layer 1. On Layer 2, L1 connects Via 1 to R1 and C1 bridges R2. Switch to **3D stack** to see both vias. Run the DC operating point and compare **Results → Devices** with the [calculation](../PHYSICS.md#ideal-capacitor-and-inductor-at-dc). Expect 5 µA through L1 and 150 mV across C1. The exported deck preserves 1 mH and 1 µF for the two devices.

## Two-layer voltage divider

For a [heatmap](../docs/workspace.md#voltage-and-current-heatmaps), run the divider, choose **Heatmap** and compare both quantities across layers. The 150 mV midpoint connects the two resistors. Each carries 5 µA toward the return.

Open [two-layer-divider.piespice.json](two-layer-divider.piespice.json) using **File → Open project**. This file was saved from the editor. It illustrates a [two-layer drawing](../docs/workspace.md#try-a-two-layer-drawing) and file exchange.

1. Choose **Check**. Expect three nets, one branch point and no wiring findings.
2. Select Via 1 on L1 and press **T** to trace the supply to R1 on L2. Via 2 connects R2 back to the ground reference on L1.
3. Use **Save as** to download a copy. Open that copy in a fresh workspace and repeat the check.

The 0.2 V ideal DC source drives 10 kΩ and 30 kΩ in series. With ideal wires and vias, [Ohm’s law](../PHYSICS.md) predicts 5 µA delivered by the source and 0.15 V at the midpoint relative to ground. These are analytical expectations. Open this project in the local workspace and choose **Run**. Look for V(N2) = 150 mV and I(V1) = −5 µA in Results.

## Verify a Layer 2 bypass

Use the local workspace for these simulations. Start with the original divider above, or open [the saved bypass example](two-layer-divider-bypass.piespice.json) to inspect the second case directly.

1. Run the original drawing. Select Layer 2 and use **Probe** on R1.2 to read the midpoint. Choose **Done**.
2. With Layer 2 active in the 3D stack, choose **Wire**. Start at R1.2 (X 4, Y 1), press **R** to route horizontally first, and finish at the Via 2 pad (X −2, Y −5). This adds W7. The previous readings should clear.
3. Choose **Check**. Expect two nets, no errors and one warning about R2. Both R2 pins now connect to ground. This intentional bypass leaves both vias in use.
4. Run again. The SPICE table loses V(N2) because the midpoint has merged with ground. Probe R1.2 or W7 to confirm 0 V. Compare the **Devices** table with the expectations below.
5. Undo the new wire and run again to recover the original result. In the downloaded bypass example, delete W7 instead. Project files store the drawing without its undo history.

| Quantity | Original | With W7 |
| --- | ---: | ---: |
| Midpoint relative to ground | 150 mV | 0 V |
| Current entering V1.+ | −5 µA | −20 µA |
| R1 voltage drop | 50 mV | 200 mV |
| R1 current, 1 → 2 | 5 µA | 20 µA |
| R2 voltage drop | 150 mV | 0 V |
| R2 current, 1 → 2 | 5 µA | 0 A |

See the [hand calculations](../PHYSICS.md#two-layer-divider-and-bypass) and [automated verification](../TESTING.md#one-layer-and-two-layer-divider-verification). These examples assume ideal wires and contacts.

## Compare one and two layers

The one-layer examples were drawn separately in the editor. All four components sit on Layer 1. Four wires make the original circuit and a fifth bypasses R2. In the two-layer versions, two ideal vias carry the supply and return to the resistor layer.

| Circuit | One layer | Two layers | R1.2 voltage | Current entering V1.+ |
| --- | --- | --- | ---: | ---: |
| Series | [Open project](one-layer-divider.piespice.json) | [Open project](two-layer-divider.piespice.json) | 150 mV | −5 µA |
| R2 bypassed | [Open project](one-layer-divider-bypass.piespice.json) | [Open project](two-layer-divider-bypass.piespice.json) | 0 V | −20 µA |

1. Open the one-layer series project in the local workspace. It starts in **2D layer**. Choose **Check** and expect no wiring issues. Choose **Run**, then **Probe**. Inspect R1.2 and the center of V1.
2. Switch to **3D stack** with the probe active. The readout follows the same object. Switch back and choose **Done**.
3. To reproduce the bypass, choose **Wire**. Start at R1.2 (X 3, Y 2), press **R** to route horizontally first, then finish at GND1.0 (X 0, Y −6). This adds W5. The equivalent connection on the stack is W7 to the return via.
4. Choose **Check** and review the intentional R2 bypass warning. Run again. R2 now has zero drop and zero current. Undo W5 and rerun to restore the series result. In a separately opened bypass example, delete W5 to restore the series circuit.
5. Compare the two-layer examples in the table. Use the [verification command](../TESTING.md#one-layer-and-two-layer-divider-verification) for unrounded values and [electrical assumptions](../PHYSICS.md#one-layer-equivalence) for the limits of this comparison.
