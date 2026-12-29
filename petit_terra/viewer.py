"""The local viewer: serves web/ and the saved maps to a browser on this computer only."""
from __future__ import annotations

import json
import mimetypes
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

from . import store, things
from .world import TerraError

WEB = store.ROOT / "web"
mimetypes.add_type("text/javascript", ".js")


def payload(name):
    path = store.map_path(name)
    stamp = str(path.stat().st_mtime_ns) if path.exists() else ""
    w = store.Project.open(name).world
    digits = lambda values: "".join(map(str, values))
    return {"name": w.name, "stamp": stamp, "planet": w.planet, "width": w.width, "height": w.height, "maxLayer": w.max_layer,
            "chunkOrigin": w.chunk_origin, "landmarks": w.landmarks, "zones": digits(w.zones),
            "kind": digits(w.kind), "level": digits(w.level),
            "road": digits(things.road_tone(code) for code in w.road),
            "surfaces": {index: things.ROAD_IDS[code] for index, code in enumerate(w.road) if code},
            "loads": {f"{x},{y}": round(load, 2) for (x, y), load in things.loads(w).items()},
            "items": [{**i, "kind": things.model(i), "catalogId": things.catalog_id(i),
                       "size": things.size(i), "base": things.elevation(w, i)} for i in w.items]}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        # Answering only to this computer's own names keeps other web pages from reading the maps.
        if self.headers.get("Host", "").rsplit(":", 1)[0] not in ("127.0.0.1", "localhost"):
            return self.reply(403, b"Forbidden", "text/plain")
        url = urlsplit(self.path)
        path = unquote(url.path)
        try:
            if path == "/api/maps":
                return self.data(store.names())
            if path.startswith("/api/map/"):
                name = path[len("/api/map/"):]
                file, since = store.map_path(name), parse_qs(url.query).get("since", [""])[0]
                if since and file.exists() and str(file.stat().st_mtime_ns) == since:
                    return self.reply(204)
                return self.data(payload(name))
        except TerraError as e:
            return self.data({"error": str(e)}, 404)
        file = (WEB / (path.lstrip("/") or "index.html")).resolve()
        if not file.is_relative_to(WEB) or not file.is_file():
            return self.reply(404, b"Not found", "text/plain")
        self.reply(200, file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")

    def data(self, value, status=200):
        self.reply(status, json.dumps(value).encode(), "application/json")

    def reply(self, status, body=b"", kind=None):
        self.send_response(status)
        if kind:
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def log_message(self, *args):
        pass


def serve(name=None, port=8420, show=True):
    if name:
        store.Project.open(name)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError as e:
        raise TerraError(f"Port {port} cannot be used ({e.strerror}). Try another with --port.") from None
    url = f"http://127.0.0.1:{port}/" + (f"?map={name}" if name else "")
    print(f"Petit Terra viewer: {url}  (Ctrl-C stops it)", flush=True)
    if show:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0
