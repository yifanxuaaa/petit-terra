"""Derive the guide, shopping list and exchange files from a single saved revision."""
from collections import Counter
import csv
import io
import json
import zipfile

from . import exchange, planning, render, store, things
from .world import WATER, TerraError

WEB = store.ROOT / "web"
PLACEMENT = ("number", "catalog", "x", "y", "width", "depth", "layer", "turn", "color", "span")
SHOPPING = ("category", "catalog", "color", "span", "quantity")
PAVING = ("catalog", "x", "y", "length", "layer")
TERRAIN = ("action", "layer", "x", "y", "length")


def terrain_runs(w):
    """Contiguous eastward runs. Build support before adding water at each level."""
    for h in range(max(w.level, default=0)+1):
        for action in (("raise", "water") if h else ("water",)):
            for y in range(w.height):
                start = None
                for x in range(w.width+1):
                    i = y*w.width+x
                    include = x < w.width and i not in w.locked and (
                        w.level[i] >= h if action == "raise" else w.kind[i] == WATER and w.level[i] == h)
                    if include and start is None:
                        start = x
                    if not include and start is not None:
                        yield [action, h+1, start, y, x-start]
                        start = None


def plan(project):
    w = project.world
    counts, placements, roads = Counter(), [], []
    for number, item in enumerate(sorted(w.items, key=lambda i: (i["y"], i["x"], i["id"])), 1):
        catalog, kind = things.catalog_id(item), things.kind_for(item)
        color, span = item.get("color", ""), item.get("span", "")
        counts[kind.category, catalog, color, span] += 1
        placements.append([number, catalog, *things.body(item), things.elevation(w, item)+1,
                           item["turn"]*90, color, span])
    for y in range(w.height):
        x = 0
        while x < w.width:
            i = w.width*y+x
            code = w.road[i]
            if not code:
                x += 1
                continue
            n = 1
            while x+n < w.width and w.road[i+n] == code and w.level[i+n] == w.level[i]:
                n += 1
            label = things.ROAD_IDS[code]
            counts["surface", label, "", ""] += n
            roads.append([label, x, y, n, w.level[i]+1])
            x += n
    layers = [dict(number=h+1, tiles=sum(v >= h and i not in w.locked for i, v in enumerate(w.level)) if h else
                   sum(z == 2 for z in w.zones),
                   water=sum(k == WATER and w.level[i] == h and i not in w.locked for i,k in enumerate(w.kind)))
              for h in range(max(w.level, default=0)+1)]
    digits = lambda seq: "".join(map(str, seq))
    return dict(name=w.name, revision=project.revision, planet=w.planet, width=w.width, height=w.height,
                origin=w.chunk_origin, corners=w.corners, arbor=w.arbor, marks=w.landmarks, zones=digits(w.zones), levels=digits(w.level),
                kinds=digits(w.kind), layers=layers, falls=w.falls(), roads=roads, items=placements,
                shopping=[[*k, n] for k, n in sorted(counts.items(), key=lambda pair: str(pair[0]))],
                columns=dict(items=PLACEMENT, roads=PAVING, shopping=SHOPPING),
                analysis=planning.analyze(w), issues=[p.text for p in w.check()])


def guide(data):
    template = (WEB / "guide.html").read_text(encoding="utf-8")
    script = (WEB / "js/guide.js").read_text(encoding="utf-8")
    # Imported catalog IDs and names stay data, even in a standalone HTML file.
    payload = json.dumps(data, separators=(",", ":")).replace("<", r"\u003c")
    return template.replace("/*GUIDE*/", script).replace("/*DATA*/", payload).encode()


def table(header, rows):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(header)
    for row in rows:
        writer.writerow(["'"+v if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")) else v for v in row])
    return out.getvalue().encode("utf-8-sig")


def package(project):
    data, w = plan(project), project.world
    document = json.dumps(exchange.document(w), ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    if len(document) > 56*1024*1024:
        raise TerraError("This map exceeds PetitMaker's 56 MiB export limit.")
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("index.html", guide(data))
        z.writestr("construction.json", json.dumps(data, ensure_ascii=False))
        z.writestr(w.name+".petitmaker.json", document)
        z.writestr("terrain.csv", table(TERRAIN, terrain_runs(w)))
        z.writestr("waterfalls.csv", table(["x","y","direction"],w.falls()))
        z.writestr("overview.png", render.top(w))
        z.writestr("island.png", render.iso(w))
        for key, header in data["columns"].items():
            z.writestr(key+".csv", table(header, data[key]))
    return out.getvalue()


def write(project):
    path = store.MAPS / "exports" / f"{project.world.name}-{project.revision[:12]}.zip"
    path.parent.mkdir(parents=True, exist_ok=True)
    content = package(project)
    # Publish only complete archives.
    import os
    import tempfile
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            tmp.write(content)
            tmp.close()
            os.replace(tmp.name, path)
        finally:
            if os.path.exists(tmp.name):
                os.unlink(tmp.name)
    return path
