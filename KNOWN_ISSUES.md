# Known limitations

- Inspection is restricted to Z = 0. Pointer inspection pauses when that plane is edge-on. Near edge-on angles can make individual grid points difficult to distinguish. Use Top for a clear view. Some tick labels are hidden when space is limited.
- Camera navigation is session-only. Extreme zoom or pan can move the grid out of view. Fit restores the frame at the current angle.
- The offline workspace has no circuit editing, solver integration or validated results. Disabled commands indicate future features.
- Local layout preferences depend on browser storage. Moving the file, switching browsers or restricting local storage may reset them. Narrow displays stack secondary panels and can require scrolling.
- The CI job targets Ubuntu. Testing on one Windows workstation and a hosted runner cannot establish support for every operating system or graphics driver.
- Browser checks need an installed Chrome or Edge. Playwright browser binaries are not included. The hosted workflow requests software WebGL, which does not measure hardware performance.
- Python dependencies are pinned for the initial environment. Additional platforms may require separate dependency checks.
