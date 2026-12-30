"""The local viewer: serves web/ and the saved maps to a browser on this computer only."""
from __future__ import annotations

import json
import mimetypes
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

from . import catalog, editor, planning, shapes, store, things
from .world import CHUNK_LOAD, TerraError

WEB = store.ROOT / "web"
mimetypes.add_type("text/javascript", ".js")


def payload(name, project=None):
    path = store.map_path(name)
    stamp = str(path.stat().st_mtime_ns) if path.exists() else ""
    project = project or store.Project.open(name)
    w = project.world
    digits = lambda values: "".join(map(str, values))
    return {"revision": project.revision, "lockedLayers": sorted(project.locks),
            "undo": len(project.undo_stack), "redo": len(project.redo_stack),
            "analysis": planning.analyze(w), "arbor": w.arbor, "corners": w.corners,
            "name": w.name, "stamp": stamp, "planet": w.planet, "width": w.width, "height": w.height, "maxLayer": w.max_layer,
            "chunkOrigin": w.chunk_origin, "landmarks": w.landmarks, "zones": digits(w.zones),
            "kind": digits(w.kind), "level": digits(w.level),
            "road": digits(things.road_tone(code) for code in w.road),
            "surfaces": {index: things.ROAD_IDS[code] for index, code in enumerate(w.road) if code},
            "loads": {f"{x},{y}": round(load, 2) for (x, y), load in things.loads(w).items()},
            "items": [{**i, "kind": things.model(i), "catalogId": things.catalog_id(i),
                       "measurements": things.measurements(i), "size": things.size(i), "base": things.elevation(w, i)} for i in w.items]}


def edit(data):
    name, action = data.get("map"), data.get("action")
    if action == "create":
        return payload(name, store.Project.create(name, data.get("planet", "island"), data.get("start", "flat"),
                                                  arbor=data.get("arbor")))
    project = store.Project.open(name)
    if data.get("revision") != project.revision:
        raise TerraError("This map changed. Reload the current map before editing.")
    if action == "probe":
        # Use the same placement and lock checks as a click, without a full scene response.
        op = data.get("placement")
        if (not isinstance(op, dict) or op.get("op") != "place"
                or not isinstance(op.get("at"), list) or len(op["at"]) != 2
                or not all(type(v) in (int, float) for v in op["at"])):
            raise TerraError("Choose a single object and position.")

        def probe(w):
            pen = shapes.Pen(w)
            shapes.op_place(w, op, pen)
            if pen.reasons:
                return dict(valid=False, reason=next(iter(pen.reasons)))
            item = w.items[-1]
            touched = things.loads(w, [item])
            loads = things.loads(w)
            return dict(valid=True, footprint=things.body(item),
                        load=round(max(loads[a] for a in touched), 2), limit=CHUNK_LOAD)

        return project.edit(probe, dry_run=True)
    if action == "capture":
        return editor.capture(project.world, data.get("rect"))
    if action == "lock":
        project.set_locks(data.get("layers"))
    elif action in ("undo", "redo"):
        project.step(action == "undo")
    elif action in ("preview", "apply"):
        preview = action == "preview"
        def run(w):
            before = w.snapshot()
            notes = shapes.apply(w, data.get("ops"))
            # Materialize the preview before Project.edit restores the original arrays.
            response = payload(name, project) if preview else {}
            if preview:
                response["rating"] = planning.rate(w, before, response["analysis"])
            response["notes"] = notes
            response["changed"] = before != w.snapshot()
            response["issues"] = shapes.describe(w.check())
            return response
        result = project.edit(run, preview)
        if preview:
            return result
        return {**payload(name, project), **result}
    else:
        raise TerraError("Unknown editing action.")
    return payload(name, project)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        host = self.headers.get("Host", "")
        if (self.path != "/api/edit" or host.rsplit(":", 1)[0] not in ("127.0.0.1", "localhost")
                or self.headers.get("Origin") != "http://" + host
                or self.headers.get_content_type() != "application/json"
                or self.headers.get("X-Petit-Terra") != "studio"):
            return self.data({"error": "Open the editor on localhost."}, 403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 4 * 1024 * 1024:
                raise TerraError("Choose a smaller selection.")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise TerraError("Expected an edit request.")
            result = edit(data)
        except TerraError as error:
            return self.data({"error": str(error)}, 409)
        except (KeyError, TypeError, IndexError, ValueError, OverflowError):
            return self.data({"error": "Check your tool settings."}, 400)
        except OSError:
            return self.data({"error": "Could not save the map. Check disk access."}, 500)
        self.data(result)

    def do_GET(self):
        # Answering only to this computer's own names keeps other web pages from reading the maps.
        if self.headers.get("Host", "").rsplit(":", 1)[0] not in ("127.0.0.1", "localhost"):
            return self.reply(403, b"Forbidden", "text/plain")
        url = urlsplit(self.path)
        path = unquote(url.path)
        try:
            if path.startswith(("/guide/", "/package/")):
                from . import construction
                _, route, name = path.split("/", 2)
                project = store.Project.open(name)
                expected = parse_qs(url.query).get("revision", [None])[0]
                if expected and expected != project.revision:
                    return self.reply(409, b"Map changed. Reopen the guide from the editor.", "text/plain")
                if route == "guide":
                    return self.reply(200, construction.guide(construction.plan(project)), "text/html; charset=utf-8")
                return self.reply(200, construction.package(project), "application/zip", name+"-construction.zip")
            if path == "/api/catalog":
                return self.data([dict(id=cid, category=k.category, model=things.model(dict(kind=cid)),
                                       size=[k.w, 4 if k.category == "bridge" else k.h], load=k.load,
                                       rotate=k.rotate, half="halfStep" in k.traits)
                                  for cid, k in catalog.CATALOG.items() if cid != "path-farmland-crop"])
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

    def reply(self, status, body=b"", kind=None, download=None):
        self.send_response(status)
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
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
