"""Check the installed solver with independent analytical references."""

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest


@pytest.mark.parametrize(
    ("lower_ohms", "midpoint_v", "source_a"),
    [(10_000, 0.1, -10e-6), (30_000, 0.15, -5e-6)],
    ids=["equal-resistors", "unequal-resistors"],
)
def test_divider(tmp_path: Path, lower_ohms: int, midpoint_v: float, source_a: float):
    command = os.environ.get("NGSPICE") or ("ngspice_con" if os.name == "nt" else "ngspice")
    solver = shutil.which(command)
    assert solver, f"Missing {command}. Install ngspice or set NGSPICE to its console binary."

    circuit = tmp_path / "divider.cir"
    circuit.write_text(
        f"""* Fixed DC divider for the development environment
V1 supply 0 0.2
R1 supply midpoint 10000
R2 midpoint 0 {lower_ohms}
.op
.end
""",
        encoding="ascii",
    )
    run = subprocess.run(
        [solver, "-n", "-b", circuit.name],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        errors="replace",
        timeout=20,
    )
    output = run.stdout + "\n" + run.stderr
    assert run.returncode == 0, output
    assert not re.search(r"(?im)^\s*(?:fatal|error|warning)\b", output), output

    # SPICE reports current entering the source's positive terminal.
    for name, expected in (("midpoint", midpoint_v), ("v1#branch", source_a)):
        values = [
            row[1]
            for line in output.splitlines()
            if len(row := line.split()) == 2 and row[0].lower() == name
        ]
        assert len(values) == 1, f"Expected one value for {name}.\n{output}"
        assert float(values[0]) == pytest.approx(expected, rel=1e-6, abs=1e-12), name


def test_ngspice_lists_generated_stack_without_analysis(tmp_path: Path):
    import json

    from core.circuit import Circuit
    from core.netlist import generate_netlist
    from core.ngspice import find_solver

    path = Path(__file__).parents[1] / "examples" / "two-layer-divider.piespice.json"
    model = Circuit.from_json(json.dumps(json.loads(path.read_bytes())["circuit"]))
    deck = tmp_path / "stack.cir"
    deck.write_bytes(generate_netlist(model).text.encode("ascii"))
    # Source the unmodified export from a separate batch harness. Interactive
    # ngspice 42 tries to open a display even for a text listing on headless Linux.
    run = subprocess.run(
        [find_solver(), "-n", "-b"],
        input=b"* Listing\n.control\nsource stack.cir\nlisting logical\nquit\n.endc\n.end\n",
        cwd=tmp_path,
        capture_output=True,
        timeout=15,
        check=True,
    )
    listing = run.stdout.decode(errors="replace").lower()
    assert not re.search(rb"(?im)^\s*(?:fatal|error)\b", run.stdout + run.stderr)
    rows = re.findall(r"(?m)^\s*\d+\s*:\s*([rv][^\r\n]+)", listing)
    assert [" ".join(row.split()) for row in rows] == [
        "r1 n1 n2 10000",
        "r2 n2 0 30000",
        "v1 n1 0 dc 0.2",
    ]
