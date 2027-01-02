# Examples

## Two-layer voltage divider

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

See the [hand calculations](../PHYSICS.md#two-layer-divider-and-bypass) and [automated verification](../TESTING.md#two-layer-divider-verification). These examples assume ideal wires and contacts.
