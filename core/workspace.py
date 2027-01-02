"""Serve the bundled editor and fixed ngspice operations over loopback only."""

import argparse
import hashlib
import json
import secrets
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .ac import AC
from .circuit import Circuit, ModelError
from .dc_sweep import Sweep
from .ngspice import RUNS, check_installation
from .operating_point import run_ac, run_dc_sweep, run_operating_point, run_transient
from .transient import Transient

MAX_CIRCUIT_BYTES = 10 * 1024 * 1024

APP = Path(__file__).resolve().parents[1] / "dist" / "PieSPICE-3D.html"


def workspace(html: bytes, runs: Path = RUNS) -> ThreadingHTTPServer:
    session = secrets.token_urlsafe(32)
    tag = f'<meta name="piespice-session" content="{session}">'.encode()
    page = html.replace(b"<head>", b"<head>" + tag, 1)
    busy = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self, *_args):
            # Do not log request paths or browser headers.
            pass

        def reply(self, status: int, body: bytes = b"", kind: str = "application/json"):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.headers.get("Host") != host or self.path != "/":
                return self.reply(404)
            self.reply(200, page, "text/html; charset=utf-8")

        def reject_upload(self, status: int):
            # Closing with an unread upload can reset the connection on Windows
            # and hide the HTTP diagnostic. Only drain bounded, framed requests
            # after the session check. Never parse a rejected circuit.
            self.reply(status)
            size = self.headers.get("Content-Length", "0")
            if not size.isascii() or not size.isdecimal() or len(size) > 10:
                return
            remaining = int(size)
            if not 0 < remaining <= MAX_CIRCUIT_BYTES:
                return
            deadline = time.monotonic() + 0.5
            self.connection.settimeout(0.25)
            try:
                while remaining and time.monotonic() < deadline:
                    block = self.rfile.read1(min(remaining, 65536))
                    if not block:
                        break
                    remaining -= len(block)
            except OSError:
                pass  # The client stopped uploading after receiving the status.

        def do_POST(self):
            if (
                self.path
                not in (
                    "/ngspice/check",
                    "/ngspice/op",
                    "/ngspice/dc",
                    "/ngspice/tran",
                    "/ngspice/ac",
                )
                or self.headers.get("Host") != host
                or self.headers.get("Origin") != "http://" + host
                or self.headers.get("X-PieSPICE-Session") != session
                or len(self.headers.get_all("Content-Length", [])) > 1
                or "Transfer-Encoding" in self.headers
            ):
                return self.reply(403)
            size = self.headers.get("Content-Length", "0")
            checking = self.path == "/ngspice/check"
            if checking and size != "0":
                return self.reject_upload(403)
            if not checking and self.headers.get_content_type() != "application/json":
                return self.reject_upload(409 if busy.locked() else 415)
            if not busy.acquire(blocking=False):
                return self.reject_upload(409)
            try:
                status, report = self.process_circuit(checking, size)
            except (ModelError, UnicodeError, RecursionError):
                status, report = 422, None
            except OSError:
                status, report = 500, None
            finally:
                # Release before sending even an empty error response. A client
                # can submit the next drawing as soon as it receives the headers.
                busy.release()
            self.reply(status, json.dumps(report).encode() if report is not None else b"")

        def process_circuit(self, checking: bool, size: str):
            if checking:
                return 200, check_installation(runs)
            if not size.isascii() or not size.isdecimal() or len(size) > 10:
                return 400, None
            length = int(size)
            if length > MAX_CIRCUIT_BYTES:
                return 413, None
            body = self.rfile.read(length)
            if len(body) != length:
                return 400, None
            if self.path == "/ngspice/ac":
                circuit, ac = AC.request(body.decode("utf8"))
                report = run_ac(circuit, ac, runs)
            elif self.path == "/ngspice/tran":
                circuit, timing = Transient.request(body.decode("utf8"))
                report = run_transient(circuit, timing, runs)
            elif self.path == "/ngspice/dc":
                circuit, spec = Sweep.request(body.decode("utf8"))
                report = run_dc_sweep(circuit, spec, runs)
            else:
                circuit = Circuit.from_json(body.decode("utf8"))
                report = run_operating_point(circuit, runs)
            # Bind the reply to the exact UTF-8 request as well as the revision.
            report["request_sha256"] = hashlib.sha256(body).hexdigest()
            return 200, report

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = False
    host = f"127.0.0.1:{server.server_port}"
    return server


def main():
    parser = argparse.ArgumentParser(description="Start the local PieSPICE 3D workspace.")
    parser.add_argument("--no-browser", action="store_true", help="Print the URL only")
    args = parser.parse_args()
    if not APP.is_file():
        raise SystemExit("Build the editor with npm run build before starting the workspace.")
    with workspace(APP.read_bytes()) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(url, flush=True)
        print("PieSPICE 3D is running locally. Press Ctrl+C here to stop.", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
