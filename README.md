# PieSPICE 3D

A research project for building and simulating electrical circuits across multiple layers. The first planned workflow is a two-layer voltage divider with a vertical connection. The same editor will support single-layer circuits. Memory crossbars are the first specialized application.

**Status — development checks are available.** These exercise the tools with small fixtures. The editor, application integration and scientific validation are future milestones.

## Development setup

Start in the repository root. The initial Windows checks used Python 3.12, Node.js 26, npm 11 and ngspice 47. Use a Windows terminal with Python, Node.js, Git and ngspice on PATH.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pip check
npm.cmd ci --ignore-scripts
npm.cmd ls --depth=0
ngspice_con.exe --version
$env:Path = (Resolve-Path .venv\Scripts).Path + ";" + $env:Path
npm.cmd run check
```

The browser check uses an installed copy of Chrome or Edge. See [Testing](TESTING.md) for browser selection, Linux instructions and troubleshooting. Installing dependencies requires registry access or a populated cache. The npm package is marked private to prevent accidental registry publication.

## Project map

- [Workspace design](docs/workspace-design.md) and [interactive design preview](docs/workspace-review.html) (open locally in a browser)
- [Roadmap](ROADMAP.md) and [current progress](PROGRESS.md)
- [Architecture](ARCHITECTURE.md) and [electrical conventions](PHYSICS.md)
- [Testing](TESTING.md) and [validation requirements](VALIDATION.md)
- [Known issues](KNOWN_ISSUES.md) and [change history](CHANGELOG.md)
- [Contribution guide](CONTRIBUTING.md) and [project license](LICENSE)

Keep real measurement data and credentials outside the repository. Examples must have a documented source, expected values and redistribution permission.
