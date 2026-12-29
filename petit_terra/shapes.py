"""Shapes, and the operations that turn them into terrain. The CLI and the MCP server share these."""
from __future__ import annotations

import math

from . import editor, planning, things
from .world import DIRS, LAND, NONE, TOP_LAYER, WATER, TerraError, World

HELP = """\
Coordinates are cells: x grows to the right, y grows downward, both from 0.
Layers match the game: layer 1 is the ground, layer 10 is the highest.

BASIC OPERATIONS (use a shape unless the operation takes coordinates)
  fill     layer=N                     flat land at layer N
  raise    by=1                        lift the land by some layers
  lower    by=1                        lower the land by some layers
  clear                                back to bare ground (removes water too)
  hill     top=N [start=2] [step=2]    terraces climbing inward, one layer every `step` cells
  mesa     top=N                       the steepest cliff allowed: 3 layers, then 1 cell in
  water    [layer=N]                   pond or river; without layer it uses the lowest land it
                                       touches. Low banks are raised to hold the water in.
  cascade  at=[x,y] dir=S width=3 top=N bottom=N [steps] [tread=2] [run=4] [pool=4]
           a river that falls from top to bottom. `at` is the middle of the first falling edge.
           One fall drops 3 layers at most, so bigger drops are split into steps.
  road     [style=dirt|brick|stone|farm]   a path; it skips slopes, water and landmarks
  place    item=NAME, and either at=[[x,y],...] or a shape with every=[dx,dy]
           [color=NAME] [turn=N|E|S|W] [span=3-6 for a bridge]
           Objects that do not fit are skipped and counted. (x,y) is the upper left corner.
  remove   takes the objects and roads out of a shape; what="objects" or "roads" for only one

OBJECTS (width x height, load)
THINGS
  Use terra catalog or terra_catalog for more item IDs and road styles.
  Bridge and ramp placements snap to nearby banks and cliffs. Omit turn for automatic alignment.
  colors: COLORNAMES
  Trees keep one open cell from trees and houses. Each 16x16 area carries at most 10000 load.

SHAPES
  rect=[x,y,w,h]        circle=[cx,cy,r]          ellipse=[cx,cy,rx,ry]
  ring=[cx,cy,outer,inner]                        polygon=[[x,y],[x,y],...]
  line=[[x,y],[x,y],...] with width=3             heart=[cx,cy,width]
  star=[cx,cy,r,points]                           blob=[cx,cy,r,seed]
  mask={"at":[x,y],"rows":["..##..",".####."]}    any pattern; # marks a cell
  except={shape} or [{shape},...] cuts shapes out of the area

OPTIONS
  support=...  how to fix land from layer 5 up that has too little around it: "raise" builds up
               what is beside it, "lower" cuts it down, "both" cuts and then builds, "none" leaves
               it. lower and clear use "lower", water and cascade use "both", the rest "raise".
"""

SHAPES = ("rect", "circle", "ellipse", "ring", "polygon", "line", "heart", "star", "blob", "mask")
MAX_OPS = 500
Cells = set


def number(v, what, lo=-1000, hi=1000):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
        raise TerraError(f"{what} must be a number from {lo} to {hi}.")
    return v


def whole(v, what, lo, hi):
    if number(v, what, lo, hi) != int(v):
        raise TerraError(f"{what} must be a whole number.")
    return int(v)


def numbers(v, what, least, most=None):
    if not isinstance(v, (list, tuple)) or not least <= len(v) <= (most or least):
        raise TerraError(f"{what} needs {least}{f' to {most}' if most else ''} numbers.")
    return [number(n, what) for n in v]


def points(v, what, least):
    if not isinstance(v, (list, tuple)) or not least <= len(v) <= 500:
        raise TerraError(f"{what} needs a list of at least {least} [x,y] points.")
    return [numbers(p, what, 2) for p in v]


def in_polygon(x, y, pts):
    hit = False
    for (ax, ay), (bx, by) in zip(pts, pts[1:] + pts[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            hit = not hit
    return hit


def to_segment(x, y, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    t = max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / n)) if n else 0
    return math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)


def region(w: World, spec: dict) -> Cells:
    """The cells a shape covers, clipped to the map."""
    found = [k for k in SHAPES if k in spec]
    if len(found) != 1:
        raise TerraError(f"Give exactly one shape ({', '.join(SHAPES)}); got {', '.join(found) or 'none'}.")
    name = found[0]
    v = spec[name]
    if name == "rect":
        x, y, a, b = numbers(v, name, 4)
        test = lambda p, q: x <= p < x + a and y <= q < y + b
    elif name in ("circle", "ellipse"):
        cx, cy, rx, ry = numbers(v, name, 4) if name == "ellipse" else (lambda c: [*c, c[2]])(numbers(v, name, 3))
        number(min(rx, ry), "The radius", 0)
        test = lambda p, q: ((p - cx) / (rx + .3)) ** 2 + ((q - cy) / (ry + .3)) ** 2 <= 1
    elif name == "ring":
        cx, cy, ro, ri = numbers(v, name, 4)
        test = lambda p, q: ri < math.hypot(p - cx, q - cy) <= ro + .3
    elif name == "polygon":
        pts = points(v, name, 3)
        test = lambda p, q: in_polygon(p + 1e-6, q + 1e-6, pts)
    elif name == "line":
        pts = points(v, name, 2)
        width = whole(spec.get("width", 3), "width", 1, 100)
        # Even strokes have their centre between tiles, independent of drawing direction.
        if width % 2 == 0:
            pts = [(x + .5, y + .5) for x, y in pts]
        half = width / 2
        test = lambda p, q: any(to_segment(p, q, a, b) <= half for a, b in zip(pts, pts[1:]))
    elif name == "heart":
        cx, cy, s = numbers(v, name, 3)
        s = number(s, "The size", 2) / 2.4
        def test(p, q):
            a, b = (p - cx) / s, (cy - q) / s + .1
            return (a * a + b * b - 1) ** 3 - a * a * b ** 3 <= 0
    elif name == "star":
        cx, cy, r, *n = numbers(v, name, 3, 4)
        n = whole(n[0] if n else 5, "The number of points", 3, 12)
        pts = [[cx + math.sin(math.pi * i / n) * (r if i % 2 == 0 else r * .45),
                cy - math.cos(math.pi * i / n) * (r if i % 2 == 0 else r * .45)] for i in range(2 * n)]
        test = lambda p, q: in_polygon(p + 1e-6, q + 1e-6, pts)
    elif name == "blob":
        cx, cy, r, *seed = numbers(v, name, 3, 4)
        s = seed[0] if seed else 1
        waves = [(k, .22 / k, (math.sin(s * 12.9898 + k * 78.233) * 43758.5453) % 1 * math.tau) for k in (2, 3, 5)]
        def test(p, q):
            a = math.atan2(q - cy, p - cx)
            return math.hypot(p - cx, q - cy) <= r * (1 + sum(m * math.sin(k * a + f) for k, m, f in waves))
    else:
        if not isinstance(v, dict) or not isinstance(v.get("rows"), list) or not all(isinstance(r, str) for r in v["rows"]):
            raise TerraError('mask needs {"at":[x,y],"rows":["..##..", ...]}.')
        ax, ay = (int(n) for n in numbers(v.get("at"), "mask at", 2))
        on = {(ax + i, ay + j) for j, row in enumerate(v["rows"]) for i, c in enumerate(row) if c == "#"}
        test = lambda p, q: (p, q) in on
    cells = {(p, q) for q in range(w.height) for p in range(w.width) if test(p, q)}
    cut = spec.get("except") or []
    for c in cut if isinstance(cut, list) else [cut]:
        if not isinstance(c, dict):
            raise TerraError("except needs a shape, such as {\"circle\":[40,40,5]}.")
        cells -= region(w, c)
    if not cells:
        raise TerraError(f"The {name} covers no cells on this map.")
    return cells


def depth(cells: Cells) -> dict:
    """How many cells in from the shape's edge each cell is; 0 on the edge."""
    out, ring, d = {}, cells, 0
    while ring:
        edge = {(x, y) for x, y in ring if any((x + a, y + b) not in ring for a in (-1, 0, 1) for b in (-1, 0, 1))}
        out.update(dict.fromkeys(edge, d))
        ring, d = ring - edge, d + 1
    return out


def layer(op, key, w, default=None, lo=1):
    v = op.get(key, default)
    if v is None:
        raise TerraError(f"{op['op']} needs {key}=<layer>.")
    return whole(v, key, lo, w.max_layer) - 1


class Pen:
    """Writes columns and counts what the ground refused."""
    def __init__(self, w):
        self.w, self.changed, self.refused = w, set(), 0
        self.reasons = {}
        self.keep = set()  # water and its banks, which support repairs must not move

    def put(self, x, y, kind, lv):
        w = self.w
        if not w.can_edit(x, y):
            self.refused += 1
            return
        i = y * w.width + x
        if kind == WATER and any(w.road[b*w.width+a] for a in (x-1, x) for b in (y-1, y)):
            raise TerraError(f"Water would cover a road at ({x},{y}). Remove the road first.")
        before = (w.kind[i], w.level[i])
        w.put(x, y, kind, lv)
        if before != (w.kind[i], w.level[i]):
            self.changed.add((x, y))


def op_fill(w, op, pen):
    lv = layer(op, "layer", w)
    for c in region(w, op):
        pen.put(*c, LAND, lv)


def op_clear(w, op, pen):
    for c in region(w, op):
        pen.put(*c, NONE, 0)


def shift(w, op, pen, sign):
    by = whole(op.get("by", 1), "by", 1, 9)
    for x, y in region(w, op):
        i = y * w.width + x
        if w.kind[i] != WATER:
            pen.put(x, y, LAND, max(0, min(w.max_layer - 1, w.level[i] + sign * by)))


def op_raise(w, op, pen):
    shift(w, op, pen, 1)


def op_lower(w, op, pen):
    shift(w, op, pen, -1)


def climb(w, op, pen, height_at):
    """Raise land to a profile, never cutting what already stands higher and leaving water alone."""
    for (x, y), d in depth(region(w, op)).items():
        i = y * w.width + x
        lv = height_at(d)
        if w.kind[i] != WATER and w.level[i] < lv:
            pen.put(x, y, LAND, lv)


def op_hill(w, op, pen):
    top, start = layer(op, "top", w), layer(op, "start", w, 2)
    step = whole(op.get("step", 2), "step", 1, 50)
    climb(w, op, pen, lambda d: min(top, start + d // step))


def op_mesa(w, op, pen):
    top = layer(op, "top", w)
    climb(w, op, pen, lambda d: min(top, 3 * (d + 1)))


def op_water(w, op, pen):
    cells = {c for c in region(w, op) if w.can_edit(*c)}
    if not cells:
        raise TerraError("That water lies wholly on ground that cannot be edited.")
    banks = {(x + dx, y + dy) for x, y in cells for dx, dy in DIRS.values()} - cells
    if op.get("layer") is None:
        lv = min(max(0, w.h(*c)) for c in cells | banks)
    else:
        lv = layer(op, "layer", w)
    for c in cells:
        pen.put(*c, WATER, lv)
    for c in banks:
        if w.h(*c) < lv:
            pen.put(*c, LAND, lv)
    pen.keep = cells | {c for c in banks if w.h(*c) == lv}


def op_cascade(w, op, pen):
    ax, ay = (whole(n, "at", 0, 1000) for n in numbers(op.get("at"), "at", 2))
    d = str(op.get("dir", "S")).upper()
    if d not in DIRS:
        raise TerraError("dir must be N, E, S or W.")
    dx, dy = DIRS[d]
    top, bottom = layer(op, "top", w), layer(op, "bottom", w, 1)
    drop = top - bottom
    if drop < 1:
        raise TerraError("A cascade's top must be above its bottom.")
    width = whole(op.get("width", 3), "width", 1, 40)
    least = -(-drop // 3)
    steps = whole(op.get("steps", least), "steps", 1, 9)
    if not least <= steps <= drop:
        raise TerraError(f"A drop of {drop} layers needs {least} to {drop} steps, because one fall drops at most 3.")
    tread = whole(op.get("tread", 2), "tread", 1, 40)
    run, pool = whole(op.get("run", 4), "run", 1, 100), whole(op.get("pool", 4), "pool", 1, 100)
    levels = [top - round(drop * s / steps) for s in range(steps + 1)]
    lengths = [run] + [tread] * (steps - 1) + [pool]
    left = -(width // 2)
    along = 1 - run
    rows = [(None, levels[0])] + [(1, lv) for lv, n in zip(levels, lengths) for _ in range(n)] + [(None, levels[-1])]
    along -= 1
    for flows, lv in rows:
        for s in range(left - 1, left + width + 1):
            x, y = ax + dx * along + abs(dy) * s, ay + dy * along + abs(dx) * s
            wet = flows and left <= s < left + width
            closing = along > 0 and flows is None
            if closing and w.h(x, y) >= lv:
                continue
            if not w.can_edit(x, y):
                raise TerraError(f"The cascade reaches ({x},{y}), which cannot be edited. Move or shorten it.")
            pen.put(x, y, WATER if wet else LAND, lv)
            pen.keep.add((x, y))
        along += 1


def op_road(w, op, pen):
    style = op.get("style", "dirt")
    if not isinstance(style, str) or style not in things.ROADS:
        raise TerraError(f"style must be one of {', '.join(things.ROADS)}.")
    code = things.ROADS[style]
    if code == things.AUTO_FARM:
        raise TerraError("Use style=farm to lay persistent plots.")
    taken = {cell for i in w.items if not things.accepts_road(i, code) for cell in things.tiles(*things.body(i))}
    left = things.farm_limit(w) - sum(r in things.FARMS for r in w.road)
    for x, y in sorted(region(w, op), key=lambda c: (c[1], c[0])):
        new_plot = code in things.FARMS and w.road[y*w.width+x] not in things.FARMS
        if (x, y) in taken or not things.road_fits(w, x, y) or (new_plot and left <= 0):
            pen.refused += 1
        elif w.road[y * w.width + x] != things.ROADS[style]:
            left -= new_plot
            w.road[y * w.width + x] = code
            pen.changed.add((x, y))


def op_place(w, op, pen):
    kind = op.get("item")
    if not isinstance(kind, str) or kind not in things.KINDS:
        raise TerraError("Unknown item. Search with terra catalog or terra_catalog.")
    color = op.get("color")
    if color is not None and color not in things.COLORS:
        raise TerraError(f"color must be one of {', '.join(things.COLORS)}.")
    span = op.get("span")
    if span is not None:
        if things.KINDS[kind].category != "bridge":
            raise TerraError("span is only for a bridge.")
        span = whole(span, "span", 3, 6)

    def coordinate(n):
        half = whole(n * 2, "twice the coordinate", 0, 2000)
        return half / 2 if half % 2 else half // 2

    if "at" in op:
        if not isinstance(op["at"], (list, tuple)) or not op["at"]:
            raise TerraError("at needs a coordinate or list of coordinates.")
        spots = [tuple(coordinate(n) for n in p) for p in points(op["at"] if isinstance(op["at"][0], (list, tuple)) else [op["at"]], "at", 1)]
    else:
        dx, dy = (whole(n, "every", 1, 100) for n in numbers(op.get("every", [2, 2]), "every", 2))
        cells = region(w, op)
        x0, y0 = min(x for x, _ in cells), min(y for _, y in cells)
        spots = sorted((c for c in cells if (c[0] - x0) % dx == 0 and (c[1] - y0) % dy == 0), key=lambda c: (c[1], c[0]))
    placer, why = things.Placer(w), {}
    for x, y in spots:
        no = placer.add(kind, x, y, things.parse_turn(op["turn"]) if "turn" in op else None, color, span, op.get("stage"))
        if no:
            why[no] = why.get(no, 0) + 1
        else:
            pen.changed.add((x, y))
    pen.reasons = why


def op_remove(w, op, pen):
    what = op.get("what", "all")
    if what not in ("all", "objects", "roads"):
        raise TerraError('what must be "all", "objects" or "roads".')
    cells = region(w, op)
    if what != "roads":
        gone = [i for i in w.items if any(c in cells for c in things.tiles(*things.body(i)))]
        for i in gone:
            if things.kind_for(i).family == "crop":
                index = int(i["y"]) * w.width + int(i["x"])
                if w.road[index] == things.AUTO_FARM:
                    w.road[index] = 0
        ids = {i["id"] for i in gone}
        w.items = [i for i in w.items if i["id"] not in ids]
        pen.changed |= {(i["x"], i["y"]) for i in gone}
        w.refresh()
    if what != "objects":
        crops = {(i["x"], i["y"]) for i in w.items if things.kind_for(i).family == "crop"}
        for x, y in cells:
            if (x, y) not in crops and w.road[y * w.width + x]:
                w.road[y * w.width + x] = 0
                pen.changed.add((x, y))


HELP = HELP.replace("THINGS", "\n".join(f"  {n:<9}{k.w}x{k.h}, {k.load:g}  {things.ALIASES[n]}" for n in things.ALIASES for k in [things.KINDS[n]])).replace("COLORNAMES", " ".join(things.COLORS))

def op_upgrade(w, op, pen):
    stage = op.get("stage")
    if not isinstance(stage, str) or stage not in things.STAGES:
        raise TerraError("Choose a player house stage.")
    home = next((i for i in w.items if things.catalog_id(i) == things.ALIASES["home"]), None)
    if not home:
        raise TerraError("Place your player house first.")
    x, y = planning.door(home)
    home["stage"] = stage
    u, v = planning.door(home)
    home["x"] += x-u
    home["y"] += y-v
    w.refresh()
    pen.changed.add((x,y))


def op_profile(w, op, pen):
    value = op["arbor"] if "arbor" in op else w.arbor
    w.arbor = None if value is None else planning.integer(value, "arbor", 1, 40)
    if w.arbor and sum(things.catalog_id(i) in things.CABINS for i in w.items) > 10:
        raise TerraError("Game mode has space for ten neighbor sites.")


def op_corner(w, op, pen):
    x, y = planning.point(w, op.get("at"))
    target = op.get("target")
    index = y*w.width+x
    if target not in ("land", "road") or (target == "road" and (not w.road[index] or w.road[index] in things.FARMS)):
        raise TerraError("Choose a paved road or a land corner.")
    corner = planning.integer(op.get("corner"), "corner", 0, 3)
    if target == "land":
        dx, dy = [(-1,-1), (1,-1), (1,1), (-1,1)][corner]
        def surface(a, b):
            return w.h(a,b) - .5 * int(w.kind[b*w.width+a] == WATER)
        if (not w.can_edit(x,y) or w.kind[index] == WATER or
                any(not w.inside(a,b) or surface(a,b) >= w.h(x,y)
                    for a,b in [(x+dx,y), (x,y+dy), (x+dx,y+dy)])):
            raise TerraError("Click the exposed land corner at a cliff or water's edge.")
    key = f"{target}:{index}"
    bits = w.corners.pop(key, 0) ^ (1 << corner)
    if bits:
        w.corners[key] = bits
    pen.changed.add((x,y))


OPS = {"fill": (op_fill, "raise"), "raise": (op_raise, "raise"), "lower": (op_lower, "lower"), "clear": (op_clear, "lower"),
       "hill": (op_hill, "raise"), "mesa": (op_mesa, "raise"), "water": (op_water, "both"), "cascade": (op_cascade, "both"),
       "road": (op_road, "none"), "place": (op_place, "none"), "remove": (op_remove, "none")}
KEYS = {"op", "support", "except", "width", *SHAPES}
OWN = {"fill": {"layer"}, "raise": {"by"}, "lower": {"by"}, "clear": set(), "hill": {"top", "start", "step"}, "mesa": {"top"},
       "water": {"layer"}, "cascade": {"at", "dir", "top", "bottom", "steps", "tread", "run", "pool"},
       "road": {"style"}, "place": {"item", "at", "every", "color", "turn", "span", "stage"}, "remove": {"what"}}


OPS.update({name: (planning.generate, "none") for name in planning.OPTIONS})
OWN.update(planning.OPTIONS)
OPS.update(upgrade=(op_upgrade, "none"), corner=(op_corner, "none"), profile=(op_profile, "none"))
OWN.update(upgrade={"stage"}, corner={"at", "target", "corner"}, profile={"arbor"})
OPS["stamp"] = (editor.stamp, "none")
OWN["stamp"] = {"blueprint", "at", "turn"}
HELP += """
SMART TOOLS
  town        layout=village|country|riverside|hamlets seed=1 stage=villa on cleared Hexia/Taffeh
  upgrade     stage=villa    resize the player house around its entrance
  profile     arbor=1..40 for game mode or null for creative
  corner      target=land|road at=[x,y] corner=0..3 clockwise from NW
  place       item=home stage=starter|small|charming|bright|villa at=[x,y]
  stamp       blueprint={...} at=[x,y] turn=0   place a captured design, rotated clockwise
  route       start=[x,y] end=[x,y] style=stone crossings=true   connect doors or tiles
  river       start=[x,y] end=[x,y] width=3 seed=1 meander=0.55
  settlement  rect=[x,y,w,h] houses=4 seed=1 style=stone density=0.22
  landscape   rect=[x,y,w,h] top=4 width=3 seed=1 density=0.25
  forest      rect=[x,y,w,h] density=0.38 seed=1
  For settlement and forest choose planting=mixed|garden|orchard|farm.
"""


def apply(w: World, ops: list[dict]) -> list[str]:
    """Run every operation, then judge the result once. Any broken rule undoes them all."""
    if not isinstance(ops, list) or not 1 <= len(ops) <= MAX_OPS:
        raise TerraError(f"Give a list of 1 to {MAX_OPS} operations.")
    before, notes = w.snapshot(), []
    old = {(p.rule, p.x, p.y, p.text) for p in w.check()}
    try:
        for n, op in enumerate(ops, 1):
            if not isinstance(op, dict) or not isinstance(op.get("op"), str) or op["op"] not in OPS:
                raise TerraError(f"Operation {n}: op must be one of {', '.join(OPS)}.")
            name = op["op"]
            unknown = set(op) - KEYS - OWN[name]
            if unknown:
                raise TerraError(f"Operation {n} ({name}): unknown option {', '.join(sorted(unknown))}.")
            run, support = OPS[name]
            support = op.get("support", support)
            if support not in ("raise", "lower", "both", "none"):
                raise TerraError('support must be "raise", "lower", "both" or "none".')
            pen = Pen(w)
            try:
                run(w, op, pen)
            except TerraError as e:
                raise TerraError(f"Operation {n} ({name}): {e}") from None
            if name != "corner" and w.corners:
                for key in list(w.corners):
                    target, index = key.split(":")
                    i = int(index)
                    if (target == "road" and not w.road[i]) or (target == "land" and w.kind[i] == WATER):
                        del w.corners[key]
            cut = w.settle(pen.keep) if support in ("lower", "both") else 0
            built = w.hold_up(pen.keep) if support in ("raise", "both") else 0
            note = f"{n}. {name}: " + (f"{len(pen.changed)} {op['item']} placed" if name == "place" else f"{len(pen.changed)} removed" if name == "remove" else f"{len(pen.changed)} cells changed")
            note += "".join(f", {c} skipped because {r}" for r, c in pen.reasons.items())
            if cut or built:
                note += ", then " + " and ".join(f"{n} {what}" for n, what in ((cut, "lowered"), (built, "raised")) if n) + " for support"
            if pen.refused:
                note += f", {pen.refused} skipped (sand, sea, a slope, a landmark or an object)"
            notes.append(note)
        bad = [p for p in w.check() if (p.rule, p.x, p.y, p.text) not in old]
        if bad:
            raise TerraError("Nothing was changed, because the result breaks the building rules:\n" + describe(bad))
    except Exception:
        w.restore(before)
        raise
    return notes


def describe(problems, most=8) -> str:
    groups = {}
    for p in problems:
        groups.setdefault((p.rule, p.text), []).append((p.x, p.y))
    lines = []
    for (rule, text), at in list(groups.items())[:most]:
        where = " ".join(f"({x},{y})" for x, y in at[:4])
        lines.append(f"- {rule}: {text}. At {where}" + (f" and {len(at) - 4} more" if len(at) > 4 else ""))
    if len(groups) > most:
        lines.append(f"- and {len(groups) - most} more kinds of problem")
    return "\n".join(lines)
