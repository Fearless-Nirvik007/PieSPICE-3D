"""Serve the bundled editor and a fixed ngspice self-check over loopback only."""

import argparse
import json
import secrets
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .ngspice import RUNS, check_installation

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

        def do_POST(self):
            if (
                self.path != "/ngspice/check"
                or self.headers.get("Host") != host
                or self.headers.get("Origin") != "http://" + host
                or self.headers.get("X-PieSPICE-Session") != session
                or self.headers.get("Content-Length", "0") != "0"
                or "Transfer-Encoding" in self.headers
            ):
                return self.reply(403)
            if not busy.acquire(blocking=False):
                return self.reply(409)
            try:
                report = check_installation(runs)
            except OSError:
                return self.reply(500)
            finally:
                busy.release()
            self.reply(200, json.dumps(report).encode())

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
