"""terra: craft Petit Planet terrain from the command line."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import catalog, editor, planning, render, shapes, store
from .world import TOP_LAYER, TerraError


def value(text):
    try:
        return json.loads(text)
    except ValueError:
        pass
    try:
        if ";" in text:
            return [[json.loads(n) for n in p.split(",")] for p in text.split(";") if p]
        if "," in text:
            return [json.loads(n) for n in text.split(",")]
    except ValueError:
        raise TerraError(f"Cannot read the value {text!r}.") from None
    return text


def summary(p):
    w, s = p.world, p.world.stats()
    show = lambda d: ", ".join(f"layer {k}: {n}" for k, n in d.items()) or "none"
    return (f"{w.name}: planet {w.planet}, {w.width}x{w.height} cells, layers 1-{w.max_layer}\n"
            f"land   {show(s['land_cells_by_layer'])}\nwater  {show(s['water_cells_by_layer'])}\n"
            f"waterfall cells: {s['waterfall_cells']}, road cells: {s['road_cells']}, objects: {s['objects']}, undo steps: {len(p.undo_stack)}")


def build(p, ops, dry_run):
    def change(w):
        before = w.snapshot()
        notes = shapes.apply(w, ops)
        bad = w.check()
        status = "Dry run: nothing was saved." if dry_run else "No changes." if w.snapshot() == before else "Saved."
        notes.append(status + (" Remaining problems:\n" + shapes.describe(bad) if bad else " Every building rule holds."))
        return "\n".join(notes)
    return p.edit(change, dry_run)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="terra", description="Craft Petit Planet terrain. Run `terra shapes` for the shape guide.")
    sub = ap.add_subparsers(dest="cmd", required=True, metavar="command")

    def cmd(name, about, *args):
        s = sub.add_parser(name, help=about)
        for a, kw in args:
            s.add_argument(*a, **kw)
        return s

    M = (["map"], {})
    dry = (["--dry-run"], {"action": "store_true", "help": "check the result without saving it"})
    box = (["--region"], {"help": "x,y,width,height"})
    cmd("shapes", "show every shape and operation")
    cmd("list", "list the maps")
    cmd("catalog", "find object and paving IDs", (["query"], {"nargs": "?", "default": ""}),
        (["--offset"], {"type": int, "default": 0}), (["--limit"], {"type": int, "default": 40}))
    cmd("new", "start a map", M, (["--planet"], {"default": "hexia", "help": "hexia, taffeh or island"}),
        (["--start"], {"default": "flat", "choices": ["flat", "original"]}), (["--max-layer"], {"type": int, "default": TOP_LAYER}),
        (["--arbor"], {"type": int, "help": "Luca Arbor level (1-40), default unlimited farmland"}))
    cmd("info", "count the cells on each layer", M)
    cmd("candidates", "rank a seeded generation operation without saving", M, (["operation"], {"type": json.loads}),
        (["--count"], {"type": int, "default": 3}))
    cmd("analyze", "check door connections and regional load", M)
    cmd("blueprint", "capture a rectangle for stamp", M, (["--region"], {"required": True}))
    cmd("check", "check the building rules", M)
    cmd("build", "run operations from a JSON file, or - for standard input", M, (["file"], {}), dry)
    for op in shapes.OPS:
        cmd(op, f"{op} a shape, e.g. {dict(cascade='at=80,20 top=6', place='item=tree rect=40,40,9,9 every=3,3').get(op, 'circle=60,40,12')}", M,
            (["options"], {"nargs": "+", "metavar": "key=value"}), dry)
    cmd("show", "print the map as text", M, box)
    cmd("render", "save a picture", M, (["--view"], {"default": "iso", "choices": ["iso", "top"]}), box,
        (["--turn"], {"type": int, "default": 0, "help": "0-3, quarter turns"}), (["-o", "--out"], {}))
    cmd("undo", "take back the last change", M)
    cmd("redo", "bring back an undone change", M)
    cmd("package", "save printable construction sheets, shopping list and PetitMaker files in a zip", M)
    cmd("export", "write a file PetitMaker can import", M)
    cmd("import", "read a PetitMaker v3 JSON map", M, (["file"], {}))
    cmd("view", "open the 2D and 3D viewer in a browser", (["map"], {"nargs": "?"}), (["--port"], {"type": int, "default": 8420}),
        (["--no-open"], {"action": "store_true", "help": "only start the server"}))
    cmd("mcp", "run the MCP server on standard input and output")
    a = ap.parse_args(argv)

    try:
        if a.cmd == "mcp":
            from .mcp_server import serve
            return serve()
        if a.cmd == "view":
            from .viewer import serve
            return serve(a.map, a.port, not a.no_open)
        if a.cmd == "shapes":
            print(shapes.HELP)
        elif a.cmd == "catalog":
            print(json.dumps(catalog.search(a.query, a.offset, a.limit), indent=2))
        elif a.cmd == "list":
            print("\n".join(store.names()) or "No maps yet. Start one with: terra new my-planet")
        elif a.cmd == "new":
            print(summary(store.Project.create(a.map, a.planet, a.start, a.max_layer, arbor=a.arbor)))
        elif a.cmd == "import":
            p, _ = store.from_petitmaker(a.map, a.file)
            print(summary(p))
            if bad := p.world.check():
                print(shapes.describe(bad))
        else:
            p = store.Project.open(a.map)
            w = p.world
            crop = value(a.region) if getattr(a, "region", None) else None
            if a.cmd in ("build", *shapes.OPS):
                if a.cmd == "build":
                    try:
                        ops = json.loads(sys.stdin.read() if a.file == "-" else Path(a.file).read_text())
                    except (OSError, ValueError) as e:
                        raise TerraError(f"Cannot read the operations: {e}") from None
                    ops = ops if isinstance(ops, list) else [ops]
                else:
                    if any("=" not in o for o in a.options):
                        raise TerraError("Write options as key=value.")
                    ops = [{"op": a.cmd, **{k: value(v) for k, v in (o.split("=", 1) for o in a.options)}}]
                print(build(p, ops, a.dry_run))
            elif a.cmd == "candidates":
                print(json.dumps(planning.candidates(p, a.operation, a.count), indent=2))
            elif a.cmd == "analyze":
                print(json.dumps(planning.analyze(w), indent=2))
            elif a.cmd == "blueprint":
                print(json.dumps(editor.capture(w, crop)))
            elif a.cmd == "info":
                print(summary(p))
            elif a.cmd == "check":
                bad = w.check()
                print(shapes.describe(bad) if bad else "Every building rule holds.")
                return 1 if bad else 0
            elif a.cmd == "show":
                print(render.text(w, crop))
            elif a.cmd == "render":
                out = Path(a.out) if a.out else store.MAPS / "pictures" / f"{w.name}-{a.view}.png"
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(render.top(w, crop) if a.view == "top" else render.iso(w, crop, a.turn))
                print(out)
            elif a.cmd in ("undo", "redo"):
                p.step(a.cmd == "undo")
                print(summary(p))
            elif a.cmd == "package":
                from . import construction
                print(construction.write(p))
            elif a.cmd == "export":
                print(store.to_petitmaker(w))
        return 0
    except TerraError as e:
        print(f"terra: {e}", file=sys.stderr)
        return 2
