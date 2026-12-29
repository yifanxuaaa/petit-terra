"""Placement geometry. Half-cell rectangles are tested on a doubled grid."""
from __future__ import annotations

from collections import Counter, defaultdict
from math import ceil, floor

from .catalog import (ALIASES, AUTO_FARM, CABINS, CATALOG, FARMS, KINDS, ROADS, ROAD_IDS,
                      catalog_id, kind_for, model, road_tone)
from .world import CHUNK_LOAD, DIRS, GRASS, RIM, SAND, WATER, Problem, TerraError, World

COLORS = ("green", "pink", "red", "orange", "yellow", "white", "blue", "purple", "brown", "teal")


STAGES = {"starter": 5, "small": 5, "charming": 7, "bright": 7, "villa": 7}


def size(item):
    k = kind_for(item)
    if catalog_id(item) == ALIASES["home"] and item.get("stage"):
        width = STAGES[item["stage"]]
        return (4, width) if item.get("turn", 0) % 2 else (width, 4)
    # A bridge starts on the first bank. Its far end rests on the opposite bank.
    h = item.get("span", 3) + 1 if k.category == "bridge" else k.h
    return (h, k.w) if item.get("turn", 0) % 2 else (k.w, h)


def measurements(item):
    """Catalog dimensions, rotated occupied rectangle and terrain support are distinct."""
    k = kind_for(item)
    cells = under(item)
    support = [len(set(axis)) for axis in zip(*cells)]
    return dict(catalog=[k.w, 4 if k.category == "bridge" else k.h],
                footprint=size(item), support=support, gap=item.get("span"))


def body(item):
    return item["x"], item["y"], *size(item)


def tiles(x, y, a, b):
    """All placement tiles touched, including fractions."""
    for q in range(floor(y), ceil(y + b)):
        for p in range(floor(x), ceil(x + a)):
            yield p, q


def under(item):
    x, y, a, b = body(item)
    return list(tiles(x + .5, y + .5, a, b))


def quarters(item, border=0):
    x, y, a, b = body(item)
    return tiles(2*x - border, 2*y - border, 2*a + 2*border, 2*b + 2*border)


def flat_dry(w: World, cells):
    """The common height of dry cells, or None."""
    first = w.h(*cells[0])
    for c in cells:
        if not w.inside(*c) or w.h(*c) != first or w.kind[c[1] * w.width + c[0]] == WATER:
            return None
    return first


def road_fits(w: World, x, y):
    return (w.is_grass(x, y) and not w.on_landmark(x, y, 1, 1)
            and flat_dry(w, [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)]) is not None)


def sections(item):
    """Terrain rows across the width, in increasing coordinate order."""
    vertical = item.get("turn", 0) % 2 == 0
    rows = defaultdict(list)
    for x, y in under(item):
        rows[y if vertical else x].append((x, y))
    return list(rows.values())


def elevation(w, item):
    if kind_for(item).family == "span":
        rows = sections(item)
        return max(w.h(*rows[0][0]), w.h(*rows[-1][0]))
    return w.h(*under(item)[0])


def span_problem(w, item):
    x, y, a, b = body(item)
    if (x if item["turn"] % 2 else y) % 1:
        return "only the crosswise coordinate can be a half tile"
    rows = sections(item)
    ends = [flat_dry(w, row) for row in (rows[0], rows[-1])]
    if None in ends:
        return "both ends need flat, dry ground"
    if kind_for(item).category == "ramp":
        if item["turn"] in (1, 2):
            rows.reverse()
            ends.reverse()
        if ends[0] != ends[1] + 1 or any(flat_dry(w, row) != ends[1] for row in rows[1:]):
            return "a ramp needs one high row and three lower, dry rows one layer below"
    else:
        if not 3 <= len(rows) - 2 <= 6 or ends[0] != ends[1]:
            return "a bridge needs equal banks and a gap of 3 to 6 tiles"
        for row in rows[1:-1]:
            for u, v in row:
                if w.kind[v * w.width + u] != WATER and w.h(u, v) >= ends[0]:
                    return "the entire bridge must cross water or lower ground"


def align(w, item, fixed_turn, span):
    """Try a bank, a gap cell or a cliff edge. Never snap across a different gap."""
    bridge = kind_for(item).category == "bridge"
    turns = [item["turn"]] if fixed_turn else range(2 if bridge else 4)
    lengths = [span] if span else range(3, 7)
    # Older plans specified the first wet tile and the distance between wet tile centres.
    if bridge and span and span < 6 and item["kind"] == "bridge":
        lengths = [span, span + 1]
    for turn in turns:
        for gap in (lengths if bridge else [None]):
            for offset in (range(gap + 1) if bridge else (0, -1, 1, -2, 2, -3, 3)):
                candidate = dict(item, turn=turn)
                candidate["x" if turn % 2 else "y"] -= offset
                if bridge:
                    candidate["span"] = gap
                    if span and gap != span and offset != 1:
                        continue
                if not span_problem(w, candidate):
                    return candidate
    return None


def zone_fits(w, item):
    k = kind_for(item)
    x, y, a, b = body(item)
    if x < 0 or y < 0 or x + a > w.width or y + b > w.height:
        return False
    zones = set()
    for p, q in quarters(item):
        u, v = p // 2, q // 2
        z = w.zones[v * w.width + u]
        if z == RIM:
            dx, dy = 2 * (p % 2) - 1, 2 * (q % 2) - 1
            adjacent = {w.zones[j * w.width + i] for i in (u, u + dx) for j in (v, v + dy) if w.inside(i, j)}
            if GRASS in adjacent:
                z = GRASS
            elif "mixed" in k.traits and SAND in adjacent:
                z = SAND
        zones.add(z)
    return (zones == {GRASS} or "beach" in k.traits and zones == {SAND}
            or "mixed" in k.traits and zones <= {SAND, GRASS})


def accepts_road(item, code):
    k = kind_for(item)
    if code in FARMS:
        return k.family == "crop"
    if k.family == "crop":
        return False
    return (k.family == "span" or "coatingSupport" in k.traits
            or "growsOnPlantable" in k.traits and "plantable" in CATALOG[ROAD_IDS[code]].traits)


def problem(w, item, occupied, trees, houses, saplings, rugs):
    k = kind_for(item)
    x, y, a, b = body(item)
    if k.category == "unknown":
        return "unrecognized catalog object, retained for export"
    if not zone_fits(w, item):
        return "this footprint cannot stand on that ground"
    if w.on_landmark(x, y, a, b):
        return "a landmark is there"
    if "halfStep" not in k.traits and (x % 1 or y % 1):
        return "this item needs whole tiles"
    if not k.rotate and k.family != "span" and item["turn"]:
        return "this item cannot rotate"
    taken = rugs if "rug" in k.traits else occupied
    if any(taken.get(c) not in (None, item["id"]) for c in quarters(item)):
        return "another object is there"
    for u, v in tiles(x, y, a, b):
        r = w.road[v * w.width + u]
        if r and not accepts_road(item, r):
            return "incompatible road or farmland"
    if k.family == "span":
        return span_problem(w, item)
    cells = under(item)
    if flat_dry(w, cells) is None:
        if "water" not in k.traits or not all(w.inside(u, v) and w.kind[v*w.width+u] == WATER
                                               and w.h(u, v) == w.h(*cells[0]) for u, v in cells):
            return "it needs flat, dry support over its whole footprint"
    if k.family in ("tree", "house"):
        near = [trees, saplings] if k.family == "house" else [houses]
        if k.family == "tree" and not catalog_id(item).endswith("-sapling"):
            near.append(trees)
        if any(m.get(c) not in (None, item["id"]) for c in quarters(item, 2) for m in near):
            return "a tree needs one open tile from other trees and houses"


def maps_of(items):
    taken, trees, houses, saplings, rugs = {}, {}, {}, {}, {}
    for item in items:
        k = kind_for(item)
        for c in quarters(item):
            (rugs if "rug" in k.traits else taken).setdefault(c, item["id"])
            if k.family == "tree":
                (saplings if catalog_id(item).endswith("-sapling") else trees)[c] = item["id"]
            if k.family == "house":
                houses[c] = item["id"]
    return taken, trees, houses, saplings, rugs


def area_of(w, x, y):
    return (x - w.chunk_origin[0]) // 16, (y - w.chunk_origin[1]) // 16


def loads(w, items=None):
    out = defaultdict(float)
    for i in w.items if items is None else items:
        a, b = size(i)
        part = kind_for(i).load / (4 * a * b)
        for x, y in quarters(i):
            out[area_of(w, x // 2, y // 2)] += part
    return dict(out)


def farm_limit(w):
    if w.arbor is None:
        return w.width * w.height
    return 35 + 5 * sum(w.arbor >= level for level in (3, 6, 8, 11, 16, 18, 21, 22, 26, 27, 29))


def check(w):
    out = []
    for i, r in enumerate(w.road):
        if r and not road_fits(w, i % w.width, i // w.width):
            out.append(Problem("road", i % w.width, i // w.width, "a road needs flat, dry grass"))
    if sum(r in FARMS for r in w.road) > farm_limit(w):
        out.append(Problem("farm", 0, 0, "too many plots for this Arbor level"))
    maps = maps_of(w.items)
    counts = Counter()
    for i in w.items:
        key, k = catalog_id(i), kind_for(i)
        counts[key] += 1
        why = problem(w, i, *maps)
        if k.limit and counts[key] > k.limit:
            why = "map quantity limit exceeded"
        if k.family == "crop" and any(w.road[y*w.width+x] not in FARMS for x, y in tiles(*body(i)) if w.inside(x, y)):
            why = "the crop needs farmland"
        if why:
            out.append(Problem("object", i["x"], i["y"], f"{i['kind']}: {why}"))
    for (cx, cy), n in loads(w).items():
        if n > CHUNK_LOAD + 1e-7:
            out.append(Problem("load", w.chunk_origin[0] + cx * 16, w.chunk_origin[1] + cy * 16, f"this 16x16 area carries {n:.2f} of {CHUNK_LOAD}"))
    return out


class Placer:
    """Indexes are built once per brush and then updated incrementally."""
    def __init__(self, w: World):
        self.w, self.maps, self.load = w, maps_of(w.items), loads(w)
        self.next = max(len(w.source.get("links", [])), max((i["id"] for i in w.items), default=0)) + 1
        self.count = Counter(catalog_id(i) for i in w.items)
        self.remaining = farm_limit(w) - sum(r in FARMS for r in w.road)

    def add(self, kind, x, y, turn=None, color=None, span=None, stage=None):
        w = self.w
        item = dict(id=self.next, kind=kind, x=x, y=y, turn=turn or 0)
        if color:
            item["color"] = color
        if kind == "house":
            vacant = next((name for name in CABINS if not self.count[name]), None)
            if not vacant:
                return "no more cabins are available"
            if vacant != ALIASES["house"]:
                item["catalog"] = vacant
        k, key = kind_for(item), catalog_id(item)
        if stage is not None and (key != ALIASES["home"] or not isinstance(stage, str) or stage not in STAGES):
            raise TerraError("Choose a valid stage for the player house.")
        if key == ALIASES["home"] and (stage or w.arbor is not None):
            item["stage"] = stage or "starter"
        if key in CABINS and w.arbor is not None and sum(self.count[c] for c in CABINS) >= 10:
            return "all ten neighbor sites are reserved"
        if k.limit and self.count[key] >= k.limit:
            return "map quantity limit reached"
        if k.family == "span":
            item = align(w, item, turn is not None, span)
            if not item:
                return "no complete crossing with supported ends"
        why = problem(w, item, *self.maps)
        if why:
            return why
        extra = loads(w, [item])
        if any(self.load.get(area, 0) + cost > CHUNK_LOAD + 1e-7 for area, cost in extra.items()):
            return f"the area would carry more than {CHUNK_LOAD}"
        if k.family == "crop":
            i = int(y) * w.width + int(x)
            if not w.road[i]:
                if self.remaining <= 0:
                    return "farm plot limit reached"
                self.remaining -= 1
                w.road[i] = AUTO_FARM
        for area, cost in extra.items():
            self.load[area] = self.load.get(area, 0) + cost
        w.items.append(item)
        self.next += 1
        self.count[key] += 1
        for whole, more in zip(self.maps, maps_of([item])):
            whole.update(more)
        w.occupied.update(b * w.width + a for a, b in under(item))


def parse_turn(v):
    names = dict(zip(DIRS, range(4)))
    if isinstance(v, str) and v.upper() in names:
        return names[v.upper()]
    if isinstance(v, bool) or v not in (0, 1, 2, 3):
        raise TerraError("turn must be N, E, S or W, or 0 to 3.")
    return int(v)
