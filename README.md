# 3D Circuit Simulator

A research project for building and simulating electrical circuits across multiple layers. The first planned workflow is a two-layer voltage divider with a vertical connection. The same editor will support single-layer circuits. Memory crossbars are the first specialized application.

**Status — development environment and repository only.** The interactive editor, simulator integration and scientific validation are future milestones. There is no runnable application yet.

## Development setup

Start in the repository root. The initial Windows checks used Python 3.12, Node.js 26, npm 11 and ngspice 47. Use a Windows terminal with Python, Node.js, Git and ngspice on PATH.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pip check
npm.cmd ci --ignore-scripts
npm.cmd ls --depth=0
ngspice_con.exe --version
```

The npm package is marked private to prevent accidental publication to the npm registry. The project intends to support offline use. Dependency setup requires registry access or a populated cache.

## Project map

- [Roadmap](ROADMAP.md) and [current progress](PROGRESS.md)
- [Architecture](ARCHITECTURE.md) and [electrical conventions](PHYSICS.md)
- [Testing](TESTING.md) and [validation requirements](VALIDATION.md)
- [Known issues](KNOWN_ISSUES.md) and [change history](CHANGELOG.md)
- [Contribution guide](CONTRIBUTING.md) and [project license](LICENSE)

Keep real measurement data and credentials outside the repository. Examples must have a documented source, expected values and redistribution permission.
