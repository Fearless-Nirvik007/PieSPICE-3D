# Known limitations

- The editor and Python core share a read-only component catalog. The core checks built-in terminal order, SI units and value domains. Component placement, connectivity analysis and electrical validation are pending. Circuit JSON alone cannot restore an editor session.

- Layers and non-electrical markers reset on reload. Project files and undo are future steps. Each session starts with one layer.
- Markers and their labels can overlap at low magnification or shallow angles. Choose a marker in the inspector or zoom in. An arrow pointing along the viewing ray appears as a square inside the marker.
- Inspection targets only the active plane and pauses when it is edge-on. Near edge-on angles can make individual grid points difficult to distinguish. Choose 2D layer to inspect a single plane. Labels can be omitted to avoid overlap.
- Camera navigation is session-only. Extreme zoom or pan can move the grid out of view. Fit restores the frame at the current angle.
- The offline workspace has no circuit editing, solver integration or validated results. Disabled commands indicate future features.
- Local layout preferences depend on browser storage. Moving the file, switching browsers or restricting local storage may reset them. Narrow displays stack secondary panels and can require scrolling.
- The CI job targets Ubuntu. Testing on one Windows workstation and a hosted runner cannot establish support for every operating system or graphics driver.
- Browser checks need an installed Chrome or Edge. Playwright browser binaries are not included. The hosted workflow requests software WebGL, which does not measure hardware performance.
- Python dependencies are pinned for the initial environment. Additional platforms may require separate dependency checks.
