# Known limitations

- Layers reset on reload. Project files and undo are future steps. Each session starts with one layer.
- Inspection targets only the active plane and pauses when it is edge-on. Near edge-on angles can make individual grid points difficult to distinguish. Choose 2D layer to inspect a single plane. Labels can be omitted to avoid overlap.
- Camera navigation is session-only. Extreme zoom or pan can move the grid out of view. Fit restores the frame at the current angle.
- The offline workspace has no circuit editing, solver integration or validated results. Disabled commands indicate future features.
- Local layout preferences depend on browser storage. Moving the file, switching browsers or restricting local storage may reset them. Narrow displays stack secondary panels and can require scrolling.
- The CI job targets Ubuntu. Testing on one Windows workstation and a hosted runner cannot establish support for every operating system or graphics driver.
- Browser checks need an installed Chrome or Edge. Playwright browser binaries are not included. The hosted workflow requests software WebGL, which does not measure hardware performance.
- Python dependencies are pinned for the initial environment. Additional platforms may require separate dependency checks.
