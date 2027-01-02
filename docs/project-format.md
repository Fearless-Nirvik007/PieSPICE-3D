# PieSPICE 3D project format 1

A `.piespice.json` file contains one UTF-8 JSON object, up to 10 MiB. Use the [two-layer divider](../examples/two-layer-divider.piespice.json) as an example. The file contains no executable scripts or external file dependencies. The editor reads only the current version. Unknown fields, missing required fields, duplicate JSON keys and unsupported versions are rejected.

| Field | Meaning |
| --- | --- |
| `format`, `version`, `name` | The literal string `PieSPICE 3D`, integer 1 and the project name used for download copies. |
| `circuit` | [Circuit schema 1](../core/README.md) with UUIDv4 identities, ordered pins, SI parameters, explicit connections and all layers. Named nets are reserved and must be empty in this editor. |
| `drawing.order` | Component and standalone junction IDs plus marker labels in editor order. |
| `drawing.markers` | Direction markers with a label, layer ID, XY and quarter-turn orientation. |
| `drawing.junctions`, `drawing.vias` | Display labels by ID. A via owns its listed junction IDs in ascending height order. Standalone junctions have their own labels. |
| `drawing.routes` | One record per wire in circuit order. Each has a wire ID, name, bends and final leg direction. Each bend holds a grid point and the horizontal-first flag for that leg. |
| `drawing.next` | Next available display numbers for markers, junctions, wires and vias. Gaps are allowed. |
| `stack` | Layer IDs, numbers and hidden flags in circuit order, active layer UUID, isolation flag and next layer number. |
| `view` | Grid visibility, planar mode, spatial preset, and separate spatial and planar cameras with orientation, framing, zoom and pan. |

The editor checks references by UUID. Overlapping lines or coincident XY positions cannot create a connection on import. Routes stay on their wire’s layer. Grid coordinates are integers from −10 through 10 in XY. Layer heights are nonnegative multiples of five in ascending order. All distances are schematic. See [electrical conventions](../PHYSICS.md).

## Semiconductor models

Schema 1 stores [semiconductor parameters](../models/README.md#built-in-library) by name and exact SI unit on each device. Ordered pin IDs survive parameter edits. Each MOSFET has four distinct pins, even when S and B are wired to the same node. Generated model names and SPICE statements stay out of the file.

## Controlled sources

An E or G source stores four ordered pin UUIDs for `+`, `-`, `C+` and `C-`. An F or H source stores the two output pins and an optional `control_id`. When present it must identify an independent voltage source in the same circuit, including on another layer. The editor clears the link on deletion. An incomplete drawing can be saved without the field and repaired using Edit. Export and simulation require a valid link. Explicit nulls, arbitrary reference strings and links on other device types are rejected.

Existing records keep their original fields. A change of controlling source changes the circuit revision. Older builds cannot open files containing the new kinds.

## Inspect the example in Python

From the repository root, use the existing Python circuit model to inspect the embedded snapshot.

```python
import json
from pathlib import Path

from core.circuit import Circuit
from core.diagnostics import check_circuit

path = Path("examples/two-layer-divider.piespice.json")
project = json.loads(path.read_text(encoding="utf-8"))
circuit = Circuit.from_json(json.dumps(project["circuit"]))
print(circuit.revision)
print(check_circuit(circuit))
```

This example assumes a known project exported by the editor. The Python check covers the embedded electrical records. Open the file in PieSPICE 3D to check the complete project, including drawing and view data. The circuit revision excludes camera, route geometry, markers, history and file name. Equal revisions alone cannot establish identical drawings or physical accuracy.
