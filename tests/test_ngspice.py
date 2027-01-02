"""Check the installed solver with independent analytical references."""

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest


def run_reference(tmp_path: Path, deck: str) -> str:
    """Exercise the console independently of the PieSPICE generator and raw parser."""
    command = os.environ.get("NGSPICE") or ("ngspice_con" if os.name == "nt" else "ngspice")
    solver = shutil.which(command)
    assert solver, f"Missing {command}. Install ngspice or set NGSPICE to its console binary."

    circuit = tmp_path / "divider.cir"
    circuit.write_text(deck, encoding="ascii")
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

    return output


def check_printed(output: str, expected_rows: dict[str, float]):
    for name, expected in expected_rows.items():
        values = [
            row[1]
            for line in output.splitlines()
            if len(row := line.split()) == 2 and row[0].lower() == name
        ]
        assert len(values) == 1, f"Expected one value for {name}.\n{output}"
        assert float(values[0]) == pytest.approx(expected, rel=1e-6, abs=1e-12), name


@pytest.mark.parametrize(
    ("lower_ohms", "midpoint_v", "source_a"),
    [(10_000, 0.1, -10e-6), (30_000, 0.15, -5e-6)],
    ids=["equal-resistors", "unequal-resistors"],
)
def test_divider(tmp_path: Path, lower_ohms: int, midpoint_v: float, source_a: float):
    output = run_reference(
        tmp_path,
        f"""* Fixed DC divider for the development environment
V1 supply 0 0.2
R1 supply midpoint 10000
R2 midpoint 0 {lower_ohms}
.op
.end
""",
    )
    # SPICE reports current entering the source's positive terminal.
    check_printed(output, {"midpoint": midpoint_v, "v1#branch": source_a})


@pytest.mark.parametrize("bypass", [False, True], ids=["series", "return-link"])
def test_two_layer_reference(tmp_path: Path, bypass: bool):
    # Explicit 0 V sense sources keep the two sides of each via separately
    # observable. Only the reference deck has these additional branches.
    link = "Vlink mid bottom 0\n" if bypass else ""
    output = run_reference(
        tmp_path,
        "* Two-layer divider reference\n"
        "Vbias supply 0 0.2\n"
        "Vup supply top 0\n"
        "Rabove top mid 10000\n"
        "Rbelow mid bottom 30000\n"
        "Vreturn bottom 0 0\n"
        f"{link}.op\n.end\n",
    )
    current = 20e-6 if bypass else 5e-6
    expected = {
        "supply": 0.2,
        "top": 0.2,
        "mid": 0.0 if bypass else 0.15,
        "bottom": 0.0,
        "vbias#branch": -current,
        "vup#branch": current,
        "vreturn#branch": current,
    }
    if bypass:
        expected["vlink#branch"] = current
    check_printed(output, expected)


@pytest.mark.parametrize("bypass", [False, True], ids=["series", "return-link"])
def test_one_layer_reference(tmp_path: Path, bypass: bool):
    # Direct supply and return wires. The optional zero-volt branch senses
    # the additional link to ground without placing an artificial resistance.
    link = "Vlink mid 0 0\n" if bypass else ""
    output = run_reference(
        tmp_path,
        "* One-layer divider reference\n"
        "Vbias supply 0 0.2\n"
        "Rabove supply mid 10000\n"
        "Rbelow mid 0 30000\n"
        f"{link}.op\n.end\n",
    )
    expected = {
        "supply": 0.2,
        "mid": 0.0 if bypass else 0.15,
        "vbias#branch": -20e-6 if bypass else -5e-6,
    }
    if bypass:
        expected["vlink#branch"] = 20e-6
    check_printed(output, expected)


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


def test_semiconductor_independent_sense_currents(tmp_path):
    # Independent deck. Series 0 V current sensors point into each measured pin.
    output = run_reference(
        tmp_path,
        """* DC semiconductor reference
Vhigh hi 0 1
Vlow lo 0 -1
Vpos p 0 0.6
Vneg n 0 -0.6
Vdiode p a 0
Vnpn hi c 0
Vpnp lo cp 0
Vnmos hi d 0
Vpmos lo dp 0
Dtest a 0 junction
Qn c p 0 bipolar_n
Qp cp n 0 bipolar_p
Mn d hi 0 0 channel_n w=10u l=1u
Mp dp lo 0 0 channel_p w=10u l=1u
.model junction D(is=10f n=1)
.model bipolar_n NPN(is=1f bf=100)
.model bipolar_p PNP(is=1f bf=100)
.model channel_n NMOS(level=1 vto=0.5 kp=100u)
.model channel_p PMOS(level=1 vto=-0.5 kp=100u)
.temp 27
.options tnom=27
.control
set numdgt=12
.endc
.op
.end
""",
    )
    check_printed(
        output,
        {
            "vdiode#branch": 118.71963e-6,
            "vnpn#branch": 11.87196e-6,
            "vpnp#branch": -11.87196e-6,
            "vnmos#branch": 125e-6,
            "vpmos#branch": -125e-6,
        },
    )
