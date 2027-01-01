# PieSPICE 3D implementation roadmap

Each number is a separately authorized step. Follow [progress](PROGRESS.md) for completion status. Verify the software during development and reserve full paper reproductions for the evaluation phase.

## Phase 1. Project foundation

1. Inspect the development environment.
2. Decide the software architecture.
3. Install and verify development tools.
4. Set up Git, GitHub, licensing and repository structure.
5. Configure automated tests, code quality checks and CI failure reporting.
6. Review interface layout, menus, toolbars and workspace design.

## Phase 2. 3D workspace

7. Create the application shell.
8. Add the coordinate system and 3D grid.
9. Add camera rotation, zoom, pan and standard views.
10. Create, delete, rename, hide and isolate layers.
11. Support a planar editing view.
12. Select, move, rotate and delete objects.

## Phase 3. Circuit design

The long-term library goal is broad coverage of general circuit design and memory research. Keep categories searchable as the catalog grows. Distinguish preview, placement and simulation support for each family. See the [library expansion plan](models/README.md#library-expansion-plan).

13. Define the circuit data model and stable identifiers.
14. Establish the component library.
15. Place and edit resistors.
16. Add voltage sources and ground.
17. Wire components within a layer.
18. Connect layers with vias.
19. Detect electrical connectivity and junctions.
20. Report wiring and circuit errors.
21. Support undo and redo.
22. Save and load complete projects.

## Phase 4. Simulation integration and v0.1

23. Integrate the ngspice executable.
24. Generate netlists from explicit connections.
25. Compute DC operating points.
26. Parse results and map them to stable IDs.
27. Inspect voltage and current probes.
28. Handle failed simulations and convergence errors.
29. Verify the two-layer divider and an edited connection.
30. Verify the same circuit in one layer.

## Phase 5. General circuit features and v0.2

31. Add capacitors and inductors.
32. Add current and controlled sources.
33. Support diodes and transistor models.
34. Run DC sweeps.
35. Run transient analysis.
36. Run AC analysis.
37. Display interactive waveforms.
38. Sweep parameters.
39. Import and export supported SPICE models.
40. Show voltage and current heatmaps in 3D.

## Phase 6. Memory arrays and v0.3

41. Define the memory model interface.
42. Add fixed high- and low-resistance cells.
43. Generate editable crossbars.
44. Stack horizontal arrays.
45. Support shared electrodes.
46. Add vertical pillars and plane contacts.
47. Model horizontal and vertical wire resistance.
48. Model interlayer parasitic capacitance.
49. Integrate one open memristor compact model.
50. Initialize and program memory states.
51. Support 1R, 1S1R and 1T1R in separately reviewed increments.
52. Configure read and write operations.

## Phase 7. Research tools and v0.4

53. Support V/2, V/3 and custom biasing.
54. Analyze sneak-path currents.
55. Visualize verified current paths.
56. Calculate read margins.
57. Analyze power and energy.
58. Model device and cycle variability.
59. Run Monte Carlo experiments.
60. Automate experiments and export data.

## Phase 8. Scientific evaluation and v0.9

61. Freeze a formal validation protocol.
62. Verify analytical reference circuits.
63. Compare independently constructed equivalent circuits.
64. Reproduce the first published 3D crossbar study.
65. Reproduce a vertical RRAM study.
66. Reproduce an independent third study if data permit.
67. Compare predictions with held-out measurements.
68. Analyze numerical stability and uncertainty.
69. Obtain an independent rerun.
70. Report validation results and limitations.

## Phase 9. Release preparation and v1.0

71. Profile and optimize memory and solver performance.
72. Review usability and accessibility.
73. Package for supported platforms.
74. Complete user documentation.
75. Prepare tutorials and sample circuits.
76. Create the project website.
77. Finalize public contribution and bug-reporting processes.
78. Run external beta testing.
79. Resolve release blockers.
80. Publish the approved open-source release.
