"""Local console adapter and two fixed installation checks, independent of the editor."""

import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

from .solver_errors import SolverError, check_process

RUNS = Path(__file__).resolve().parents[1] / "runs"
TIMEOUT = 20
VERSION_ARGS = ("-n", "--version")
BATCH_ARGS = ("-n", "-b", "input.cir")


def find_solver() -> Path:
    command = os.environ.get("NGSPICE") or ("ngspice_con" if os.name == "nt" else "ngspice")
    path = shutil.which(command)
    if not path or (os.name == "nt" and Path(path).suffix.lower() != ".exe"):
        raise SolverError(
            "Cannot find the ngspice console executable. Install it or set NGSPICE "
            "to its full path and restart PieSPICE 3D.",
            "missing_solver",
        )
    return Path(path).resolve()


def _execute(solver: Path, args: tuple[str, ...], folder: Path, timeout: float) -> str:
    """Run one trusted command. Keep both byte streams even after a timeout."""
    metadata = {
        "executable": solver.name,
        "arguments": args,
        "started_utc": datetime.now(UTC).isoformat(),
        "timeout_s": timeout,
        "exit_code": None,
        "status": "launch_failed",
    }
    started = time.monotonic()
    out = folder / "stdout.log"
    err = folder / "stderr.log"
    with out.open("xb") as stdout, err.open("xb") as stderr:
        try:
            process = subprocess.run(
                [str(solver), *args],
                cwd=folder,
                stdin=subprocess.DEVNULL,
                stdout=stdout,
                stderr=stderr,
                timeout=timeout,
                env={
                    **os.environ,
                    "LC_ALL": "C",
                    "TMP": str(folder),
                    "TEMP": str(folder),
                    "TMPDIR": str(folder),
                },
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
                check=False,
            )
            metadata.update(exit_code=process.returncode, status="exited")
        except subprocess.TimeoutExpired as exc:
            metadata["status"] = "timeout"
            advice = (
                "Check the NGSPICE setting and run the console version check."
                if args == VERSION_ARGS
                else "Check the logs and try a smaller circuit to isolate the problem."
            )
            raise SolverError(
                f"ngspice timed out after {timeout:g} seconds. {advice}", "timeout"
            ) from exc
        except OSError as exc:
            raise SolverError(
                "Could not start ngspice. Check its path and permissions.", "launch_failed"
            ) from exc
        finally:
            metadata["elapsed_s"] = time.monotonic() - started
            (folder / "process.json").write_text(
                json.dumps(metadata, indent=2), encoding="utf8"
            )

    output = "\n".join(f.read_text(encoding="utf8", errors="replace") for f in (out, err))
    check_process(output, process.returncode)
    return output


def solver_version(solver: Path, folder: Path) -> str:
    banner = _execute(solver, VERSION_ARGS, folder, 5)
    match = re.search(r"(?i)\bngspice[- ](\d[\w.-]*)", banner)
    if not match:
        raise SolverError(
            "Unrecognized ngspice version. Check the NGSPICE setting.", "invalid_version"
        )
    return match[1]


def run_batch(
    solver: Path,
    deck: str,
    folder: Path,
    *,
    timeout: float = TIMEOUT,
    save_op: bool = False,
    transient: bool = False,
    ac: bool = False,
) -> str:
    """Run a trusted, internally prepared deck in a new directory. No user files or commands."""
    if not math.isfinite(timeout) or timeout <= 0:
        raise ValueError("Expected a positive finite timeout")
    folder = folder.resolve()
    folder.mkdir()
    (folder / "input.cir").write_bytes(deck.encode("ascii"))
    raw = "ac.raw" if ac else "tran.raw" if transient else "op.raw"
    args = ("-n", "-b", "-r", raw, "input.cir") if save_op or transient or ac else BATCH_ARGS
    return _execute(solver, args, folder, timeout)


def _reference_value(output: str, name: str, expected: float) -> float:
    # This check knows only the two rows of the fixed divider report.
    values = [
        row[1]
        for line in output.splitlines()
        if len(row := line.split()) == 2 and row[0].lower() == name
    ]
    if len(values) != 1:
        raise SolverError(f"Expected exactly one reading for {name}.")
    try:
        value = float(values[0])
    except ValueError as exc:
        raise SolverError(f"Invalid reading for {name}.") from exc
    if not math.isclose(value, expected, rel_tol=1e-6, abs_tol=1e-12):
        raise SolverError(f"The reading for {name} differs from the analytical reference.")
    return value


def check_installation(root: Path = RUNS) -> dict:
    """Retain one independent report per request. A failed check never reuses old output."""
    root.mkdir(parents=True, exist_ok=True)
    job = Path(tempfile.mkdtemp(dir=root, prefix="ngspice-")).resolve()
    cases = []
    report = {"passed": False, "job": job.name, "version": None, "cases": cases}
    stage = "discovery"
    try:
        solver = find_solver()
        stage = "version"
        report["version"] = solver_version(solver, job)
        for label, lower, volts, amps in (
            ("equal", 10000, 0.1, -10e-6),
            ("unequal", 30000, 0.15, -5e-6),
        ):
            stage = label
            deck = (
                "* PieSPICE 3D installation check\n"
                "V1 supply 0 0.2\n"
                "R1 supply midpoint 10000\n"
                f"R2 midpoint 0 {lower}\n"
                ".op\n.end\n"
            )
            output = run_batch(solver, deck, job / label)
            cases.append(
                {
                    "case": label,
                    "lower_ohm": lower,
                    "midpoint_v": _reference_value(output, "midpoint", volts),
                    "source_a": _reference_value(output, "v1#branch", amps),
                }
            )
    except SolverError as exc:
        report.update(message=str(exc), failure=exc.failure(stage))
    else:
        report.update(passed=True, message="Both reference circuits passed.")
    (job / "report.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    return report


if __name__ == "__main__":
    try:
        result = check_installation()
    except OSError as exc:
        raise SystemExit("Cannot create solver records. Check the runs folder.") from exc
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["passed"] else 1)
