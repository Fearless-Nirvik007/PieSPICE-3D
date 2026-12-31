# Known limitations

- The offline application shell has no circuit editor, solver integration or validated results. Disabled commands indicate future features.
- Local layout preferences depend on browser storage. Moving the file, switching browsers or restricting local storage may reset them. Narrow displays stack secondary panels and can require scrolling.
- The CI job targets Ubuntu. Testing on one Windows workstation and a hosted runner cannot establish support for every operating system or graphics driver.
- Browser checks need an installed Chrome or Edge. Playwright browser binaries are not included. The hosted workflow requests software WebGL, which does not measure hardware performance.
- Python dependencies are pinned for the initial environment. Additional platforms may require separate dependency checks.
