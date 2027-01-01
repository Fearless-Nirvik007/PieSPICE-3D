# PieSPICE 3D

A research project for building and simulating electrical circuits across multiple layers. The first planned workflow is a two-layer voltage divider with a vertical connection. The same editor will support single-layer circuits. Memory crossbars are the first specialized application.

**Status — offline editing, undo and wiring checks in 3D and 2D.** Use **Place** to add resistors, independent DC voltage sources or ground. Enter explicit values such as `4.7k` for resistance or `200 mV` for voltage. Select a part and press **E** to edit it. Choose **Wire** or press **L** on the grid and pick two pins on the active layer. With two or more layers, choose **Via** or press **B**, select contact layers and place the via. Wire each contact on its layer. Press **J** to insert a junction. Choose **Circuit → Trace net** or press **T** to inspect a connection across the stack. Choose **Check** to [inspect errors and warnings](docs/workspace.md#check-connections) across all layers. Use **Ctrl+Z** to undo and **Ctrl+Y** to redo [up to 100 edits](docs/workspace.md#undo-and-redo). Reloading clears the drawing and history. Project files, simulation and scientific validation are future milestones.

The [Python circuit model](core/README.md) now supports versioned circuit records, stable object IDs and explicit connections. It runs independently of the editor.

## Open the workspace

With Node.js and npm available, run `npm ci --ignore-scripts` once from the project root and then `npm run build`. On Windows, use `npm.cmd`. Open **dist/PieSPICE-3D.html** in Chrome or Edge. This file works offline by itself. See the [workspace guide](docs/workspace.md) for keyboard controls and the planned simulation workflow.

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

- [Application guide](docs/workspace.md) and [earlier design proposal](docs/workspace-design.md)
- [Roadmap](ROADMAP.md) and [current progress](PROGRESS.md)
- [Architecture](ARCHITECTURE.md) and [electrical conventions](PHYSICS.md)
- [Testing](TESTING.md) and [validation requirements](VALIDATION.md)
- [Known issues](KNOWN_ISSUES.md) and [change history](CHANGELOG.md)
- [Contribution guide](CONTRIBUTING.md) and [project license](LICENSE)

Keep real measurement data and credentials outside the repository. Examples must have a documented source, expected values and redistribution permission.
