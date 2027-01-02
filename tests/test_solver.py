"""Executable adapter, retained evidence and loopback boundary checks."""

import http.client
import json
import re
import subprocess
import sys
import threading
from contextlib import contextmanager
from pathlib import Path

import pytest

from core import ngspice
from core.workspace import workspace


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def test_real_solver_and_fresh_records(tmp_path, monkeypatch):
    root = tmp_path / "solver checks"
    solver = ngspice.find_solver()
    monkeypatch.setenv("NGSPICE", str(solver))
    first = ngspice.check_installation(root)
    second = ngspice.check_installation(root)
    assert first["job"] != second["job"]
    assert first["passed"] and second["passed"], (first, second)
    assert first["version"] == second["version"]
    for report in (first, second):
        job = root / report["job"]
        assert read(job / "report.json") == report
        assert read(job / "process.json")["arguments"] == ["-n", "--version"]
        assert len(report["cases"]) == 2
        for case, volts, amps in zip(report["cases"], [0.1, 0.15], [-1e-5, -5e-6], strict=True):
            folder = job / case["case"]
            assert case["midpoint_v"] == pytest.approx(volts, rel=1e-6, abs=1e-12)
            assert case["source_a"] == pytest.approx(amps, rel=1e-6, abs=1e-12)
            assert (folder / "input.cir").read_bytes().endswith(b".op\n.end\n")
            assert "v1#branch" in (folder / "stdout.log").read_text(errors="replace").lower()
            assert (folder / "stderr.log").is_file()
            meta = read(folder / "process.json")
            assert meta["arguments"] == ["-n", "-b", "input.cir"]
            assert meta["exit_code"] == 0
            assert meta["executable"] == solver.name
            assert meta["elapsed_s"] >= 0


def test_missing_solver_does_not_fall_back_to_path(tmp_path, monkeypatch):
    monkeypatch.setenv("NGSPICE", str(tmp_path / "missing"))
    report = ngspice.check_installation(tmp_path)
    assert not report["passed"] and not report["cases"] and report["version"] is None
    assert report["failure"]["code"] == "missing_solver"
    assert report["failure"]["stage"] == "discovery"
    assert "NGSPICE" in report["message"]
    assert read(tmp_path / report["job"] / "report.json") == report


def test_no_existing_directory_or_invalid_timeout(tmp_path):
    solver = ngspice.find_solver()
    marker = tmp_path / "input.cir"
    marker.write_text("keep")
    with pytest.raises(FileExistsError):
        ngspice.run_batch(solver, "test", tmp_path)
    assert marker.read_text() == "keep"
    for timeout in (0, -1, float("nan"), float("inf")):
        with pytest.raises(ValueError):
            ngspice.run_batch(solver, "test", tmp_path / "new", timeout=timeout)
    assert not (tmp_path / "new").exists()


@pytest.mark.parametrize(
    ("failure", "message"),
    [
        ("timeout", "timed out"),
        ("launch", "Could not start"),
        ("exit", "code 7"),
        ("warning", "warning"),
        ("error", "reported an error"),
        ("banner", "Unrecognized"),
        ("missing", "exactly one"),
        ("duplicate", "exactly one"),
        ("invalid", "Invalid reading"),
        ("wrong_sign", "differs"),
        ("nan", "differs"),
    ],
)
def test_failed_checks_keep_logs_and_never_pass(tmp_path, monkeypatch, failure, message):
    def fake_run(args, **options):
        assert Path(args[0]).is_absolute()
        assert not options.get("shell")
        assert options["stdin"] == subprocess.DEVNULL
        assert options["cwd"].is_relative_to(tmp_path)
        if "--version" in args:
            assert options["timeout"] == 5
            options["stdout"].write(b"other" if failure == "banner" else b"** ngspice-47")
            return subprocess.CompletedProcess(args, 0)
        assert options["timeout"] == 20
        options["stderr"].write(b"test log\n")
        if failure == "timeout":
            raise subprocess.TimeoutExpired(args, 20)
        if failure == "launch":
            raise OSError("local machine detail")
        if failure in ("warning", "error"):
            options["stderr"].write(f"  {failure}: example\n".encode())
        options["stdout"].write(
            {
                "missing": b"midpoint 0.1",
                "duplicate": b"midpoint 0.1\nmidpoint 0.1\nv1#branch -1e-5",
                "invalid": b"midpoint invalid\nv1#branch -1e-5",
                "wrong_sign": b"midpoint 0.1\nv1#branch 1e-5",
                "nan": b"midpoint nan\nv1#branch -1e-5",
            }.get(failure, b"midpoint 0.1\nv1#branch -1e-5")
        )
        return subprocess.CompletedProcess(args, 7 if failure == "exit" else 0)

    monkeypatch.setattr(subprocess, "run", fake_run)
    report = ngspice.check_installation(tmp_path)
    assert not report["passed"] and message in report["message"]
    diagnostic = report["failure"]
    assert diagnostic["stage"] == ("version" if failure == "banner" else "equal")
    assert diagnostic["code"] == {
        "timeout": "timeout",
        "launch": "launch_failed",
        "exit": "nonzero_exit",
        "warning": "solver_warning",
        "error": "solver_error",
        "banner": "invalid_version",
    }.get(failure, "invalid_output")
    assert "local machine detail" not in str(report)
    job = tmp_path / report["job"]
    assert read(job / "report.json") == report
    if failure != "banner":
        assert (job / "equal/stderr.log").read_bytes().startswith(b"test log")
        meta = read(job / "equal/process.json")
        if failure == "timeout":
            assert meta["exit_code"] is None and meta["status"] == "timeout"


@contextmanager
def running_workspace(tmp_path):
    with workspace(b"<head></head>", tmp_path) as server:
        worker = threading.Thread(target=server.serve_forever, args=(0.02,))
        worker.start()
        try:
            yield server
        finally:
            server.shutdown()
            worker.join()


def test_workspace_enforces_session_and_separate_request_formats(tmp_path):
    with running_workspace(tmp_path) as server:
        assert server.server_address[0] == "127.0.0.1"
        host = f"127.0.0.1:{server.server_port}"

        def request(method, path, headers, body=None):
            conn = http.client.HTTPConnection(host, timeout=10)
            try:
                conn.request(method, path, body, headers)
                response = conn.getresponse()
                assert not response.getheader("Access-Control-Allow-Origin")
                return response.status, response.read()
            finally:
                conn.close()

        status, page = request("GET", "/", {})
        assert status == 200
        token = re.search(rb'content="([\w-]+)"', page)[1].decode()
        path = "/ngspice/check"
        headers = {"Origin": "http://" + host, "X-PieSPICE-Session": token}
        assert request("GET", "/runs", {})[0] == 404
        assert request("GET", "/", {"Host": "example.invalid"})[0] == 404
        for override in (
            {"Origin": "null"},
            {"Host": "example.invalid"},
            {"X-PieSPICE-Session": "wrong"},
        ):
            assert request("POST", path, headers | override)[0] == 403
        assert request("POST", path, headers, b"input")[0] == 403
        assert request("POST", path + "?file=example", headers)[0] == 403
        op = "/ngspice/op"
        api = headers | {"Content-Type": "application/json"}
        example = Path(__file__).parents[1] / "examples" / "two-layer-divider.piespice.json"
        model = json.loads(example.read_bytes())["circuit"]
        payload = json.dumps(model).encode()
        assert request("POST", op, headers, payload)[0] == 415
        # A rejected upload larger than the socket buffer must still deliver the status.
        assert request("POST", op, headers, payload * 250)[0] == 415
        assert request("POST", op, api | {"Origin": "null"}, payload)[0] == 403
        assert request("POST", op, api | {"X-PieSPICE-Session": ""}, payload)[0] == 403
        assert request("POST", op, api | {"Content-Length": "10485761"})[0] == 413
        for invalid in (
            b"V1 N1 0 1\n.op\n.end",
            b"\xff",
            b"{}",
            example.read_bytes(),
            json.dumps(model | {"command": "run"}).encode(),
            json.dumps(model | {"vias": []}).encode(),
        ):
            assert request("POST", op, api, invalid)[0] == 422
        assert not list(tmp_path.iterdir())
        sweep = "/ngspice/dc"
        spec = {"source_id": model["components"][0]["id"], "start": 0, "stop": 1, "step": 0.1}
        upload = json.dumps({"circuit": model, "sweep": spec}).encode()
        assert request("POST", sweep, api | {"Origin": "null"}, upload)[0] == 403
        assert request("POST", sweep, headers, upload)[0] == 415
        for bad in (
            payload,
            b"{}",
            b".dc V1 0 1 0.1",
            upload.replace(b'"step": 0.1', b'"step": 0.1, "step": 1'),
            upload.replace(b'"step": 0.1', b'"step": 0.1, "command": ".op"'),
            upload.replace(b'"step": 0.1', b'"step": 1e-999'),
            upload.replace(b'"start": 0', b'"start": true'),
        ):
            assert request("POST", sweep, api, bad)[0] == 422
        assert not list(tmp_path.iterdir())
        status, body = request("POST", sweep, api, upload)
        assert status == 200 and len(json.loads(body)["points"]) == 11
        tran = "/ngspice/tran"
        timing = {"step": 1e-5, "stop": 0.001, "start": 0, "maximum": None, "pulse": None}
        upload = json.dumps({"circuit": model, "transient": timing}).encode()
        assert request("POST", tran, api | {"Origin": "null"}, upload)[0] == 403
        assert request("POST", tran, headers, upload)[0] == 415
        for bad in (
            payload,
            b".tran 1u 1m",
            b"{}",
            upload.replace(b'"pulse": null', b'"pulse": {}'),
            upload.replace(b'"pulse": null', b'"pulse": null, "command": ".op"'),
            upload.replace(b'"start": 0', b'"start": 0, "start": 1'),
        ):
            assert request("POST", tran, api, bad)[0] == 422
        status, body = request("POST", tran, api, upload)
        assert status == 200 and len(json.loads(body)["points"]) > 100
        ac = "/ngspice/ac"
        settings = {
            "source_id": spec["source_id"],
            "scale": "dec",
            "points": 5,
            "start_hz": 1,
            "stop_hz": 100,
            "magnitude": 1,
            "phase_deg": 30,
        }
        upload = json.dumps({"circuit": model, "ac": settings}).encode()
        assert request("POST", ac, api | {"Origin": "null"}, upload)[0] == 403
        assert request("POST", ac, headers, upload)[0] == 415
        for bad in (
            payload,
            b".ac dec 10 1 10k",
            b"{}",
            upload.replace(b'"dec"', b'"dec", "command": ".op"'),
            upload.replace(b'"points": 5', b'"points": 5, "points": 2'),
        ):
            assert request("POST", ac, api, bad)[0] == 422
        status, body = request("POST", ac, api, upload)
        assert status == 200 and len(json.loads(body)["points"]) == 11
        status, body = request("POST", op, api, payload)
        assert status == 200 and json.loads(body)["readings"]["v(n2)"] == pytest.approx(0.15)
        status, body = request("POST", path, headers)
        assert status == 200 and json.loads(body)["passed"]


def test_process_timeout_keeps_an_explicit_record(tmp_path):
    # Exercise subprocess timeout handling independently of solver speed.
    with pytest.raises(ngspice.SolverError, match="timed out"):
        ngspice._execute(
            Path(sys.executable), ("-c", "import time; time.sleep(10)"), tmp_path, 0.2
        )
    meta = read(tmp_path / "process.json")
    assert meta["status"] == "timeout" and meta["exit_code"] is None


def test_busy_workspace_does_not_queue_a_second_run(tmp_path, monkeypatch):
    entered = threading.Event()
    release = threading.Event()

    def hold_check(_root):
        entered.set()
        release.wait(5)
        return {"passed": True}

    monkeypatch.setattr("core.workspace.check_installation", hold_check)
    with running_workspace(tmp_path) as server:
        host = f"127.0.0.1:{server.server_port}"
        first = http.client.HTTPConnection(host, timeout=8)
        second = http.client.HTTPConnection(host, timeout=8)
        try:
            first.request("GET", "/")
            page = first.getresponse().read()
            token = re.search(rb'content="([\w-]+)"', page)[1].decode()
            headers = {"Origin": "http://" + host, "X-PieSPICE-Session": token}
            first.request("POST", "/ngspice/check", headers=headers)
            assert entered.wait(3)
            second.request("POST", "/ngspice/check", headers=headers)
            assert second.getresponse().status == 409
            second.request(
                "POST",
                "/ngspice/op",
                body=b"x" * 1048576,
                headers=headers | {"Content-Type": "application/json"},
            )
            assert second.getresponse().status == 409
            release.set()
            assert first.getresponse().status == 200
        finally:
            release.set()
            first.close()
            second.close()


def test_normal_solver_progress_is_not_a_failure():
    ngspice.check_process(
        "Note: Starting source stepping\nNote: Source stepping completed\n"
        "Non-singular matrix\nNo convergence problems\nNo. of Data Rows : 1",
        0,
    )


def test_rejected_circuit_releases_solver_before_reply_finishes(tmp_path, monkeypatch):
    """Hold the first handler after its error headers reach the client."""
    release = threading.Event()
    with running_workspace(tmp_path) as server:
        handler = server.RequestHandlerClass
        reply = handler.reply
        host = f"127.0.0.1:{server.server_port}"

        def delayed(self, status, *args):
            reply(self, status, *args)
            if status == 413:
                release.wait(5)

        monkeypatch.setattr(handler, "reply", delayed)
        conn = http.client.HTTPConnection(host, timeout=3)
        try:
            conn.request("GET", "/")
            page = conn.getresponse().read()
            token = re.search(rb'content="([\w-]+)"', page)[1].decode()
            headers = {
                "Origin": "http://" + host,
                "X-PieSPICE-Session": token,
                "Content-Type": "application/json",
            }
            conn.request(
                "POST", "/ngspice/op", headers=headers | {"Content-Length": "10485761"}
            )
            assert conn.getresponse().status == 413
            conn.request("POST", "/ngspice/op", body=b"{}", headers=headers)
            assert conn.getresponse().status == 422
            assert not list(tmp_path.iterdir())
        finally:
            release.set()
            conn.close()
