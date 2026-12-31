# Architecture decisions

The planned application runs locally. The editor uses TypeScript, Three.js and Vite. Python manages the circuit model and ngspice jobs. GitHub is for development and distribution. It is not a runtime dependency.

## Data flow

1. The editor places devices, terminals, conductors and vias with stable identifiers. Spatial position alone never defines an electrical connection.
2. The circuit model records named nets, explicit connections, device orientation, layers and SI quantities in versioned project data.
3. The Python service accepts structured project data on loopback, validates it and produces a reviewed subset of SPICE statements. Run ngspice in an isolated job directory with explicit arguments, logs and a timeout.
4. Match signed results to component IDs and the circuit revision. Reject missing outputs and mark results stale after electrical changes. Planar and 3D views share the same data.

## Proposed locations

| Directory | Responsibility |
| --- | --- |
| editor/ | 3D interface and planar editing |
| core/ | Circuit model, project storage and solver adapter |
| models/ | Device definitions with provenance and supported ranges |
| examples/ | Reproducible, redistributable sample circuits |
| tests/ | Automated verification and regression cases |
| docs/ | Developer and user guides |

The first electrical model uses explicit resistor values. The diagram does not infer fields, parasitics or temperature from geometry.
