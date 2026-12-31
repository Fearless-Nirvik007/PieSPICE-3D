# PieSPICE 3D working agreement

Use **PieSPICE 3D** for the software name, **PieSPICE-3D** for the repository, and **piespice-3d** for package identifiers. Preserve capitalization and the space in the display name.

- Read ROADMAP.md, PROGRESS.md, ARCHITECTURE.md and the current Git status before each change. Follow the user's most recent instructions.
- Work on the single requested step. Identify its acceptance checks first. Split large changes into smaller, reviewable tasks. Preserve unrelated changes.
- Keep the 3D editor primary. Single-layer circuits use the same model. Keep UI, circuit connectivity, solver execution and result interpretation separate.
- Use local free tools. The designated development assistant is ChatGPT Astra 6.3. The application must run without an AI service.
- Record physical assumptions, units, equations and sources in PHYSICS.md. Never invent measured values or label an illustrative model as validated.
- Keep dependencies, build outputs, simulation data and caches on the project drive where practical. Never hard-code machine-specific paths in portable source.
- Follow TESTING.md. Log failures and uncertainty explicitly. Update progress, changelog and affected documentation before a local Git checkpoint. Keep credentials, private measurements and machine identifiers out of commits.
- Stop after the requested step. Obtain appropriate authorization for external publication, releases and destructive changes.
