"""A small MCP server over standard input and output, one JSON message a line."""
from __future__ import annotations

import base64
import json
import sys
import traceback

from . import __version__, catalog, editor, planning, render, shapes, store
from .cli import build, summary
from .world import TOP_LAYER, TerraError

VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
NAME = {"type": "string", "description": "Map name"}
REGION = {"type": "array", "items": {"type": "integer"}, "minItems": 4, "maxItems": 4, "description": "x, y, width, height; leave out for the whole map"}


def tool(name, about, props, need=(), read=False):
    return {"name": name, "description": about, "annotations": {"readOnlyHint": read, "destructiveHint": False, "openWorldHint": False},
            "inputSchema": {"type": "object", "properties": props, "required": list(need), "additionalProperties": False}}


TOOLS = [
    tool("terra_catalog", "Find catalog IDs for place item or road style, with dimensions, limits and load.",
         {"query": {"type": "string"}, "offset": {"type": "integer", "minimum": 0},
          "limit": {"type": "integer", "minimum": 1, "maximum": 100}}, read=True),
    tool("terra_maps", "List the saved Petit Planet terrain maps.", {}, read=True),
    tool("terra_new", "Start a map on a Petit Planet world, either flat or with the planet's original land.",
         {"map": NAME, "planet": {"type": "string", "enum": ["hexia", "taffeh", "island"], "default": "hexia"},
          "start": {"type": "string", "enum": ["flat", "original"], "default": "flat"},
          "arbor": {"type": "integer", "minimum": 1, "maximum": 40},
          "max_layer": {"type": "integer", "minimum": 2, "maximum": TOP_LAYER, "default": TOP_LAYER}}, ["map"]),
    tool("terra_build", "Shape the terrain with a list of operations. All of them land together, or none do if the result breaks "
         "a building rule; the reply then says which rule and where. Look at the map with terra_look afterwards.\n\n" + shapes.HELP,
         {"map": NAME, "ops": {"type": "array", "minItems": 1, "maxItems": shapes.MAX_OPS, "items": {
             "type": "object", "properties": {"op": {"type": "string", "enum": list(shapes.OPS)}}, "required": ["op"]},
             "description": 'For example [{"op":"hill","ellipse":[50,40,22,16],"top":5,"step":3}]'},
          "dry_run": {"type": "boolean", "default": False, "description": "Check the result without saving it"}}, ["map", "ops"]),
    tool("terra_look", "See a map: a 3D picture (iso), a plan with coordinates (top), or characters (text).",
         {"map": NAME, "view": {"type": "string", "enum": ["iso", "top", "text"], "default": "iso"}, "region": REGION,
          "turn": {"type": "integer", "minimum": 0, "maximum": 3, "default": 0, "description": "Quarter turns of the 3D camera"}}, ["map"], True),
    tool("terra_generate", "Compare seeded proposals without saving. Pass one ranked op to terra_build to apply.",
         {"map": NAME, "op": {"type": "object"}, "count": {"type": "integer", "minimum": 1, "maximum": 8}},
         ["map", "op"], True),
    tool("terra_analyze", "Find buildings with disconnected entrances, road networks and regional load.",
         {"map": NAME}, ["map"], True),
    tool("terra_blueprint", "Capture a rectangle for the stamp operation.", {"map": NAME, "rect": REGION}, ["map", "rect"], True),
    tool("terra_check", "Count the cells on each layer and check every building rule.", {"map": NAME}, ["map"], True),
    tool("terra_undo", "Take back the last change, or bring it back with redo.", {"map": NAME, "redo": {"type": "boolean", "default": False}}, ["map"]),
    tool("terra_import", "Import a PetitMaker v3 JSON document into a new map. Existing maps are never overwritten.",
         {"map": NAME, "document": {"type": "object"}}, ["map", "document"]),
    tool("terra_package", "Save a construction ZIP with printable plans, parts, placements and PetitMaker data.",
         {"map": NAME}, ["map"]),
    tool("terra_export", "Write a file that PetitMaker (petitmaker.cc) can import. Returns its path.", {"map": NAME}, ["map"]),
]


def words(s):
    return [{"type": "text", "text": s}]


def call(name, a):
    spec = next((t for t in TOOLS if t["name"] == name), None)
    if not spec:
        raise TerraError(f"There is no tool called {name}.")
    schema = spec["inputSchema"]
    if not isinstance(a, dict) or set(a) - set(schema["properties"]) or set(schema["required"]) - set(a):
        raise TerraError(f"{name} takes {', '.join(schema['properties']) or 'nothing'}; it needs {', '.join(schema['required']) or 'nothing'}.")
    if name == "terra_catalog":
        return words(json.dumps(catalog.search(**a)))
    if name == "terra_maps":
        return words("\n".join(store.names()) or "No maps yet. Start one with terra_new.")
    if name == "terra_new":
        return words(summary(store.Project.create(a["map"], a.get("planet", "hexia"), a.get("start", "flat"), a.get("max_layer", TOP_LAYER), arbor=a.get("arbor"))))
    if name == "terra_import":
        if not isinstance(a["document"], dict):
            raise TerraError("document must be a PetitMaker JSON object.")
        p, _ = store.from_petitmaker(a["map"], a["document"])
        issues = p.world.check()
        return words(summary(p) + ("\n" + shapes.describe(issues) if issues else ""))
    p = store.Project.open(a["map"])
    if name == "terra_generate":
        return words(json.dumps(planning.candidates(p, a["op"], a.get("count", 3))))
    if name == "terra_analyze":
        return words(json.dumps(planning.analyze(p.world)))
    if name == "terra_blueprint":
        return words(json.dumps(editor.capture(p.world, a["rect"])))
    if name == "terra_build":
        dry = a.get("dry_run", False)
        if not isinstance(dry, bool):
            raise TerraError("dry_run must be true or false.")
        return words(build(p, a["ops"], dry))
    if name == "terra_look":
        view, crop = a.get("view", "iso"), a.get("region")
        if view == "text":
            return words(render.text(p.world, crop))
        if view not in ("iso", "top"):
            raise TerraError("view must be iso, top or text.")
        png = render.top(p.world, crop) if view == "top" else render.iso(p.world, crop, a.get("turn", 0))
        return [{"type": "image", "data": base64.b64encode(png).decode(), "mimeType": "image/png"}]
    if name == "terra_check":
        bad = p.world.check()
        return words(summary(p) + "\n" + (shapes.describe(bad) if bad else "Every building rule holds."))
    if name == "terra_undo":
        p.step(not a.get("redo", False))
        return words(summary(p))
    if name == "terra_package":
        from . import construction
        return words(str(construction.write(p)))
    return words(str(store.to_petitmaker(p.world)))


def answer(msg):
    """The reply to one message, or None for a notification."""
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
        return None if isinstance(msg, dict) and ("result" in msg or "error" in msg) else fail(None, -32600, "Invalid request")
    if "id" not in msg:
        return None
    mid, method, params = msg["id"], msg["method"], msg.get("params") or {}
    if method == "initialize":
        asked = params.get("protocolVersion") if isinstance(params, dict) else None
        result = {"protocolVersion": asked if asked in VERSIONS else VERSIONS[0], "capabilities": {"tools": {}},
                  "serverInfo": {"name": "petit-terra", "version": __version__},
                  "instructions": "Craft Petit Planet terrain. Start with terra_new, shape with terra_build, and look at the result with terra_look."}
    elif method == "ping":
        result = {}
    elif method == "tools/list":
        result = {"tools": TOOLS}
    elif method == "tools/call":
        if not isinstance(params, dict) or not isinstance(params.get("name"), str):
            return fail(mid, -32602, "tools/call needs a tool name")
        try:
            result = {"content": call(params["name"], params.get("arguments") or {})}
        except TerraError as e:
            result = {"content": words(str(e)), "isError": True}
        except Exception:
            traceback.print_exc(file=sys.stderr)
            result = {"content": words("The simulator failed on that request. The map was not changed."), "isError": True}
    else:
        return fail(mid, -32601, f"Unknown method {method}")
    return {"jsonrpc": "2.0", "id": mid, "result": result}


def fail(mid, code, text):
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": code, "message": text}}


def serve():
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            reply = answer(json.loads(line))
        except ValueError:
            reply = fail(None, -32700, "Parse error")
        if reply:
            print(json.dumps(reply), flush=True)
    return 0
