# Known limitations

- This repository is at the tooling stage. No editor, solver integration or scientific validation is complete.
- The CI job targets Ubuntu. Testing on one Windows workstation and a hosted runner cannot establish support for every operating system or graphics driver.
- Browser checks need an installed Chrome or Edge. Playwright browser binaries are not included. The hosted workflow requests software WebGL, which does not measure hardware performance.
- Python dependencies are pinned for the initial environment. Additional platforms may require separate dependency checks.
