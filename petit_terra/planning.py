"""Seeded planning operations on the same grid and placement rules used by hand edits."""
from __future__ import annotations

import heapq
import math
import random
from collections import deque
from functools import lru_cache

from . import islands, things
from .world import DIRS, LAND, WATER, TerraError

OPTIONS = {
    "town": {"seed", "layout", "style", "stage"},
    "route": {"start", "end", "style", "crossings"},
    "river": {"start", "end", "width", "seed", "meander"},
    "forest": {"rect", "density", "seed", "planting"},
    "settlement": {"rect", "houses", "style", "seed", "density", "planting"},
    "landscape": {"rect", "seed", "density", "top", "width"},
}


def integer(value, label, low, high):
    if type(value) is not int or not low <= value <= high:
        raise TerraError(f"{label} must be a whole number from {low} to {high}.")
    return value


def point(w, value):
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise TerraError("Give a point as [x,y].")
    return integer(value[0], "x", 0, w.width-1), integer(value[1], "y", 0, w.height-1)


def box(w, rect):
    if not isinstance(rect, (tuple, list)) or len(rect) != 4:
        raise TerraError("Select a rectangle [x,y,width,height].")
    x, y = point(w, rect[:2])
    return x, y, integer(rect[2], "width", 1, w.width-x), integer(rect[3], "height", 1, w.height-y)


def door(i):
    x, y, a, b = things.body(i)
    u, v = [(x+a//2, y+b), (x-1, y+b//2), (x+a//2, y-1), (x+a, y+b//2)][i["turn"]]
    return math.floor(u), math.floor(v)


def buildings(w):
    return [i for i in w.items if things.kind_for(i).family == "house"]


def neighbor(p, d, n=1):
    return p[0] + d[0]*n, p[1] + d[1]*n


def footprint(w):
    solids = set()
    crossings = set()
    for item in w.items:
        k = things.kind_for(item)
        if "rug" in k.traits:
            continue
        (crossings if k.family == "span" else solids).update(things.tiles(*things.body(item)))
    return solids, crossings


def analyze(w):
    """Count entrances reachable from the largest connected stretch of paved path."""
    solids, spans = footprint(w)
    paths = {(i % w.width, i // w.width) for i, r in enumerate(w.road) if r and r not in things.FARMS}
    todo = (paths | spans) - solids
    gates = {i["id"]: door(i) for i in buildings(w)}
    largest, components = set(), 0
    while todo:
        components += 1
        seen = {todo.pop()}
        queue = deque(seen)
        while queue:
            p = queue.popleft()
            for d in DIRS.values():
                q = neighbor(p, d)
                if q in todo:
                    todo.remove(q)
                    queue.append(q)
                    seen.add(q)
        if len(seen) > len(largest):
            largest = seen
    peak = max(things.loads(w).values(), default=0)
    return {"requirements": islands.requirements(w, largest, gates.values(), peak),
            "advice": islands.advice(w), "buildings": len(gates), "disconnected": [list(p) for p in gates.values() if p not in largest],
            "networks": components, "roadCells": len(paths), "peakLoad": round(peak, 2)}


def rate(w, before, report):
    """Compare validated proposals with a transparent, deterministic heuristic."""
    kinds, heights, roads, objects = before[:4]
    work, points = 0, []
    for i, h in enumerate(w.level):
        effort = max(abs(h-heights[i]), int(w.kind[i] != kinds[i])) + (w.road[i] != roads[i])
        if effort:
            work += effort
            points.append((i % w.width, i // w.width))
    old = {i["id"]: i for i in objects}
    for i in w.items:
        if old.pop(i["id"], None) != i:
            points.append((i["x"], i["y"]))
            work += 1
    work += len(old)
    # Compare the mass of changes on either side of the middle of each axis.
    balance = 1
    if points:
        for axis in zip(*points):
            midpoint = (min(axis)+max(axis))/2
            balance -= abs(sum((p > midpoint)-(p < midpoint) for p in axis))/(2*len(axis))
    access = 1-len(report["disconnected"])/max(1, report["buildings"])
    spare = max(0, 1-report["peakLoad"]/things.CHUNK_LOAD)
    score = 40*access + 20*balance + 20*spare + 20/(1+work/500)
    return dict(score=round(score, 1), work=work, balance=round(100*balance), access=round(100*access),
                peakLoad=report["peakLoad"])


def candidates(project, op, count=3):
    """Rank consecutive seeds. Every trial starts from the same unmodified project."""
    from .shapes import apply
    if not isinstance(op, dict) or op.get("op") not in ("forest", "river", "settlement", "landscape", "town"):
        raise TerraError("Compare a seeded forest, river, settlement, landscape or town.")
    seed = integer(op.get("seed", 1), "seed", 0, 2147483647)
    before = project.world.snapshot()
    valid, rejected = [], []
    for index in range(integer(count, "count", 1, 8)):
        proposal = dict(op, seed=(seed+index) % 2147483648)

        def trial(w):
            apply(w, [proposal])
            return rate(w, before, analyze(w))

        try:
            valid.append(dict(op=proposal, **project.edit(trial, dry_run=True)))
        except TerraError as error:
            rejected.append(dict(seed=proposal["seed"], reason=str(error)))
    return dict(ranked=sorted(valid, key=lambda r: -r["score"]), rejected=rejected)


def pathfind(start, end, neighbors):
    """A* with optional crossing edges. Reconstruct both the tiles and crossing placements."""
    best, back = {start: 0}, {}
    queue = [(0, 0, start)]
    while queue:
        _, g, p = heapq.heappop(queue)
        if g != best[p]:
            continue
        if p == end:
            result = [(end, None)]
            while p != start:
                p, edge = back[p]
                result.append((p, edge))
            return result[::-1]
        for q, cost, edge in neighbors(p):
            score = g + cost
            if score < best.get(q, math.inf):
                best[q], back[q] = score, (p, edge)
                h = abs(q[0]-end[0]) + abs(q[1]-end[1])
                heapq.heappush(queue, (score+h, score, q))
    raise TerraError("No continuous route fits here. Try different endpoints or clear a wider corridor.")


def paving(op):
    code = things.ROADS.get(str(op.get("style", "stone")))
    if not code or code in things.FARMS:
        raise TerraError("Pick a road surface other than farmland.")
    return code


def route(w, op, pen):
    code = paving(op)
    solids, spans = footprint(w)
    placer = things.Placer(w)

    def endpoint(key):
        p = point(w, op.get(key))
        for item in buildings(w):
            if p in things.tiles(*things.body(item)):
                return door(item)
        return p

    @lru_cache(None)
    def dry(p):
        return (w.inside(*p) and p not in solids and p not in spans and
                w.road[p[1]*w.width+p[0]] not in things.FARMS and things.road_fits(w, *p))

    start, end = endpoint("start"), endpoint("end")
    if not all(dry(p) or p in spans for p in (start, end)):
        raise TerraError("Route endpoints need clear, level ground or a building with an open entrance.")

    def neighbors(p):
        for d in DIRS.values():
            q = neighbor(p, d)
            if q in spans or dry(q):
                yield q, 1 if q in spans or w.road[q[1]*w.width+q[0]] else 1.45, None
                if not op.get("crossings", True) or w.h(*neighbor(p, d, 4)) == w.h(*p):
                    continue
            if not op.get("crossings", True) or p in spans or q in solids or not w.inside(*q):
                continue
            # A crossing starts after this paving tile and lands just before the next.
            for length in (3, 4, 5, 6, 7):
                far = neighbor(p, d, length+1)
                if not dry(far):
                    continue
                a, b = w.h(*p), w.h(*far)
                ramp = length == 3
                if (ramp and abs(a-b) != 1) or (not ramp and a != b):
                    continue
                x, y = neighbor(p, d, 1 if sum(d) > 0 else length)
                turn = list(DIRS.values()).index(d)
                if ramp and a > b:
                    turn = (turn+2) % 4
                obj = dict(id=placer.next, kind="ramp-plank" if ramp else "bridge-plank", x=x, y=y, turn=turn)
                if not ramp:
                    obj["span"] = length-1
                if not things.problem(w, obj, *placer.maps):
                    yield far, length+5, obj

    for (x, y), obj in pathfind(start, end, neighbors):
        if obj:
            why = placer.add(obj["kind"], obj["x"], obj["y"], obj["turn"], span=obj.get("span"))
            if why:
                raise TerraError(why)
            pen.changed.update(things.tiles(*things.body(w.items[-1])))
        if (x, y) not in spans and not w.road[y*w.width+x]:
            w.road[y*w.width+x] = code
            pen.changed.add((x, y))


def rng_for(op):
    return random.Random(integer(op.get("seed", 1), "seed", 0, 2147483647))


def decimal(value, key):
    if type(value) not in (int, float) or not 0 <= value <= 1:
        raise TerraError(f"{key} must be between zero and one.")
    return value


def river(w, op, pen):
    """Route a channel around protected footprints. Step down at the source when needed."""
    from .shapes import op_cascade
    start, end = point(w, op.get("start")), point(w, op.get("end"))
    width = integer(op.get("width", 3), "width", 1, 7)
    meander = decimal(op.get("meander", .55), "meander")
    if start == end or w.h(*start) < w.h(*end):
        raise TerraError("Choose a distinct downstream point at or below the source.")
    level = w.h(*end)
    drop = w.h(*start)-level
    if drop:
        dx, dy = end[0]-start[0], end[1]-start[1]
        direction = ("E" if dx > 0 else "W") if abs(dx) >= abs(dy) else ("S" if dy > 0 else "N")
        steps = math.ceil(drop/3)
        run = 2*steps + width
        if max(abs(dx), abs(dy)) < run + width:
            raise TerraError("Move the outlet farther away to fit the waterfall.")
        op_cascade(w, dict(at=start, dir=direction, top=level+drop+1, bottom=level+1,
                           width=width, run=2, pool=width+2, tread=2), pen)
        start = neighbor(start, DIRS[direction], run)
    radius = width / 2
    kernel = [(x, y) for x in range(-(width//2), width-width//2)
              for y in range(-(width//2), width-width//2)
              if math.hypot(x + (.5 if width%2 == 0 else 0), y + (.5 if width%2 == 0 else 0)) <= radius]

    @lru_cache(None)
    def fits(p):
        for d in kernel:
            x, y = neighbor(p, d)
            if not w.can_edit(x, y) or (x, y) in pen.keep and w.h(x, y) != level:
                return False
            if any(w.road[b*w.width+a] for b in (y-1, y) for a in (x-1, x)):
                return False
            if w.h(x, y) < level:
                return False
        return True

    if not fits(start) or not fits(end):
        raise TerraError("The channel needs clear banks at each endpoint. Try a narrower river.")
    dx, dy = end[0]-start[0], end[1]-start[1]
    length = math.hypot(dx, dy)
    phase = rng_for(op).random() * math.tau

    def neighbors(p):
        for d in DIRS.values():
            q = neighbor(p, d)
            if fits(q):
                x, y = q[0]-start[0], q[1]-start[1]
                t = (x*dx + y*dy) / length**2
                offset = (y*dx - x*dy) / length
                bend = math.sin(math.pi*t)*math.sin(phase + math.tau*t)*meander*min(14, length/4)
                yield q, 1 + .45*abs(offset-bend) + 2*(w.h(*q)-level), None

    cells = {neighbor(p, d) for p, _ in pathfind(start, end, neighbors) for d in kernel}
    for p in cells:
        pen.put(*p, WATER, level)
    for p in cells:
        for d in DIRS.values():
            q = neighbor(p, d)
            if w.h(*q) < level:
                pen.put(*q, LAND, level)
    pen.keep.update(cells)
    w.settle(pen.keep)
    w.hold_up(pen.keep)


def plant(w, area, rng, density, pen, planting="mixed"):
    if planting not in ("mixed", "garden", "orchard", "farm"):
        raise TerraError("Planting must be mixed, garden, orchard or farm.")
    x, y, a, b = area
    placer = things.Placer(w)
    clear = {door(i) for i in buildings(w)}
    centers = [(rng.randrange(a), rng.randrange(b)) for _ in range(max(2, min(20, a*b//90)))]
    for v in range(b):
        for u in range(a):
            p = (x+u, y+v)
            if p in clear or w.road[p[1]*w.width+p[0]]:
                continue
            if planting == "orchard" and (u % 3 or v % 3):
                continue
            if planting == "farm" and v % 4 == 3:
                continue
            spread = min((u-c)**2+(v-d)**2 for c, d in centers) if planting == "mixed" else 0
            if rng.random() >= density * (.24 + .76 * math.exp(-spread/36)):
                continue
            if planting == "mixed":
                kind = rng.choice(("tree", "tree", "pine", "fruit", "flower", "bush"))
            else:
                kind = {"garden": "flower" if u % 3 else "bush", "farm": "crop", "orchard": "fruit"}[planting]
            color = rng.choice(("pink", "yellow", "white", "purple")) if kind == "flower" else None
            if not placer.add(kind, *p, color=color):
                pen.changed.add(p)


def forest(w, op, pen):
    plant(w, box(w, op.get("rect")), rng_for(op), decimal(op.get("density", .38), "density"), pen, op.get("planting", "mixed"))


def settlement(w, op, pen):
    """Lay two rows of cabins facing a promenade, a plaza and individual front paths."""
    x, y, a, b = box(w, op.get("rect"))
    rng, code = rng_for(op), paving(op)
    count = integer(op.get("houses", 4), "houses", 1, 11)
    if a < 12 or b < 19:
        raise TerraError("A settlement needs at least 12 × 19 tiles.")
    mid = y + b//2
    center = x + a//2
    cx = center + rng.randint(-min(2, a//8), min(2, a//8))
    slots = [(u, side) for u in range(x+2+rng.randrange(2), x+a-4, 6) for side in (-1, 1)]
    rng.shuffle(slots)
    slots.sort(key=lambda s: abs(s[0]+2-cx) + rng.random()*6)
    placer = things.Placer(w)
    occupied, spans = footprint(w)
    def can_pave(p):
        return (p not in occupied and p not in spans and things.road_fits(w, *p)
                and w.road[p[1]*w.width+p[0]] not in things.FARMS)

    plaza = {(cx+u, mid+v) for u in range(-2, 3) for v in range(-1, 2)}
    if not all(map(can_pave, plaza)):
        raise TerraError("The central plaza needs an open, flat 5 × 3 patch.")
    paved = set(plaza)
    built = 0
    for u, side in slots:
        distance = rng.randint(3, min(5, b//2-5))
        v = mid-distance-5 if side == -1 else mid+distance+1
        if v < y or v+5 > y+b:
            continue
        lane = {(u+2, mid+side*i) for i in range(distance+1)}
        lane.update((j, mid) for j in range(min(cx, u+2), max(cx, u+2)+1))
        if not all(map(can_pave, lane)):
            continue
        if placer.add("house", u, v, 0 if side < 0 else 2, rng.choice(("red", "blue", "teal", "brown", "orange"))):
            continue
        paved.update(lane)
        pen.changed.add((u, v))
        built += 1
        if built == count:
            break
    if built != count:
        raise TerraError(f"Only {built} of {count} cabins fit. Select a larger flat area or request fewer houses.")
    for u, v in paved:
        w.road[v*w.width+u] = code
    pen.changed.update(paved)
    plant(w, (x, y, a, b), rng, decimal(op.get("density", .22), "density"), pen, op.get("planting", "mixed"))


def landscape(w, op, pen):
    """A terraced spring, downhill cascade, river, lake and mixed woodland."""
    from .shapes import op_hill, op_water
    x, y, a, b = box(w, op.get("rect"))
    if a < 26 or b < 32:
        raise TerraError("Select at least 26 × 32 tiles for a landscape.")
    rng = rng_for(op)
    top = integer(op.get("top", min(4, w.max_layer)), "top", 2, w.max_layer)
    radius = min(17, (a-6)//2, (b-12)//2)
    width = integer(op.get("width", 3), "width", 1, 5)
    cx = rng.randint(x+radius+2, x+a-radius-3)
    cy = y+radius+2
    end = [rng.randint(x+6, x+a-7), y+b-7]
    op_hill(w, dict(op="hill", circle=[cx, cy, radius], top=top, step=max(1, radius//top)), pen)
    if w.h(cx, cy) != top-1 or w.h(*end) != 0:
        raise TerraError("The spring and lake need unoccupied ground. Try another area.")
    op_water(w, dict(op="water", circle=[*end, 4], layer=1), pen)
    river(w, dict(start=[cx, cy], end=end, width=width, seed=op.get("seed", 1), meander=.9), pen)
    plant(w, (x, y, a, b), rng, decimal(op.get("density", .25), "density"), pen)


def generate(w, op, pen):
    name = op["op"]
    if set(op) - OPTIONS[name] - {"op"}:
        raise TerraError(f"Options for {name}: {', '.join(sorted(OPTIONS[name]))}.")
    before = w.snapshot()
    if name == "route" and type(op.get("crossings", True)) is not bool:
        raise TerraError("crossings must be true or false.")
    {"route": route, "river": river, "forest": forest, "landscape": landscape,
     "town": islands.town, "settlement": settlement}[name](w, op, pen)
    if "rect" in op:
        x, y, a, b = box(w, op["rect"])
        for i in range(w.width*w.height):
            if not (x <= i % w.width < x+a and y <= i // w.width < y+b):
                if (w.kind[i], w.level[i], w.road[i]) != (before[0][i], before[1][i], before[2][i]):
                    raise TerraError("Supporting terrain would leave the selected region.")
    if not pen.changed and name != "route":
        raise TerraError("Nothing fits this selection. Try more open land or a larger area.")
