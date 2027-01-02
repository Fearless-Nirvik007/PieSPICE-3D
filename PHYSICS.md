# Electrical conventions

The initial reference is an ideal DC divider. Positive resistor current flows from the first terminal to the second. Use volts, amperes and ohms in solver inputs. Retain terminal order and distinguish supply current delivered from SPICE current into a source.

For a source V driving R1 in series with R2 to ground, I = V / (R1 + R2) and Vmid = I × R2. An ideal via joins explicit contacts with zero voltage drop.

| Illustrative input | Expected current | Expected midpoint |
| --- | --- | --- |
| 0.2 V, 10 kΩ above and 10 kΩ below | 10 µA | 0.1 V |
| 0.2 V, 10 kΩ above and 30 kΩ below | 5 µA | 0.15 V |

The installation check uses these fixed circuits. The ngspice branch current enters the source’s positive terminal, so the expected readings are −10 µA and −5 µA respectively. The check compares signed readings in SI units with relative tolerance 10⁻⁶ or absolute tolerance 10⁻¹² to allow for printed precision. These tolerances apply only to these two installation references.

These are analytical examples from Ohm’s law. No memory-device parameters or experimental results are asserted.

## DC operating point

The solver uses the ideal built-in equations and Kirchhoff’s current law with constant sources. Ground is fixed at zero volts. The local runner requests one real `.op` sample and reports each non-ground device voltage in volts and each ideal source and inductor current in amperes. No individual wire or via current is inferred.

For the [example](examples/two-layer-divider.piespice.json), V(N2) = V1 × 30 000 / 40 000 and I(V1) = −V1 / 40 000. For V1 = 0.2 V, expect 0.15 V and −5 µA. For V1 = −0.4 V, expect −0.3 V and +10 µA. Zero excitation gives zero for both. A separate single-plane case drives a 3 kΩ resistor between +2 V and −1 V. Ohm’s law gives 1 mA from the higher to the lower potential. With the lower source positive terminal grounded, both sources have −1 mA entering their positive terminals.

The [DC tests](tests/test_operating_point.py) compare these small analytical cases with relative tolerance 10⁻¹⁰ and absolute tolerance 10⁻¹⁵ in the corresponding SI unit. The tolerances allow rounding in a double-precision solve and ASCII output. They establish no accuracy bound for other circuits, parasitics, materials or measurements.

## Two-layer divider and bypass

In the [series drawing](examples/two-layer-divider.piespice.json), V1 supplies 0.2 V from Layer 1 through Via 1. Layer 2 holds R1 = 10 kΩ and R2 = 30 kΩ. Via 2 returns to the Layer 1 reference. The current is 0.2 V / 40 kΩ = 5 µA. The drops are 50 mV and 150 mV, so the midpoint is 150 mV above ground. R1 and R2 dissipate 0.25 µW and 0.75 µW.

In the [edited drawing](examples/two-layer-divider-bypass.piespice.json), W7 connects R1.2 to the Layer 2 pad of Via 2. It merges the midpoint with ground. R2 has zero drop and zero current. R1 now draws 0.2 V / 10 kΩ = 20 µA and dissipates 4 µW. The positive current reference into V1 gives −5 µA and −20 µA respectively.

For each case the supply current residual is I(V1) + I(R1). The loop voltage residual is V1 − V(R1) − V(R2) using signed device drops. For the series case the separate midpoint residual is I(R1) − I(R2). After the bypass that midpoint is part of ground. Net power is the sum of each device’s voltage drop times its signed current. All applicable residuals should be zero.

The [hand-written reference circuits](tests/test_ngspice.py) use 0 V sensing sources in the two ideal via paths and, in the edited case, in the bypass. These enforce equal potentials while exposing branch currents in the reference solve. The application still merges ideal conductors and reports no individual wire currents. Both workflows use ngspice and share its numerical limitations. The analytical predictions follow independently from Ohm’s law and Kirchhoff’s laws.

## One-layer equivalence

The [one-layer series circuit](examples/one-layer-divider.piespice.json) connects V1.+ to R1.1 and R2.2 to GND1.0 directly. The source return also connects to GND1.0. The midpoint still joins R1.2 and R2.1. In the [one-layer bypass](examples/one-layer-divider-bypass.piespice.json), W5 grounds that midpoint directly. On the stack W7 reaches the same ground through Via 2.

All four drawings use the same signed source voltage, resistance values and terminal order. The two versions of each topology have the same electrical nodes after ideal connections are merged. The [series and bypass equations](#two-layer-divider-and-bypass) therefore apply in either layout. The separate one-layer console reference uses direct supply and return connections and a 0 V sensing source only for the optional bypass.

Agreement checks electrical connectivity, result mapping and the ideal DC solution. Both layouts share the ngspice backend. The model assigns zero impedance to wires and vias. This comparison cannot estimate the effects of real interconnect resistance, parasitics, heating or memory-device behavior.

## Device reading conventions

Using the stored terminal order, the voltage drop is the potential of the first pin minus the potential of the second. For a resistor these are pins 1 and 2. Ohm’s law gives I₁₂ = (V₁ − V₂) / R. The calculation uses unrounded solver readings in SI units. The example gives (0.2 − 0.15) / 10 000 = 5 µA for R1 and (0.15 − 0) / 30 000 = 5 µA for R2. Reversing a resistor’s terminal assignments reverses both signs.

For a source the pins are + and −. Its reported branch current comes directly from ngspice. In the example the −5 µA source current balances the +5 µA resistor current at the supply node. Ground potential is a defined constant. No extra branch is created for a ground symbol. Small drops between nearly equal voltages can lose significant digits through subtraction, especially when converted to current through a small resistance. These calculated currents are model outputs and have no independent measurement status.

## Interpreting solver failures

An ideal resistive branch contributes a conductance of 1/R in siemens. If two conductances differ greatly, adding a small one to a much larger one can lose precision. Even a graph with a DC path to ground can produce a numerically singular system. The solver’s reported node is a diagnostic hint. It does not prove a particular connection is wrong.

The operating point uses the existing ngspice settings. PieSPICE 3D never inserts shunts or adjusts tolerances in response to a failed run. The adapter rejects recognized convergence diagnostics and solver warnings, including those followed by a fallback solution. This is a conservative acceptance rule for the current ideal model. It provides no error bound for accepted results.

## Current and controlled sources

The [ngspice manual, chapter 4](https://ngspice.sourceforge.io/docs/ngspice-manual.pdf#page=102) defines independent sources and linear E, G, F and H elements. PieSPICE uses ideal constant DC settings and finite signed coefficients. Voltage is V(+) − V(−) in volts. Positive output current enters the + pin and leaves the − pin, in amperes. For E and G, u = V(C+) − V(C−) in volts and neither control terminal draws current. For F and H, j is the signed branch current into the + terminal of the selected independent voltage source. A 0 V source in series can sense j without an ideal voltage drop.

| Element | DC equation | Coefficient unit | Output current in Devices |
| --- | --- | --- | --- |
| I | i = Idc | A | Entered value |
| E | v = Aᵥ u | V/V | ngspice branch |
| G | i = gm u | S or A/V | Product using solver node voltages |
| F | i = β j | A/A | Product using solver branch current |
| H | v = Rm j | Ω or V/A | ngspice branch |

In the [two-layer source example](examples/controlled-sources.piespice.json), I1 feeds 1 mA into R1 (1 kΩ) in series with a 0 V source V1. Thus u = 1 V and j = +1 mA. The four outputs each drive a 1 kΩ load to ground. E1 sets +2 V and H1 sets +4 V, giving −2 mA and −4 mA into their positive terminals. G1 draws 2 mA and F1 draws 3 mA, which gives −2 V and −3 V by current balance. Negative output voltages are possible because these ideal sources have no supply rails or compliance limits. They include no bandwidth, saturation, noise or thermal effects. Subtraction of nearly equal control voltages can reduce precision.

## Ideal capacitor and inductor at DC

Let v = V₁ − V₂ in volts and i be current from pin 1 to pin 2 in amperes. For constant positive capacitance C in farads, i = C dv/dt. For constant positive inductance L in henries, v = L di/dt. Time is in seconds. At a steady operating point the derivatives vanish. The capacitor current is exactly zero by the model. The inductor voltage is zero and ngspice solves for its branch current. The [ngspice manual, Operating Point Analysis](https://ngspice.sourceforge.io/docs/ngspice-manual.pdf#page=327) specifies these DC equivalents.

In the [two-layer LC divider](examples/two-layer-lc-divider.piespice.json), 1 mH in series with 10 kΩ and 30 kΩ gives I(L1) = 0.2 V / 40 kΩ = 5 µA. The 1 µF capacitor across the lower resistor has 30 kΩ × 5 µA = 150 mV across it. Reversing the inductor leads gives −5 µA in its pin order. These DC values cannot verify the magnitudes of C and L. Check their SI values in the project and netlist separately. These ideal models exclude leakage, winding resistance, coupling, saturation and initial conditions. No transient or frequency response is tested here.

## DC probe interpretation

Probing is a readout of the ideal operating point. A voltage probe reports V(node) − V(0) in volts without loading the circuit. An ungrounded conductor omitted from the solve has no reported potential. A current probe reports the signed device current in amperes using the conventions above. It inserts no sense element. Wires, junctions and via pads share node potentials and have no separate branch-current vectors in this model.

## Circuit export conventions

The exporter applies the ideal device equations below in catalog pin order. R, C and L lines carry resistance in ohms, capacitance in farads and inductance in henries respectively. The exporter writes the SI number without a unit suffix. Independent sources use DC and a signed value in volts or amperes, positive terminal first. E and G list the two output nodes then the two sensing nodes. F and H list the output nodes then the controlling voltage source reference. All four end with their signed SI coefficient. All ground symbols share SPICE node `0`. Explicit ideal conductors collapse into a common node without adding tiny resistors, via elements or parasitic devices. The deck alone cannot recover individual ideal wire currents.

The [two-layer example](examples/two-layer-divider.piespice.json) uses the second analytical divider above. Its generated node assignments and numerical inputs are checked against a hand-written circuit and the installed ngspice logical listing. These checks establish the tested input topology only. The export comparison is independent of the DC tests above.

## Schematic wires

A wire records a pair of explicitly chosen component terminals, junctions or via contacts on a single layer. The drawing supplies no physical length, resistance, capacitance or delay. Crossing lines and coincident positions alone have no electrical effect. Wire routing does not calculate currents or node voltages.

## Connectivity conventions

Each ideal wire joins its two endpoint IDs. A via joins only its listed contacts. The [workspace design](docs/workspace-design.md) assigns every built-in ground symbol to a single reference node 0. A pin merely named 0 on another component does not acquire this role. Each two-pin component retains distinct terminals, even at zero DC drop. Only external connections can put both terminals on one node.

An isolated endpoint forms a one-member group. Named anchors annotate groups. They add no conductor. Crossings, bends, coincident locations and layer visibility have no effect on membership. A local branch point has at least three incident arms. Each wire end, each device lead and each adjacent segment of a via between listed contacts counts once. Global ground membership adds no extra arms. A placed junction can have fewer than three arms.

These are ideal schematic rules. Tracing does not compute voltage, current, resistance or a sneak path.

## DC wiring checks

These rules follow from the [built-in equations](#built-in-component-assumptions), Kirchhoff’s laws and the ideal node conventions above. Resistors, voltage sources and inductors provide DC paths. Capacitor plates must each have a DC path to the reference through the rest of the circuit. Ground is the global zero-potential reference.

- Adding the same offset in volts to every node of a disconnected device group preserves every voltage difference and branch current. The absolute voltages are therefore undetermined. Check reachability from ground through DC paths. If there is no ground, report that once. A source-free grounded resistor network is allowed.
- Both terminals on one node imply zero volts across a device. For a resistor, I = 0/R = 0 A, so a bypass is advisory. A nonzero independent voltage source contradicts this constraint. A bypassed current output is advisory. A bypassed capacitor also receives an advisory. A 0 V source or an inductor in parallel with an ideal short has undetermined current. Compare the stored voltage with zero exactly.
- A loop of fixed voltage constraints has inconsistent or redundant equations. A loop of unsensed voltage branches allows a free circulating current. Check both cases separately. A nonzero H source can constrain the current of a parallel V source when it senses that very branch. A 1 V source in parallel with a 1 kΩ H sensing it gives +1 mA into V and −1 mA into H.
- Independent current sources cannot fix node voltage. For feedback, test two necessary conditions separately. The current balance equations must connect to the reference through DC paths or nonzero F/G outputs. Voltage differences must affect the equations through DC paths or nonzero E/G control ports. Two cross-coupled 1 S G sources to ground can therefore determine each other’s voltages. Drawing 1 A at the first node gives −1 V at the second and zero at the first. These checks cannot guarantee full rank or numerical accuracy. Solver diagnostics still apply.
- A non-ground net with only one device terminal is an open end, even if a wire leads to a dead end. A non-ground net with no device terminal gets one unused-net warning. On other nets, fewer than two local wires at a plain junction or no local wire at a listed via contact prompts review. These are drawing conventions. Intentional test points can trigger them.

No measured values, numerical convergence tests, sneak-current estimates or physical design rules enter the report.

## Ideal vias

The ideal via convention is equal potential at all explicitly listed contacts. A skipped layer has no contact. The schematic XY position, displayed pad diameter and vertical layer spacing specify no physical dimensions, material properties or parasitics. Step 18 stores the intended contacts. The editor does not yet solve for voltages or via currents.

## Built-in component assumptions

The [version 1 catalog](models/README.md) uses ideal lumped elements for DC operating points. Its equations follow Ohm's law and the definitions of an independent voltage source and potential reference. These are project definitions with no experimental fit.

- The resistor obeys V₁ − V₂ = I R with current positive from terminal 1 to 2. R is finite and strictly positive in ohms. This definition excludes a short, an open circuit, negative resistance, temperature dependence and parasitics.
- The independent source fixes V(+) − V(−) to its signed DC value in volts. Positive source current enters the positive terminal. The ideal source imposes no current limit or series resistance.
- Ground denotes a potential reference of 0 V. The grid origin and layer height do not establish a ground connection.

The library checks required values, units and pin order. Model-to-solver verification remains a later milestone.
