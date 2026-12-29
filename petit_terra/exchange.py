"""PetitMaker v3 exchange.

Keep the incoming document once, outside undo snapshots. Matching cell tokens and
object records retain details that the editable grid does not model. Never attach
an old manifest or replay an obsolete history to a modified map.
"""
from __future__ import annotations

import datetime
import hashlib
import json
from math import ceil, floor
from pathlib import Path

from . import store, things
from .world import NONE, SAND, SEA, TerraError, World


def _state(w):
    data = json.dumps(store.freeze(w), sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(data.encode()).hexdigest()


def _coordinate(n):
    if type(n) not in (int, float) or not 0 <= n <= 256 or (2*n) % 1:
        raise TerraError("Expected a whole or half tile within the map.")
    return int(n) if n == int(n) else n


def _custom(template):
    width, height = template["width"], template["height"]
    if not all(type(n) is int and 1 <= n <= 256 for n in (width, height)):
        raise TerraError("Invalid custom planet size.")
    zones = [int(z) for z in store.unpack(template["zones"], width * height)]
    if not set(zones) <= {0, 1, 2, 4}:
        raise TerraError("Unknown planet zone.")
    marks = []
    for m in template.get("landmarks", []):
        x, y = _coordinate(m["x"]), _coordinate(m["y"])
        a, b = m["width"], m["height"]
        if not (type(a) is int and type(b) is int and 0 < a <= width-x and 0 < b <= height-y):
            raise TerraError("Invalid landmark footprint.")
        marks.append(dict(id="center" if m["id"] == "__plaza__" else "harbor", x=x, y=y, width=a, height=b))
    origin = template.get("chunkGrid", {}).get("origin", {"x": 0, "y": 0})
    if any(type(origin[k]) is not int for k in ("x", "y")):
        raise TerraError("Invalid regional grid.")
    return World("", template["id"], width, height, zones, landmarks=marks, chunk_origin=(origin["x"], origin["y"]))


def _island(w):
    """Build an embedded, flat custom planet. Only the locked pier needs shore normalization."""
    zones = w.zones[:]
    marks = [dict(m, id="__plaza__" if m["id"] == "center" else "facility-station") for m in w.landmarks]
    plaza, pier = marks
    for x, y in things.tiles(pier["x"], pier["y"], pier["width"], pier["height"]):
        zones[y*w.width+x] = SAND if y == int(pier["y"]) else SEA
    # PetitMaker's content ID is FNV-1a over a canonical flat-template description.
    rows = ["".join(map(str, zones[i:i+w.width])) for i in range(0, len(zones), w.width)]
    parts = [w.width, w.height, 2*plaza["x"], 2*plaza["y"], plaza["width"], plaza["height"], 0,
             "/".join(rows), "", f'l{pier["id"]}:{int(2*pier["x"])},{int(2*pier["y"])},{pier["width"]},{pier["height"]},0']
    code = 2166136261
    for byte in "|".join(map(str, parts)).encode("ascii"):
        code = ((code ^ byte) * 16777619) & 0xffffffff
    x, y = w.chunk_origin
    return dict(id=f"custom-{code:08x}", name="Petit Terra Island", width=w.width, height=w.height,
                zones=store.pack(zones), landmarks=marks,
                chunkGrid=dict(origin=dict(x=x, y=y), columns=ceil((w.width-x)/16), rows=ceil((w.height-y)/16)))


# v3 files omit sizes that match the catalog's original footprint.
EARLIER = {
    "building-bamboo-cabin": (5, 5),
    "building-boat-cabin": (5, 4),
    "building-fluorite-cabin": (5, 4),
    "building-forest-cabin": (5, 4),
    "building-orchard-cabin": (5, 4),
    "building-peach-cabin": (5, 5),
    "building-pine-cabin": (5, 5),
    "building-plush-cabin": (5, 5),
    "building-starbay-cabin": (5, 4),
    "building-sunset-cabin": (5, 4),
    "building-wave-cabin": (5, 4),
    "building-myhouse": (7, 4),
    "decoration-meadow-nap-tent": (2, 2),
    "decoration-pinecone-rug": (1, 1),
    "facility-pavilion": (6, 5),
    "furniture-florium-secret-bench": (2, 1),
    "furniture-plumerest-hanging-chair": (1, 1),
    "decoration-moonlit-crane-plum-pavilion": (3, 3),
    "decoration-sprouting-star-gazebo": (2, 2),
    "ramp-fluorite-steps": (2, 2),
    "ramp-light-stair": (2, 2),
    "ramp-moss-ramp": (2, 2),
    "ramp-park-steps": (2, 2),
    "ramp-retro-steps": (2, 2),
    "ramp-teak-stair": (2, 2),
    "ramp-grassy": (2, 2),
    "ramp-green-steps": (2, 2),
    "ramp-plank": (1, 2),
}
RETIRED = {"road-dirt": "path-rustic-dirt", "road-stone": "path-garden-stone",
           "road-brick": "path-lattice-red-brick", "road-slate": "path-urban-asphalt",
           "building-stall": "other-medium-trading-rack"}


def _resize(item, written, w):
    """Keep a house's door or a ramp's high edge fixed across catalog revisions."""
    k = things.kind_for(item)
    if not written or k.category in ("unknown", "bridge") or tuple(written) == (k.w, k.h):
        return
    if len(written) != 2 or any(type(v) not in (int, float) or not .5 <= v <= 255 or v*2 % 1 for v in written):
        raise TerraError("Invalid recorded footprint.")
    turn = item["turn"]
    a, b = written[::-1] if turn % 2 else written
    u, v = things.size(item)
    unit = 2 if "halfStep" in k.traits else 1
    dx, dy = (a-u)/2, (b-v)/2
    if k.family == "house":
        dx = (a//2-u//2, 0, a//2-u//2, a-u)[turn]
        dy = (b-v, b//2-v//2, 0, b//2-v//2)[turn]
    if k.category == "ramp":
        if turn % 2:
            dx = a-u if turn == 1 else 0
        else:
            dy = b-v if turn == 2 else 0
    x = item["x"] + floor(dx*unit + .5) / unit
    y = item["y"] + floor(dy*unit + .5) / unit
    if w.inside(x, y):
        item.update(x=_coordinate(x), y=_coordinate(y))


def _object(record, index, w, footprints):
    cid = record["catalogId"]
    if not isinstance(cid, str) or not cid:
        raise TerraError("An object needs a catalog ID.")
    cid = RETIRED.get(cid, cid)
    x, y = _coordinate(record["x"]), _coordinate(record["y"])
    rotation = record["rotation"]
    if type(record.get("elevation", 0)) is not int or not 0 <= record.get("elevation", 0) <= 9:
        raise TerraError("Expected an elevation from zero through nine.")
    if not w.inside(x, y) or type(rotation) is not int or rotation not in (0, 90, 180, 270):
        raise TerraError(f"Invalid position or rotation for {cid}.")
    if cid in things.ROADS and cid in things.CATALOG:
        if type(x) is not int or type(y) is not int:
            raise TerraError("Road tiles need whole coordinates.")
        pos = y*w.width + x
        if record.get("patchOnly") or w.road[pos]:
            return None  # secondary paving records stay in the document
        w.road[pos] = things.ROADS[cid]
        return f"r{pos}"
    item = dict(id=index, kind=cid, x=x, y=y, turn=rotation // 90)
    cat = things.kind_for(item).category
    if cat == "bridge":
        length = record["spanLength"]
        if type(length) is not int or not 4 <= length <= 7:
            raise TerraError("A bridge needs spanLength 4 to 7, including its bank.")
        item.update(turn=1 if rotation % 180 == 0 else 0, span=length-1)
    if cat == "ramp":
        item["turn"] = (-rotation // 90) % 4
    native = record.get("petitTerra")
    staged = cid == things.ALIASES["home"] and isinstance(native, dict) and native.get("stage") in things.STAGES
    if not staged:
        _resize(item, footprints.get(cid, EARLIER.get(cid)), w)
    if isinstance(native, dict):
        alias = native.get("kind")
        if things.ALIASES.get(alias) == cid or (alias == "house" and cid in things.CABINS):
            item["kind"] = alias
            if things.ALIASES[alias] != cid:
                item["catalog"] = cid
        if staged:
            item["stage"] = native["stage"]
        if native.get("color") in things.COLORS:
            item["color"] = native["color"]
        if cat == "bridge" and native.get("turn") == item["turn"] + 2:
            item["turn"] += 2
    w.items.append(item)
    return f"i{index}"


def read(name, file):
    if store.map_path(name).exists():
        raise TerraError(f"A map called {name} already exists. Pick another name.")
    try:
        if isinstance(file, dict):
            data = json.dumps(file, allow_nan=False).encode()
        else:
            with Path(file).expanduser().open("rb") as stream:
                data = stream.read(56 * 1024 * 1024 + 1)
        if len(data) > 56 * 1024 * 1024:
            raise TerraError("This map exceeds PetitMaker's 56 MiB limit.")
        d = json.loads(data)
        if not isinstance(d, dict) or d.get("version") != 3 or d.get("format", "petitmaker.map") != "petitmaker.map":
            raise TerraError("Expected a version 3 PetitMaker map.")
        key = d["templateId"]
        if key in ("hexia", "tafa"):
            w = store.planet(key)
        elif isinstance(key, str) and key.startswith("custom-") and d["template"]["id"] == key:
            w = _custom(d["template"])
        else:
            raise TerraError("Expected a built-in planet or a matching embedded custom planet.")
        if not isinstance(d.get("metadata", {}), dict):
            raise TerraError("Expected map metadata to be an object.")
        prefs = d.get("metadata", {}).get("petitTerra", {})
        arbor = prefs.get("arbor")
        if type(arbor) is int and 1 <= arbor <= 40:
            w.arbor = arbor
        for key, value in prefs.get("corners", {}).items():
            target, idx = key.split(":")
            if target in ("land", "road") and 0 <= int(idx) < w.width*w.height and type(value) is int and 1 <= value <= 15:
                w.corners[f"{target}:{int(idx)}"] = value
        w.name = name
        w.kind, w.level = store.read_petitmaker(d["cells"], w.width*w.height)
        records = d.get("objects", [])
        if not isinstance(records, list) or len(records) > 8*w.width*w.height:
            raise TerraError("Invalid object list.")
        footprints = d.get("footprints", {})
        if not isinstance(footprints, dict) or any(not isinstance(r, dict) or not isinstance(r.get("id", ""), str) for r in records):
            raise TerraError("Malformed object records or footprints.")
        links = [_object(record, i, w, footprints) for i, record in enumerate(records, 1)]
        w.refresh()
        w.source = dict(document=d, links=links, baseline=_state(w))
    except (KeyError, ValueError, TypeError, AttributeError, OSError, OverflowError) as e:
        raise TerraError(f"Cannot import this map: invalid data ({e}).") from None
    p = store.Project(w)
    p.save()
    return p, 0


def _cells(w, old):
    n = w.width * w.height
    tokens = ["_" if k == NONE else f"t{k}:{v}" for k, v in zip(w.kind, w.level)]
    if old:
        before = store.unpack(old, n)
        kinds, levels = store.read_petitmaker(old, n)
        for i in range(n):
            if kinds[i] == w.kind[i] and levels[i] == w.level[i]:
                tokens[i] = before[i]
    return store.pack(tokens)


def _records(w):
    for i in w.items:
        cid, turn = things.catalog_id(i), i["turn"]
        record = dict(catalogId=cid, x=i["x"], y=i["y"], rotation=90*turn, elevation=things.elevation(w, i))
        native = {k: i[k] for k in ("kind", "color", "stage") if k in i and (k != "kind" or i["kind"] in things.ALIASES)}
        category = things.kind_for(i).category
        if category == "bridge":
            record.update(rotation=0 if turn % 2 else 90, spanLength=i.get("span", 3)+1)
            if turn >= 2:
                native["turn"] = turn
        if category == "ramp":
            record["rotation"] = (-90*turn) % 360
        if native:
            record["petitTerra"] = native
        yield f'i{i["id"]}', record
    for pos, code in enumerate(w.road):
        if code:
            yield f"r{pos}", dict(catalogId=things.ROAD_IDS[code], x=pos % w.width, y=pos // w.width,
                                  rotation=0, elevation=w.level[pos])


def document(w):
    original = w.source.get("document", {})
    if original and _state(w) == w.source["baseline"]:
        return original
    d = dict(original)
    for stale in ("manifest", "history", "stats", "provenance", "generation", "catalogInfo"):
        d.pop(stale, None)
    d.update(format="petitmaker.map", version=3, templateId=w.planet,
             cells=_cells(w, original.get("cells", w.source.get("cells"))))
    if w.planet == "island":
        d["template"] = _island(w)
        d["templateId"] = d["template"]["id"]
    pending = dict(_records(w))
    records = []
    for key, old in zip(w.source.get("links", []), original.get("objects", [])):
        if key is None:
            records.append(old)
        elif key in pending and pending[key]["catalogId"] == RETIRED.get(old["catalogId"], old["catalogId"]):
            current = pending.pop(key)
            if key.startswith("r") and current["elevation"] != old.get("elevation", 0):
                old = dict(old, elevation=current["elevation"])
            if current["catalogId"] == things.ALIASES["home"] and current.get("petitTerra", {}).get("stage"):
                old = dict(old, x=current["x"], y=current["y"],
                           petitTerra={**old.get("petitTerra", {}), **current["petitTerra"]})
            if key.startswith("i") and old["catalogId"] in EARLIER:
                old = dict(old, x=current["x"], y=current["y"])
            records.append(old)
    used = {r.get("id") for r in records}
    footprints = dict(original.get("footprints") or {})
    for record in records:
        cid = record["catalogId"]
        if cid in EARLIER:
            k = things.CATALOG[cid]
            footprints[cid] = [k.w, k.h]
    for key, obj in pending.items():
        uid = f"terra-{key}"
        while uid in used:
            uid += "_"
        used.add(uid)
        records.append(dict(obj, id=uid))
        cid = obj["catalogId"]
        k = things.CATALOG[cid]
        footprints[cid] = [k.w, k.h]
    for item in w.items:
        if item.get("stage"):
            footprints[things.catalog_id(item)] = [things.STAGES[item["stage"]], 4]
    if footprints:
        d["footprints"] = footprints
    d["objects"] = records
    stamp = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    d["metadata"] = dict(original.get("metadata") or {}, savedAt=stamp)
    if w.corners or w.arbor is not None or "petitTerra" in d["metadata"]:
        d["metadata"]["petitTerra"] = dict(corners=w.corners, arbor=w.arbor)
    return d


def write(w):
    path = store.MAPS / "exports" / f"{w.name}.petitmaker.json"
    data = json.dumps(document(w), separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    if len(data.encode()) > 56 * 1024 * 1024:
        raise TerraError("This map exceeds PetitMaker's 56 MiB export limit.")
    store.write(path, data)
    return path
