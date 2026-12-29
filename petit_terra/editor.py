"""Selection geometry, portable stamps and transaction-level layer protection."""
from . import planning, things
from .world import LAND, WATER, TerraError


def changed_layers(w, before):
    """Check the final diff, including automatic support, road and crossing edits."""
    kinds, heights, roads, items = before
    layers = set()
    for i, h in enumerate(w.level):
        if h != heights[i] or kinds[i] != w.kind[i] or roads[i] != w.road[i]:
            layers.update(range(min(h, heights[i])+1, max(h, heights[i])+2))
    old = {i["id"]: i for i in items}
    new = {i["id"]: i for i in w.items}
    for key in old.keys() | new.keys():
        if old.get(key) == new.get(key):
            continue
        for index, levels in ((old, heights), (new, w.level)):
            if key in index:
                layers.update(levels[y*w.width+x]+1 for x, y in things.under(index[key]) if w.inside(x, y))
    return layers


def protect(w, before, locks):
    blocked = changed_layers(w, before).intersection(locks) if locks else set()
    if blocked:
        raise TerraError("Locked layer " + ", ".join(map(str, sorted(blocked))) + ". Unlock it before editing.")


def capture(w, rect):
    x, y, a, b = planning.box(w, rect)
    objects, paving, terrain = [], [], []
    base = min(w.h(u, v) for u, v in things.tiles(x, y, a, b))
    for u, v in things.tiles(x, y, a, b):
        n = v*w.width+u
        if w.kind[n] and n not in w.locked:
            terrain.append([u-x, v-y, w.kind[n], w.level[n]-base])
        if w.road[n] and w.road[n] != things.AUTO_FARM:
            paving.append([u-x, v-y, things.ROAD_IDS[w.road[n]]])
    for i in w.items:
        u, v, width, height = things.body(i)
        if x <= u and y <= v and u+width <= x+a and v+height <= y+b:
            objects.append(dict(item=i["kind"], x=u-x, y=v-y, turn=i["turn"],
                                color=i.get("color"), span=i.get("span")))
    if not (objects or paving or terrain):
        raise TerraError("Select some terrain, paving or whole objects first.")
    return dict(version=1, size=[a, b], terrain=terrain, roads=paving, objects=objects)


def paste(w, op, pen):
    """Place a sparse blueprint relative to the destination. A partial stamp is never kept."""
    stamp = op.get("blueprint")
    if not isinstance(stamp, dict) or stamp.get("version") != 1:
        raise TerraError("Expected a version 1 blueprint.")
    x, y = planning.point(w, op.get("at"))
    turn = things.parse_turn(op.get("turn", 0))
    if not isinstance(stamp.get("size"), list) or len(stamp["size"]) != 2:
        raise TerraError("Invalid blueprint size.")
    a, b = [planning.integer(n, "side", 1, 256) for n in stamp["size"]]
    width, height = (b, a) if turn % 2 else (a, b)
    if x+width > w.width or y+height > w.height:
        raise TerraError("The blueprint would leave the map.")
    for key in ("terrain", "roads", "objects"):
        if not isinstance(stamp.get(key), list) or len(stamp[key]) > 4*a*b:
            raise TerraError(f"Invalid blueprint {key}.")

    def rotate(u, v, dx=1, dy=1):
        if not all(type(p) in (float, int) and p*2 % 1 == 0 for p in (u, v)):
            raise TerraError("Invalid blueprint coordinates.")
        if not (0 <= u <= a-dx and 0 <= v <= b-dy):
            raise TerraError("A blueprint entry is outside its frame.")
        for side in (b, a, b)[:turn]:
            u, v, dx, dy = side-v-dy, u, dy, dx
        return x+u, y+v

    base = w.h(x, y)
    for u, v, kind, rise in stamp["terrain"]:
        p, q = rotate(u, v)
        lv = base+planning.integer(rise, "rise", 0, 9)
        if (type(p) is not int or type(q) is not int or kind not in (LAND, WATER)
                or lv >= w.max_layer or not w.can_edit(p, q)):
            raise TerraError(f"Cannot place terrain at ({p},{q}).")
        pen.put(p, q, kind, lv)
    for u, v, style in stamp["roads"]:
        p, q = rotate(u, v)
        if (type(p) is not int or type(q) is not int or style not in things.ROADS
                or not things.road_fits(w, p, q) or things.ROADS[style] == things.AUTO_FARM):
            raise TerraError(f"Cannot place road at ({p},{q}).")
        w.road[q*w.width+p] = things.ROADS[style]
        pen.changed.add((p, q))
    placer = things.Placer(w)
    for obj in stamp["objects"]:
        name, span = obj["item"], obj.get("span")
        if name not in things.KINDS or obj.get("color") not in (None, *things.COLORS):
            raise TerraError("Unknown blueprint object or color.")
        k = things.KINDS[name]
        if k.category == "bridge":
            planning.integer(span, "span", 3, 6)
        elif span is not None:
            raise TerraError("Only bridges take a span.")
        old = things.parse_turn(obj.get("turn", 0))
        size = things.size(dict(kind=name, span=span, turn=old))
        p, q = rotate(obj["x"], obj["y"], *size)
        orientation = (old+turn) % 4 if k.rotate or k.family == "span" else 0
        reason = placer.add(name, p, q, orientation, obj.get("color"), span)
        if reason:
            raise TerraError(f"{name} at ({p},{q}): {reason}")
        placed = w.items[-1]
        if (placed["x"], placed["y"]) != (p, q) or placed.get("span") != span:
            raise TerraError("The crossing would move away from its blueprint.")
        pen.changed.add((p, q))


def stamp(w, op, pen):
    try:
        paste(w, op, pen)
    except (TypeError, ValueError, KeyError, IndexError, OverflowError):
        raise TerraError("Malformed blueprint.") from None
