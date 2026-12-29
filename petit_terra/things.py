"""Roads and objects: what exists, how big it is, and where the game lets it stand.

Objects sit on the object grid, which is half a cell down and right of the terrain. An object at
(x, y) that is w by h therefore rests on the terrain cells x..x+w and y..y+h, one more each way.
"""
from __future__ import annotations

from dataclasses import dataclass

from .world import CHUNK_LOAD, DIRS, GRASS, WATER, Problem, TerraError, World

ROADS = {"dirt": 1, "brick": 2, "stone": 3, "farm": 4}
COLORS = ("green", "pink", "red", "orange", "yellow", "white", "blue", "purple", "brown", "teal")


@dataclass(frozen=True)
class Kind:
    w: int
    h: int
    load: float
    family: str
    about: str
    on_road: bool = False


KINDS = {
    "home": Kind(5, 5, 500, "house", "your own house"), "house": Kind(4, 5, 600, "house", "a neighbor's house"),
    "shop": Kind(7, 7, 725, "house", "Glenn's Goods"), "gallery": Kind(4, 6, 575, "house", "the Omni-Gallery"),
    "tree": Kind(1, 1, 350, "tree", "a round tree; color tints its leaves"), "fruit": Kind(1, 1, 375, "tree", "a green tree with colored fruit"),
    "pine": Kind(1, 1, 200, "tree", "a tall fir"), "flower": Kind(1, 1, 75, "plant", "a flower patch"),
    "bush": Kind(1, 1, 100, "plant", "a round shrub"), "hedge": Kind(1, 1, 100, "plant", "a clipped hedge block"),
    "crop": Kind(1, 1, 200, "crop", "a crop; it lays its own farmland"), "fence": Kind(1, 1, 100, "plain", "a fence piece"),
    "lamp": Kind(1, 1, 100, "plain", "a street lamp"), "bench": Kind(2, 1, 100, "plain", "a bench"),
    "fountain": Kind(2, 2, 250, "plain", "a fountain"),
    "bridge": Kind(2, 3, 150, "span", "a bridge, 2 wide, over a gap of 3 to 6"), "ramp": Kind(2, 3, 100, "span", "a ramp that climbs one layer"),
}


def size(item):
    """Width and height on the map, turned and, for a bridge, stretched."""
    k = KINDS[item["kind"]]
    w, h = k.w, item.get("span") or k.h
    return (h, w) if item.get("turn", 0) % 2 else (w, h)


def body(item):
    w, h = size(item)
    return item["x"], item["y"], w, h


def under(item):
    """The terrain cells an object rests on."""
    x, y, w, h = body(item)
    return [(a, b) for b in range(y, y + h + 1) for a in range(x, x + w + 1)]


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


def ends(item):
    """For a bridge or ramp: the terrain rows just past its two ends, first the one it faces.
    turn 0 faces north (up the map), 1 east, 2 south, 3 west."""
    x, y, w, h = body(item)
    row = lambda b: [(a, b) for a in range(x, x + w + 1)]
    col = lambda a: [(a, b) for b in range(y, y + h + 1)]
    return {0: (row(y - 1), row(y + h + 1)), 1: (col(x + w + 1), col(x - 1)), 2: (row(y + h + 1), row(y - 1)), 3: (col(x - 1), col(x + w + 1))}[item.get("turn", 0)]


def span_problem(w: World, item):
    head, foot = (flat_dry(w, e) for e in ends(item))
    inner = [w.h(*c) for c in under(item)]
    if item["kind"] == "ramp":
        if head is None or foot is None or head != foot + 1:
            return "a ramp needs flat land at both ends, exactly one layer apart, and faces the high end"
        if any(v not in (foot, head) for v in inner):
            return "the land under a ramp must be its lower or upper layer"
        return None
    if head is None or head != foot:
        return "a bridge needs flat land of equal height at both ends"
    if any(v > head for v in inner) or not any(v < head or w.kind[b * w.width + a] == WATER for v, (a, b) in zip(inner, under(item))):
        return "a bridge must cross water or lower ground"
    return None


def problem(w: World, item, taken, trees, houses):
    """Why an object cannot stand where it is, or None. `taken` maps used cells to objects."""
    k = KINDS[item["kind"]]
    x, y, a, b = body(item)
    if not all(w.is_grass(p, q) for q in range(y, y + b) for p in range(x, x + a)):
        return "it needs grass"
    if w.on_landmark(x, y, a, b):
        return "a landmark is there"
    cells = [(p, q) for q in range(y, y + b) for p in range(x, x + a)]
    if any(taken.get(c) not in (None, item["id"]) for c in cells):
        return "another object is there"
    if k.family == "span":
        return span_problem(w, item)
    if flat_dry(w, under(item)) is None:
        return "it needs flat, dry land, with one more cell to the right and below"
    if k.family != "house" and not k.on_road and any(w.road[q * w.width + p] in (1, 2, 3) for p, q in cells):
        return "a road is there"
    if k.family in ("tree", "house"):
        near = [(p, q) for q in range(y - 1, y + b + 1) for p in range(x - 1, x + a + 1)]
        others = [trees.get(c) for c in near] + ([houses.get(c) for c in near] if k.family == "tree" else [])
        if any(o not in (None, item["id"]) for o in others):
            return "a tree needs one open cell on every side from other trees and houses"
    return None


def maps_of(items):
    taken, trees, houses = {}, {}, {}
    for i in items:
        x, y, a, b = body(i)
        fam = KINDS[i["kind"]].family
        for q in range(y, y + b):
            for p in range(x, x + a):
                taken.setdefault((p, q), i["id"])
                if fam in ("tree", "house"):
                    (trees if fam == "tree" else houses)[(p, q)] = i["id"]
    return taken, trees, houses


def area_of(w: World, x, y):
    return (x - w.chunk_origin[0]) // 16, (y - w.chunk_origin[1]) // 16


def loads(w: World, items=None):
    """Load by 16x16 area; an object across a border shares its load by the part in each."""
    out = {}
    for i in w.items if items is None else items:
        x, y, a, b = body(i)
        part = KINDS[i["kind"]].load / (a * b)
        for q in range(y, y + b):
            for p in range(x, x + a):
                key = area_of(w, p, q)
                out[key] = out.get(key, 0) + part
    return out


def check(w: World):
    out = []
    for i, r in enumerate(w.road):
        if r and not road_fits(w, i % w.width, i // w.width):
            out.append(Problem("road", i % w.width, i // w.width, "a road needs flat, dry grass, with one more cell to the right and below"))
    maps = maps_of(w.items)
    for i in w.items:
        why = problem(w, i, *maps)
        if why:
            out.append(Problem("object", i["x"], i["y"], f"{i['kind']}: {why}"))
    for (cx, cy), n in loads(w).items():
        if n > CHUNK_LOAD + .01:
            out.append(Problem("load", w.chunk_origin[0] + cx * 16, w.chunk_origin[1] + cy * 16, f"this 16x16 area carries {n:.0f} of {CHUNK_LOAD}"))
    return out


class Placer:
    """Adds many objects quickly, keeping its own maps of what is taken."""
    def __init__(self, w: World):
        self.w, self.maps, self.load = w, maps_of(w.items), loads(w)
        self.next = max((i["id"] for i in w.items), default=0) + 1

    def add(self, kind, x, y, turn=0, color=None, span=None):
        """Place one object. Returns None, or why it was refused."""
        w, item = self.w, {"id": self.next, "kind": kind, "x": x, "y": y, "turn": turn}
        if color:
            item["color"] = color
        if span:
            item["span"] = span
        why = problem(w, item, *self.maps)
        if why:
            return why
        extra = loads(w, [item])
        if any(self.load.get(k, 0) + v > CHUNK_LOAD for k, v in extra.items()):
            return f"the area would carry more than {CHUNK_LOAD}"
        for k, v in extra.items():
            self.load[k] = self.load.get(k, 0) + v
        w.items.append(item)
        self.next += 1
        for whole, more in zip(self.maps, maps_of([item])):
            whole.update(more)
        bx, by, a, b = body(item)
        for q in range(by, by + b):
            for p in range(bx, bx + a):
                i = q * w.width + p
                if KINDS[kind].family == "crop":
                    w.road[i] = ROADS["farm"]
        w.refresh()
        return None


def parse_turn(v):
    names = dict(zip(DIRS, range(4)))
    if isinstance(v, str) and v.upper() in names:
        return names[v.upper()]
    if isinstance(v, bool) or v not in (0, 1, 2, 3):
        raise TerraError("turn must be N, E, S or W, or 0 to 3.")
    return int(v)


__all__ = ["COLORS", "GRASS", "KINDS", "ROADS", "Placer", "body", "check", "loads", "parse_turn", "road_fits", "size", "under"]
