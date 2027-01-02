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

The solver uses the selected built-in device equations and Kirchhoff’s current law with constant sources. Ground is fixed at zero volts. The local runner requests one real `.op` sample and reports each non-ground device voltage in volts and each reported current in amperes. No individual wire or via current is inferred.

For the [example](examples/two-layer-divider.piespice.json), V(N2) = V1 × 30 000 / 40 000 and I(V1) = −V1 / 40 000. For V1 = 0.2 V, expect 0.15 V and −5 µA. For V1 = −0.4 V, expect −0.3 V and +10 µA. Zero excitation gives zero for both. A separate single-plane case drives a 3 kΩ resistor between +2 V and −1 V. Ohm’s law gives 1 mA from the higher to the lower potential. With the lower source positive terminal grounded, both sources have −1 mA entering their positive terminals.

The [DC tests](tests/test_operating_point.py) compare these small analytical cases with relative tolerance 10⁻¹⁰ and absolute tolerance 10⁻¹⁵ in the corresponding SI unit. The tolerances allow rounding in a double-precision solve and ASCII output. They establish no accuracy bound for other circuits, parasitics, materials or measurements.

## Parameter sweeps

Each case is a fresh solution with one independent change to the nominal values in the [built-in catalog](models/components.json). The target keeps its SI unit and physical sign convention. No device state carries over between runs. A DC voltage or current setting on an AC source changes its bias only. The small-signal amplitude remains a separate setting. See the [AC](#ac-response), [transient](#transient-response) and [DC](#dc-operating-point) assumptions for the underlying analyses.

For a linear sweep use `pᵢ = first + i × increment`, from index 0 through `(last − first) / increment` inclusive. After SI conversion the planner represents each number's shortest decimal form in a common integer scale, checks divisibility and converts each resulting value back to a finite solver input. Lists use the supplied order. Require 2–32 strictly monotone values and the model's allowed domain. Zero is valid for signed fields. Nonzero numeric inputs must have magnitude from 1e−30 to 2⁵³ − 1. The sweep budget is 600,000 weighted entries across cases. Count devices, terminals, wires, junctions and vias per sample, doubled for complex AC. Adaptive transient runs also stop if total samples exceed four times the single-run [transient limit](#transient-response).

For the [divider](#two-layer-divider-and-bypass) with load R2, `Vout = 0.2 R2 / (10,000 + R2)` V and `I(V1) = −0.2 / (10,000 + R2)` A, with resistances in Ω. For the [RC circuit](#ac-response), capacitor voltage gain is `−10 log10(1 + (2πfRC)²)` dB. The [NMOS example](#semiconductor-dc-models) uses fixed geometry and bias, so doubling KP doubles the ideal channel current. These relationships check parameter substitution. They do not establish measured-device accuracy.

## Heatmap quantities

The map reuses [checked device readings](#device-reading-conventions) and [probe conventions](#dc-probe-interpretation). A conductor has potential V(node) − V(0) in volts. Each [ideal via](#ideal-vias) and all its contacts share one electrical node. An absent voltage result is distinct from a solved zero. The current map uses the signed device current in amperes, including anode, collector and drain conventions for semiconductors. No per-segment current, current density, dissipation, temperature or electric field is inferred from color or geometry.

For each quantity separately, let P = max |x| over all checked samples and parameter cases, including hidden layers. Use x/P on [−1, 1] for DC and transient values. For [AC](#ac-response), x = hypot(real, imaginary) and x/P lies in [0, 1]. At P = 0 use a uniform zero color without division. Piecewise linear color interpolation uses half-scale stops. Display rounding never changes the scale, solver value or sign.

In the [semiconductor example](#semiconductor-dc-models), the positive supply feeds the NMOS drain and the NPN collector across two layers. For M1.KP = 200 µA/V² the expected currents are about +250 µA and +11.872 µA. Kirchhoff’s current law gives I(V1) ≈ −261.872 µA. The [map checks](TESTING.md#heatmap-checks) distinguish this full-scale supply reading from the smaller drain current.

## Waveform readings

Use the checked SI values and sign conventions of each analysis below. Time is in s, DC bias in V or A and frequency in Hz. Plot the sample position `(s(x) − s(first)) / (s(last) − s(first))`, with `s(x) = x` for linear axes and `s(x) = log(x)` for logarithmic frequency axes. A single sample sits at the center. A device voltage is the terminal difference used in Devices. Node voltages are relative to ground. The [AC gain definition](#ac-response) applies to either voltage with the same drive.

The reference measurement is `Δq = q(cursor) − q(reference)` in the selected unit, using the unrounded sample values. In dB the subtraction gives the difference of the two gains. Phase differences subtract the two principal angles in degrees without unwrapping. A missing or undefined operand leaves a gap. Lines between samples guide the eye only. There is no resampling, curve fitting or interpolation of measurements. The numerical sources are the checked solver samples described in [result mapping](ARCHITECTURE.md#results-and-circuit-identity).

## AC response

ngspice solves the DC bias at 27 °C with nominal temperature 27 °C, then linearizes the devices around that solution. One independent source has phasor `A exp(jφ)`, with positive magnitude A in V or A and angle φ converted from degrees to radians. Other independent sources contribute zero AC excitation. See the [ngspice manual, AC small-signal analysis and independent sources](https://ngspice.sourceforge.io/docs/ngspice-manual.pdf#page=329).

With frequency f in Hz, `ω = 2πf` in rad/s and `j² = −1`, ideal impedances in ohms are `R`, `1/(jωC)` and `jωL` for resistance in Ω, capacitance in F and inductance in H. From the series voltage divider, `Vc/Vin = 1/(1+jωRC)` and `Vl/Vin = jωL/(R+jωL)`. For 10 kΩ and 100 nF, `fc = 1/(2πRC) ≈ 159.155 Hz`. At cutoff the capacitor transfer is `0.5 − 0.5j`. A 1 V input at 0° gives 707.107 mV at −45° and 70.711 µA at +45°.

For complex x, display `|x|` and `atan2(Im x, Re x)` in degrees. At zero, phase is undefined. Voltage gain is `20 log10(|Vdevice| / |Vdrive|)` dB, with zero output shown as −∞. Currents enter the first terminal. Ideal zero-volt series sources measure capacitor, current-source, anode, collector and drain currents. Branch readings already include the physical sign for PMOS. Resistor and controlled-source calculations use the complex voltages or control currents.

For the illustrative diode with ideality factor 1, differentiating the ideal diode law gives `g = IS exp(VD/VT)/VT` in S. The small-signal current is `g Vac`. The bias test uses 0.6 V DC and 1 mV AC. Numerical agreement here checks the linearization only. Device bandwidth, parasitics and large-signal behavior need separate evidence.

Linear spacing includes the endpoints. ngspice 47 returned just the start for `lin 2` in local tests. PieSPICE 3D executes `lin 3`, checks the midpoint too and retains the two requested endpoints. For logarithmic grids expect `1 + floor(points × log_base(stop/start))` samples with base 10 or 2, allowing 1e−9 for rounding before the floor. Verify the native geometric progression or, for decade sweeps, a geometric fit to both limits. [ngspice 42](https://github.com/imr/ngspice/blob/ngspice-42/src/spicelib/analysis/acan.c#L82-L96) fits even a span below one decade. [ngspice 47](https://github.com/imr/ngspice/blob/ngspice-47/src/spicelib/analysis/acan.c#L77-L95) uses fixed steps for that span. For a decade sweep shorter than a single step, request the start frequency alone with `lin 1` to avoid a zero step count in version 42. Store the actual frequencies. Input count and returned samples are limited to 4,096 each. Twice the sample count times the total number of devices, terminals, wires, junctions and vias must be at most 150,000. Raw output is limited to 16 MiB.

## Transient response

The ngspice manual describes [transient analysis](https://ngspice.sourceforge.io/docs/ngspice-manual.pdf#page=337) and [pulse sources](https://ngspice.sourceforge.io/docs/ngspice-manual.pdf#page=96). The local `.tran` run starts with the DC operating point, using the pulse's initial value as the corresponding source bias. Times are seconds, source levels are volts or amperes, and rising and falling edges are linear. Other independent sources remain constant. The built-in ideal conductors have zero delay and no parasitics. Device parameters and sign conventions are shared with the DC analysis.

Current into capacitor pin 1 obeys i = C dv/dt. Inductor voltage across pins 1 and 2 obeys v = L di/dt. Read the capacitor's `@C[i]` and independent current source's `@I[current]` from ngspice at each sample, using the actual reference names. The inductor current comes from its branch vector. The voltage and current probes use those samples without interpolation or numerical differentiation.

The [two-layer example](examples/two-layer-rc-pulse.piespice.json) has R = 10 kΩ and C = 100 nF. The RL test replaces C with L = 10 H. Both have time constant τ = RC = L/R = 1 ms. For the capacitor let y = V(C1), and for the inductor let y = R I(L1), in volts. Kirchhoff’s voltage law gives τ dy/dt + y = u(t), with zero initial energy. The 1 V pulse starts at 1 ms, rises over h = 0.1 ms, holds for 3 ms and falls over h. The first period lasts beyond the 8 ms test.

- Let F(t) = 0 for t ≤ 0 and F(t) = t − τ(1 − exp(−t/τ)) otherwise. This is the response to a unit-slope ramp with time measured in seconds.
- Define E(t) = (F(t) − F(t − h))/h. The expected voltage is y(t) = 1 V × [E(t − 1 ms) − E(t − 4.1 ms)]. Evaluate at the recorded solver times, including transitions.
- For the repeated current pulse, the signed control current follows the piecewise linear drive. F1 contributes three times that current and H1 develops 4 kΩ times that current in the [controlled-source example](examples/controlled-sources.piespice.json).

The time step suggests an integration increment. The default maximum is the smaller of this setting and (stop − start)/50. An explicit maximum overrides it. Check the time bounds and maximum gaps with an allowance of 64 binary64 spacings at stop. Compare the drive with the piecewise linear pulse at every sample. Allow 10⁻⁹ of the largest absolute level plus the time allowance times maximum slope, and 16 binary64 epsilons times the largest absolute pin potential for a voltage difference.

Runs allow at most 4,096 saved samples, 256 pulse cycles and the same 150,000 total mapping budget as sweeps. A 16 MiB limit applies to reading the raw file. Nonzero SI inputs range from 10⁻³⁰ to 2⁵³ − 1 in magnitude. Each positive pulse duration must be at least 10⁻¹² of stop. Output size and integration accuracy depend on the actual solution. Check smaller steps before interpreting fast behavior. The [analytical checks](TESTING.md#transient-checks) establish selected ideal responses only.

## DC source sweeps

The [ngspice manual, section 11.3.2](https://ngspice.sourceforge.io/docs/ngspice-manual.pdf#page=330) describes `.dc` transfer analysis. PieSPICE varies one independent source in volts or amperes. For k = 0,…,N−1 the requested bias is xₖ = start + k × step, with N = 1 + (stop − start)/step. Keep the remaining source settings fixed. These are static solutions. No elapsed time, switching dynamics or capacitive charging is inferred. Nonlinear circuits may have multiple solutions and can depend on sweep direction.

For the two-layer divider, V(R2) = 0.75 x and I(V1) = −x / (40 kΩ) for x in volts. For the controlled-source example, sweeping I1 at x amperes gives I(F1) = 3x and V(H1) = (4 kΩ) x. Use the actual ngspice axis value for the current source at each point. The original circuit setting remains in the project.

- Require 2–1,001 points and an integer interval count to within 10⁻⁹. Nonzero settings must have magnitudes between 10⁻³⁰ and 2⁵³ − 1 in SI units. Cap the number of points times the total number of devices (including grounds), pins, wires, vias and junctions at 150,000 to bound result storage.
- Floating-point addition can give tiny residuals near zero. Preserve the returned axis. Check each coordinate and the requested endpoint against the linear grid within 4N times the spacing of binary64 values at the largest input magnitude. Reject grids where this allowance exceeds 10⁻⁴ of a step.
- The voltage across a source is a difference of two separately rounded pin voltages. Compare it to the solver bias within 16 × 2⁻⁵² times the largest absolute pin voltage or bias. Reject a run if this allowance reaches one quarter of a step. This is a numerical consistency check. It gives no estimate of physical measurement error.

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

The reported voltage is the potential of the first pin minus that of the second, except for transistors where the reference is the third pin. For a resistor these are pins 1 and 2. Ohm’s law gives I₁₂ = (V₁ − V₂) / R. The calculation uses unrounded solver readings in SI units. The example gives (0.2 − 0.15) / 10 000 = 5 µA for R1 and (0.15 − 0) / 30 000 = 5 µA for R2. Reversing a resistor’s terminal assignments reverses both signs.

For an independent voltage source the pins are + and −. Its reported branch current comes directly from ngspice. In the example the −5 µA source current balances the +5 µA resistor current at the supply node. Ground potential is a defined constant. No extra branch is created for a ground symbol. Small drops between nearly equal voltages can lose significant digits through subtraction, especially when converted to current through a small resistance. These calculated currents are model outputs and have no independent measurement status.

## Interpreting solver failures

An ideal resistive branch contributes a conductance of 1/R in siemens. If two conductances differ greatly, adding a small one to a much larger one can lose precision. Even a graph with a DC path to ground can produce a numerically singular system. The solver’s reported node is a diagnostic hint. It does not prove a particular connection is wrong.

The operating point uses the existing ngspice settings. PieSPICE 3D never inserts shunts or adjusts tolerances in response to a failed run. The adapter rejects recognized convergence diagnostics and solver warnings, including those followed by a fallback solution. This is a conservative acceptance rule for the current ideal model. It provides no error bound for accepted results.

## SPICE model interchange

The [ngspice device model syntax](https://nmg.gitlab.io/ngspice-manual/circuitdescription/modeldevicemodels.html) separates named models from device instances. PieSPICE accepts the [documented numeric subset](docs/workspace.md#accepted-model-cards). IS is in amperes, N and BF are dimensionless, VTO is in volts and KP is in A/V². W and L remain instance lengths in metres. Multipliers scale a literal by powers of ten before conversion to binary64. The solver uses the same model defaults and 27 °C conditions as manual entry. An unknown coefficient blocks import because omitting it could change the physical model.

At the example NMOS bias, changing KP from 100 to 200 µA/V² at fixed W/L = 10 and overdrive 0.5 V gives ID ≈ 200 × 10⁻⁶ × 10 × 0.5² / 2 A = 250 µA. The [interchange tests](TESTING.md#model-library-checks) check this prediction and the five reference operating points. File conversion provides no evidence about a fabricated device or accuracy at other biases.

## Semiconductor DC models

The [ngspice manual](https://ngspice.sourceforge.io/docs/ngspice-manual.pdf) describes junction diodes, bipolar junction transistors and MOSFETs in chapters 7–9. The [catalog](models/README.md#built-in-library) exposes a subset of the parameters. Each device gets its own generated `.model` card. MOS width and length are instance values. The local solver fixes TEMP and TNOM at 27 °C (300.15 K) for circuits containing these devices. Other parameters retain ngspice defaults. The exported circuit omits analysis settings. Match these temperatures when comparing external runs.

The following approximations check the [bias example](examples/semiconductor-bias.piespice.json). They do not replace the solver equations. Use the SI constants k = 1.380649 × 10⁻²³ J/K and q = 1.602176634 × 10⁻¹⁹ C, giving thermal voltage U = kT/q ≈ 25.865 mV.

- **Diode**. VAK = V(A) − V(K). For negligible series resistance and no breakdown, current into A is approximately IS × (exp(VAK/(N U)) − 1). At 0.6 V, IS = 10 fA and emission coefficient N = 1 give about 118.72 µA.
- **BJT**. VCE = V(C) − V(E). For the example in forward active operation with negligible reverse injection and Early effect, |IC| ≈ IS × (exp(|VBE|/U) − 1). The base current magnitude is approximately |IC|/BF. IS = 1 fA, |VBE| = 0.6 V and forward gain BF = 100 give about 11.87 µA into the NPN collector and −11.87 µA into the PNP collector.
- **MOSFET**. VDS = V(D) − V(S). For these enhancement-mode Level 1 devices with body tied to source, define overdrive v = |VGS| − |VTO|. At v > 0 and |VDS| ≥ v, neglecting channel-length modulation, |ID| ≈ KP (W/L) v² / 2. With |VGS| = |VDS| = 1 V, VTO = ±0.5 V, KP = 100 µA/V², W = 10 µm and L = 1 µm, current entering D is +125 µA for NMOS and −125 µA for PMOS.

Run saves `@D[id]`, `@Q[ic]` and `@M[id]` using each device reference. The SPICE table retains the solver signs. For the Level 1 PMOS, Devices and Probe negate the type-normalized drain reading to report current entering D. The [sensor checks](TESTING.md#semiconductor-checks) verify these conventions. Multi-terminal devices can exchange current at several pins. A single reported voltage and current pair is insufficient to determine total power.

The wiring checks treat junctions and channels as possible DC paths. An insulated gate controls the channel without carrying steady current. A bypassed diode raises a warning. Topology alone cannot establish conduction, convergence or uniqueness. Numerical conductances may dominate tiny off-state currents. No fitted process data, validated bias range, breakdown characterization or measured leakage is supplied.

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

Probing is a readout of the computed operating point. A voltage probe reports V(node) − V(0) in volts without loading the circuit. An ungrounded conductor omitted from the solve has no reported potential. A current probe reports the signed device current in amperes using the conventions above. It inserts no sense element. Wires, junctions and via pads share node potentials and have no separate branch-current vectors in this model.

## Circuit export conventions

The exporter writes device records in catalog pin order. R, C and L lines carry resistance in ohms, capacitance in farads and inductance in henries respectively. The exporter writes the SI number without a unit suffix. Independent sources use DC and a signed value in volts or amperes, positive terminal first. E and G list the two output nodes then the two sensing nodes. F and H list the output nodes then the controlling voltage source reference. All four end with their signed SI coefficient. All ground symbols share SPICE node `0`. Explicit ideal conductors collapse into a common node without adding tiny resistors, via elements or parasitic devices. The deck alone cannot recover individual ideal wire currents.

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

The library checks required values, units and pin order. The [regression checks](TESTING.md) cover selected DC and transient cases. Experimental validation remains pending.
