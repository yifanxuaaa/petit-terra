"""Numeric placement data and the stable names used by existing plans.

catalog.csv contains only interoperability fields from PetitMaker's catalog.
The first four paving codes are part of Petit Terra's original save format.
"""
import csv
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Kind:
    w: float
    h: float
    load: float
    category: str
    limit: int
    rotate: bool
    traits: frozenset[str]

    @property
    def family(self):
        return {"building": "house", "facility": "house", "bridge": "span", "ramp": "span",
                "flora": "plant", "tree": "tree", "crop": "crop"}.get(self.category, "plain")


def number(value):
    v = float(value)
    return int(v) if v.is_integer() else v


with Path(__file__).with_name("catalog.csv").open(encoding="utf-8") as f:
    CATALOG = {r["id"]: Kind(number(r["width"]), number(r["height"]), float(r["load"]), r["category"],
                              int(r["limit"]), bool(int(r["rotate"])), frozenset(r["traits"].split()))
               for r in csv.DictReader(f)}

ALIASES = {
    "home": "building-myhouse", "house": "building-forest-cabin", "shop": "facility-shop",
    "gallery": "facility-pavilion", "tree": "tree-mango", "fruit": "tree-apple", "pine": "tree-fir",
    "flower": "flower-daisy", "bush": "shrub", "hedge": "decoration-hedge-fence", "crop": "crop-carrot",
    "fence": "decoration-darkwood-fence", "lamp": "decoration-laneway-streetlamp",
    "bench": "furniture-park-bench", "fountain": "decoration-floradise-wishing-fountain",
    "bridge": "bridge-light-wood", "ramp": "ramp-light-stair",
}
CABINS = [ALIASES["house"]] + [c for c in CATALOG if c.endswith("-cabin") and c != ALIASES["house"] and CATALOG[c].category == "building"]
KINDS = {k: v for k, v in CATALOG.items() if v.category != "road"}
KINDS.update({k: CATALOG[v] for k, v in ALIASES.items()})
UNKNOWN = Kind(1, 1, 0, "unknown", 0, False, frozenset())
ROAD_IDS = [None, "path-rustic-dirt", "path-simple-brick", "path-cobblestone", "path-farmland", "path-farmland-crop"]
ROAD_IDS += sorted(k for k, v in CATALOG.items() if v.category == "road" and k not in ROAD_IDS)
ROADS = {name: i for i, name in enumerate(ROAD_IDS) if i}
ROADS.update(dirt=1, brick=2, stone=3, farm=4)
FARMS = {4, 5}
AUTO_FARM = 5


def search(query="", offset=0, limit=40):
    """A bounded catalog page for the CLI and assistants."""
    if not isinstance(query, str) or type(offset) is not int or offset < 0 or type(limit) is not int or not 1 <= limit <= 100:
        from .world import TerraError
        raise TerraError("Catalog needs a text query, nonnegative offset and limit from 1 to 100.")
    matches = [cid for cid, k in CATALOG.items() if query.lower() in f"{cid} {k.category}"]
    rows = []
    for cid in matches[offset:offset+limit]:
        k = CATALOG[cid]
        rows.append(dict(id=cid, category=k.category, size=[k.w, k.h], load=k.load, rotate=k.rotate,
                         traits=sorted(k.traits), maxCount=k.limit or None))
    return dict(total=len(matches), offset=offset, items=rows)


def road_tone(code):
    name = ROAD_IDS[code]
    if not code or code <= 4:
        return code
    if code in FARMS:
        return 4
    return 1 if "plantable" in CATALOG[name].traits else 2 if "brick" in name else 3


def catalog_id(item):
    key = item["kind"]
    return item.get("catalog", ALIASES.get(key, key))


def kind_for(item):
    return CATALOG.get(catalog_id(item), UNKNOWN)


def model(item):
    key = item["kind"]
    if key in ALIASES:
        return key
    if key in ALIASES.values():
        return next(k for k, v in ALIASES.items() if v == key)
    category = kind_for(item).category
    if category in ("ramp", "bridge", "tree", "crop"):
        return category
    return {"building": "house", "facility": "shop", "flora": "flower", "greenery": "bush"}.get(category, "generic")
