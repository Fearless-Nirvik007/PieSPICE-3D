# Electrical conventions

The initial reference is an ideal DC divider. Positive resistor current flows from the first terminal to the second. Use volts, amperes and ohms in solver inputs. Retain terminal order and distinguish supply current delivered from SPICE current into a source.

For a source V driving R1 in series with R2 to ground, I = V / (R1 + R2) and Vmid = I × R2. An ideal via joins explicit contacts with zero voltage drop.

| Illustrative input | Expected current | Expected midpoint |
| --- | --- | --- |
| 0.2 V, 10 kΩ above and 10 kΩ below | 10 µA | 0.1 V |
| 0.2 V, 10 kΩ above and 30 kΩ below | 5 µA | 0.15 V |

These are analytical examples from Ohm’s law. No memory-device parameters or experimental results are asserted.
