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

## Workspace coordinates

The editor uses right-handed schematic coordinates. X and Y span the horizontal plane and +Z points up. The origin is a spatial reference, independent of electrical ground. Three.js projects reference geometry through an orthographic camera. An SVG overlay draws the projected lines and labels in CSS pixels. Ray intersections with Z = 0 use the same camera and viewport. No screen-space measurement creates a connection or sets a device parameter.

### Camera navigation

The orthographic camera orbits the origin. Azimuth is measured from −Y toward +X. Elevation spans −90° to +90°. An explicit rotation defines the camera basis at both poles. The last fitted orientation sets the reference scale until Fit or a preset change. Pan offsets and zoom anchors use fractions of the viewport relative to its center. Rotation, zoom and pan change only the projection. Edge-on views suppress ambiguous XY pointer hits.

## Planned simulation controls

The graphical analysis settings and supported text directives will share one checked simulation specification. Preserve the exact input and solver diagnostics with each run. The [compatibility goal](docs/workspace.md#compatibility-goal) calls for independent checks by dialect and analysis, including regression checks for plots.
