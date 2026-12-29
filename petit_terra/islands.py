"""Progression, island requirements and habitat recommendations."""
from collections import Counter

from . import things
from .world import CHUNK_LOAD, DIRS, WATER, TerraError


def capacity(arbor):
    return 10 if arbor is None else 6 + sum(arbor >= n for n in (17, 24, 28, 31))


def approaches(w):
    """Stop at the nearest buildable road tile on the inland side of each landmark."""
    gates = {}
    for m in w.landmarks:
        x = int(m["x"] + m["width"]/2)
        for y in range(int(m["y"])-1, max(-1, int(m["y"])-25), -1):
            if things.road_fits(w, x, y):
                gates[m["id"]] = (x, y)
                break
    return gates


def requirements(w, network, doors, peak):
    counts = Counter(map(things.catalog_id, w.items))
    houses = sum(counts[k] for k in things.CABINS)
    gates = approaches(w)
    marks = Counter(m["id"] for m in w.landmarks)
    connected = bool(doors) and all(p in network for p in doors)
    checks = dict(square=marks["center"] == 1, harbor=marks["harbor"] == 1,
                  player=counts[things.ALIASES["home"]] == 1,
                  shop=counts[things.ALIASES["shop"]] == 1,
                  museum=counts[things.ALIASES["gallery"]] == 1,
                  neighbors=houses == 10, entrances=connected, load=peak <= CHUNK_LOAD+1e-7)
    return dict(checks=checks, neighbors=houses, capacity=capacity(w.arbor),
                reserved=max(0, houses-capacity(w.arbor)),
                approaches={key: p in network for key, p in gates.items()})


def advice(w):
    # Largest same-layer water square ending at each cell, in a single scan.
    side = [0]*len(w.kind)
    low = high = wide = pool = False
    for i, k in enumerate(w.kind):
        if k != WATER:
            continue
        x, y = i % w.width, i // w.width
        side[i] = 1
        if x and y:
            side[i] += min(side[j] if w.level[j] == w.level[i] else 0
                           for j in (i-1, i-w.width, i-w.width-1))
        if side[i] >= 6:
            if w.level[i] >= 2:
                high = True
            else:
                low = True
        wide |= side[i] >= 3
    for x, y, d in w.falls():
        dx, dy = DIRS[d]
        if w.kind[(y+dy)*w.width+x+dx] == WATER:
            pool = True
            break
    plots = sum(r in things.FARMS for r in w.road)
    crops = sum(things.kind_for(i).family == "crop" for i in w.items)
    return dict(lowland=low, mountain=high, wideWater=wide, pool=pool,
                plots=plots, crops=crops, emptyPlots=plots-crops, batches=(plots+5)//6,
                plotLimit=things.farm_limit(w) if w.arbor is not None else None)


# Each pair of lots faces a footpath. The native cabin is 4 × 5, so both
# orientations below occupy 5 × 4 without changing the catalog or old saves.
LOTS = {
    "village": [(32,50), (32,64), (32,73), (55,64), (55,73)],
    "riverside": [(55,63), (55,71), (55,79), (32,53), (32,68)],
    "country": [(30,37), (40,74), (60,98), (116,62), (130,93)],
    "hamlets": [(33,52), (33,63), (111,55), (111,66), (111,77)],
}


def town(w, op, pen):
    from . import planning as plan, shapes
    if (w.planet not in ("hexia", "tafa") or (w.width,w.height) != (169,140)
            or w.items or any(w.road) or any(k and i not in w.locked for i,k in enumerate(w.kind))):
        raise TerraError("Start a new cleared Hexia or Taffeh to plan a complete island. Existing maps are preserved.")
    layout = op.get("layout", "village")
    if layout not in LOTS or w.max_layer < 5:
        raise TerraError("Choose a supported neighborhood and allow at least five layers.")
    rng = plan.rng_for(op)
    gates = approaches(w)
    if not {"center", "harbor"} <= gates.keys():
        raise TerraError("Both landmark approaches are required.")
    placer = things.Placer(w)

    def place(kind, x, y, turn=0, **options):
        why = placer.add(kind, x, y, turn, **options)
        if why:
            raise TerraError(f"{kind} at {x},{y} needs a new site ({why}).")
        pen.changed.add((x,y))

    # Reserve the largest upgrade through landscaping, then shrink around its door.
    place("home", 48, 53, stage="villa", color="red")
    place("shop", 65, 51, color="teal")
    place("gallery", 74, 52, color="blue")
    for x, y in LOTS[layout]:
        for u, turn in ((x-5,3), (x+9,1)):
            place("house", u, y, turn, color=rng.choice(("orange","brown","red","teal","blue")))

    # Shape the headwaters and outlet inside the reserved river corridor.
    shapes.op_hill(w, dict(circle=[60,32,16], top=5, step=2), pen)
    shapes.op_cascade(w, dict(at=[60,33], top=5, width=3, tread=3, pool=13), pen)
    shapes.op_water(w, dict(circle=[60,27,5], layer=5), pen)
    shapes.op_water(w, dict(rect=[59,31,3,2], layer=5), pen)
    shapes.op_water(w, dict(rect=[59,49,3,36], layer=1), pen)
    shapes.op_water(w, dict(ellipse=[60,87,6,5], layer=1), pen)
    w.settle()
    w.hold_up()
    if len(w.falls()) != 6:
        raise TerraError("The two waterfall steps need unobstructed banks.")
    shapes.op_fill(w, dict(rect=[101,34,15,10], layer=2), pen)
    place("ramp",107,43)
    place("bridge",58,59,1,span=3)
    style = op.get("style", "brick")
    def link(a,b):
        plan.route(w, dict(start=a, end=b, style=style, crossings=False), pen)
    link((44,59), (89,59))
    link((89,59), gates["center"])
    link((89,59), (107,46))
    link((107,42), (107,37))
    link((44,59), gates["harbor"])
    # Join the nearest already connected path, never routing through another house.
    for item in plan.buildings(w):
        x,y = plan.door(item)
        targets = [(i%w.width,i//w.width) for i,r in enumerate(w.road) if r]
        link((x,y), min(targets, key=lambda p: abs(x-p[0])+abs(y-p[1])))
    for y in (58,61):
        for x in (56,63):
            if not w.road[y*w.width+x]:
                placer.add("lamp",x,y)
    for x,y in ((46,55),(56,54),(64,54),(72,55),(79,55),(55,63),(64,63),(53,47),(68,47)):
        if not w.road[y*w.width+x]:
            placer.add("tree",x,y,color="pink")
    for y in (97,98,100,101):
        for x in range(78,84):
            place("crop",x,y)
    plan.plant(w,(101,34,15,9),rng,.32,pen,"garden")
    plan.plant(w,(43,49,38,24),rng,.19,pen,"garden")
    for rect in ((24,24,55,79),(85,22,56,35),(103,60,38,49),(32,103,58,12)):
        plan.plant(w,rect,rng,.105,pen)
    if op.get("stage", "villa") != "villa":
        shapes.op_upgrade(w, op, pen)
    result = plan.analyze(w)["requirements"]
    if not all(result["checks"].values()) or not all(result["approaches"].values()):
        raise TerraError("The plan leaves an entrance or landmark disconnected.")
