# Examples

## Two-layer voltage divider

Open [two-layer-divider.piespice.json](two-layer-divider.piespice.json) using **File → Open project**. This file was saved from the editor. It illustrates a [two-layer drawing](../docs/workspace.md#try-a-two-layer-drawing) and file exchange.

1. Choose **Check**. Expect three nets, one branch point and no wiring findings.
2. Select Via 1 on L1 and press **T** to trace the supply to R1 on L2. Via 2 connects R2 back to the ground reference on L1.
3. Use **Save as** to download a copy. Open that copy in a fresh workspace and repeat the check.

The 0.2 V ideal DC source drives 10 kΩ and 30 kΩ in series. With ideal wires and vias, [Ohm’s law](../PHYSICS.md) predicts 5 µA delivered by the source and 0.15 V at the midpoint relative to ground. These are analytical expectations. Open this project in the local workspace and choose **Run**. Look for V(N2) = 150 mV and I(V1) = −5 µA in Results.
