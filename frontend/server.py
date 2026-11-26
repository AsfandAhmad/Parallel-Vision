"""Parallel Vision frontend server (Python standard library only – no installs).

Serves the single-page app from public/ and forwards /api, /data, /plots and /samples to the
backend. The browser only ever talks to this server, so the backend can run on another machine
or stay bound to localhost.

    python3 server.py                      → http://localhost:8501
    PARALLELLAB_API=http://10.0.0.5:8010 HOST=0.0.0.0 PORT=8501 python3 server.py
"""
import http.server
import mimetypes
import os
import socketserver
import urllib.error
import urllib.request
from pathlib import Path

API = os.environ.get("PARALLELLAB_API", "http://localhost:8010").rstrip("/")
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8501"))
PUBLIC = Path(__file__).resolve().parent / "public"
PROXY_PREFIXES = ("/api/", "/data/", "/plots/", "/samples/")
FORWARD_REQ = ("Content-Type", "Content-Length", "Accept")
FORWARD_RES = ("Content-Type", "Content-Disposition", "Cache-Control", "ETag", "Last-Modified")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("image/svg+xml", ".svg")


class Handler(http.server.BaseHTTPRequestHandler):
    server_version = "ParallelVision/1.0"

    def log_message(self, fmt, *args):  # quieter log: only errors and API calls
        if not self.path.startswith(("/css/", "/js/", "/favicon")):
            super().log_message(fmt, *args)

    # ---------------------------------------------------------------- proxy
    def _proxy(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        req = urllib.request.Request(API + self.path, data=body, method=self.command)
        for h in FORWARD_REQ:
            if self.headers.get(h):
                req.add_header(h, self.headers[h])
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                status, headers, data = r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            status, headers, data = e.code, e.headers, e.read()
        except (urllib.error.URLError, ConnectionError, TimeoutError):
            self._send(502, b'{"detail":"backend unreachable at ' + API.encode() + b'"}', "application/json")
            return
        self.send_response(status)
        for h in FORWARD_RES:
            if headers.get(h):
                self.send_header(h, headers[h])
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ---------------------------------------------------------------- static
    def _static(self):
        rel = self.path.split("?", 1)[0].lstrip("/") or "index.html"
        f = (PUBLIC / rel).resolve()
        if not str(f).startswith(str(PUBLIC)) or not f.is_file():
            f = PUBLIC / "index.html"                       # SPA fallback
        ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
        cache = "no-cache" if f.suffix in (".html", ".js", ".css") else "max-age=3600"
        self._send(200, f.read_bytes(), ctype, cache)

    def _send(self, status, data, ctype, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def _route(self):
        if self.path.startswith(PROXY_PREFIXES):
            self._proxy()
        elif self.command == "GET":
            self._static()
        else:
            self._send(405, b"method not allowed", "text/plain")

    do_GET = do_POST = do_DELETE = _route


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    print(f"[frontend] Parallel Vision on http://{'localhost' if HOST in ('127.0.0.1', 'localhost') else HOST}:{PORT}  →  backend {API}")
    Server((HOST, PORT), Handler).serve_forever()
