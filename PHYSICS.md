# Electrical conventions

The initial reference is an ideal DC divider. Positive resistor current flows from the first terminal to the second. Use volts, amperes and ohms in solver inputs. Retain terminal order and distinguish supply current delivered from SPICE current into a source.

For a source V driving R1 in series with R2 to ground, I = V / (R1 + R2) and Vmid = I × R2. An ideal via joins explicit contacts with zero voltage drop.

| Illustrative input | Expected current | Expected midpoint |
| --- | --- | --- |
| 0.2 V, 10 kΩ above and 10 kΩ below | 10 µA | 0.1 V |
| 0.2 V, 10 kΩ above and 30 kΩ below | 5 µA | 0.15 V |

These are analytical examples from Ohm’s law. No memory-device parameters or experimental results are asserted.

## Schematic wires

A wire records a pair of explicitly chosen component terminals, junctions or via contacts on a single layer. The drawing supplies no physical length, resistance, capacitance or delay. Crossing lines and coincident positions alone have no electrical effect. Wire routing does not calculate currents or node voltages.

## Connectivity conventions

Each ideal wire joins its two endpoint IDs. A via joins only its listed contacts. The [workspace design](docs/workspace-design.md) assigns every built-in ground symbol to a single reference node 0. A pin merely named 0 on another component does not acquire this role. A resistor and an independent voltage source each retain distinct terminals, even at zero source voltage. Only external connections can put both terminals on one node.

An isolated endpoint forms a one-member group. Named anchors annotate groups. They add no conductor. Crossings, bends, coincident locations and layer visibility have no effect on membership. A local branch point has at least three incident arms. Each wire end, each device lead and each adjacent segment of a via between listed contacts counts once. Global ground membership adds no extra arms. A placed junction can have fewer than three arms.

These are ideal schematic rules. Tracing does not compute voltage, current, resistance or a sneak path.

## Ideal vias

The ideal via convention is equal potential at all explicitly listed contacts. A skipped layer has no contact. The schematic XY position, displayed pad diameter and vertical layer spacing specify no physical dimensions, material properties or parasitics. Step 18 stores the intended contacts. The editor does not yet solve for voltages or via currents.

## Built-in component assumptions

The [version 1 catalog](models/README.md) uses ideal lumped elements for the planned DC divider. Its equations follow Ohm's law and the definitions of an independent voltage source and potential reference. These are project definitions with no experimental fit.

- The resistor obeys V₁ − V₂ = I R with current positive from terminal 1 to 2. R is finite and strictly positive in ohms. This definition excludes a short, an open circuit, negative resistance, temperature dependence and parasitics.
- The independent source fixes V(+) − V(−) to its signed DC value in volts. Positive source current enters the positive terminal. The ideal source imposes no current limit or series resistance.
- Ground denotes a potential reference of 0 V. The grid origin and layer height do not establish a ground connection.

The library checks required values, units and pin order. Model-to-solver verification remains a later milestone.
