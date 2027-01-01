# Known limitations

- Placement covers resistors, independent DC voltage sources and ground. Pins, polarity signs and labels can overlap at low zoom or shallow viewing angles. Use 2D to inspect them. Coincident points alone create no connection.
- Save downloads a local copy. The browser may rename, block or cancel it. The editor marks changes relative to a download request and cannot confirm a write to disk. Verify your file before closing. There is no autosave or direct overwrite.
- Version 1 accepts UTF-8 project files up to 10 MiB. Only the current built-in device kinds and drawing schema are supported. Large-array performance remains unmeasured. Reload starts a blank drawing. Opening a project resets the 100-edit history.
- Markers and their labels can overlap at low magnification or shallow angles. Choose a marker in the inspector or zoom in. An arrow pointing along the viewing ray appears as a square inside the marker.
- Inspection targets only the active plane and pauses when it is edge-on. Near edge-on angles can make individual grid points difficult to distinguish. Choose 2D layer to inspect a single plane. Labels can be omitted to avoid overlap.
- Camera navigation is session-only. Extreme zoom or pan can move the grid out of view. Fit restores the frame at the current angle.
- Wires join pins on a single layer. Routes can overlap parts or other wires. Use bends to avoid obstacles and the Objects list to distinguish overlapping wires. Redraw a wire to change a finished route. Insert a junction explicitly to connect crossing wires. Removing that junction deletes its attached sections.
- Undo and redo discard unfinished previews. They can reveal the affected layer and refit the 3D stack. Camera movements, visibility preferences and trace selection have no separate history. Large-array history performance remains unmeasured.
- The checks cover the current ideal DC library. A swapped connection, reversed polarity, unintended ground or incorrect value may still pass. The report identifies one entry point per floating group and one closing source per independent loop. It cannot establish the intended behavior, convergence or physical accuracy.
- Net numbers are temporary inspector labels. Every isolated endpoint counts as a net. Connectivity tracing assumes ideal wires and vias, with all built-in grounds sharing node 0. It cannot establish electrical correctness.
- Via pads are explicit. Only visible contacts are drawn. A via can appear as a single pad in an isolated or planar view. Select it to inspect all contact layers. The editor blocks overlapping vertical spans at the same XY and requires a free object center at every landing. These are schematic placement rules.
- The offline workspace has no solver integration or validated results. Disabled commands indicate future features.
- Local layout preferences depend on browser storage. Moving the file, switching browsers or restricting local storage may reset them. Narrow displays stack secondary panels and can require scrolling.
- The CI job targets Ubuntu. Testing on one Windows workstation and a hosted runner cannot establish support for every operating system or graphics driver.
- Browser checks need an installed Chrome or Edge. Playwright browser binaries are not included. The hosted workflow requests software WebGL, which does not measure hardware performance.
- Python dependencies are pinned for the initial environment. Additional platforms may require separate dependency checks.
