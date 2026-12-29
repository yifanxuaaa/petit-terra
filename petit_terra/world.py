"""The terrain model and the game's building rules.

Every cell is a column: ground, land or water, with a height. Inside this module heights count
levels above the ground (0-9). Everything a person or Claude sees uses the game's layer number,
which starts at 1 for the ground, so layer = height + 1.
"""
from __future__ import annotations

from dataclasses import dataclass, field

NONE, LAND, WATER = 0, 1, 2
SEA, SAND, GRASS, RIM = 0, 1, 2, 4
TOP_LAYER = 10
CHUNK_LOAD = 10000
DIRS = {"N": (0, -1), "E": (1, 0), "S": (0, 1), "W": (-1, 0)}
AROUND = [(dx, dy) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dx or dy]


class TerraError(Exception):
    """A request that cannot be done, with a reason worth showing to the user."""


@dataclass
class Problem:
    rule: str
    x: int
    y: int
    text: str


@dataclass
class World:
    name: str
    planet: str
    width: int
    height: int
    zones: list[int]
    kind: list[int] = field(default_factory=list)
    level: list[int] = field(default_factory=list)
    landmarks: list[dict] = field(default_factory=list)
    chunk_origin: tuple[int, int] = (0, 0)
    max_layer: int = TOP_LAYER
    road: list[int] = field(default_factory=list)
    items: list[dict] = field(default_factory=list)
    arbor: int | None = None
    corners: dict = field(default_factory=dict)
    source: dict = field(default_factory=dict, repr=False)

    def __post_init__(self):
        n = self.width * self.height
        self.kind = self.kind or [NONE] * n
        self.level = self.level or [0] * n
        self.road = self.road or [0] * n
        if not len(self.zones) == len(self.kind) == len(self.level) == len(self.road) == n:
            raise TerraError("The map data does not match its size.")
        self.locked = self._locked()
        self.refresh()

    def refresh(self):
        """Note the terrain under every object; the game will not reshape it until the object is moved."""
        from .things import under
        self.occupied = {b * self.width + a for i in self.items for a, b in under(i)}

    def on_landmark(self, x, y, a, b):
        return any(x < m["x"] + m["width"] and x + a > m["x"] and y < m["y"] + m["height"] and y + b > m["y"] for m in self.landmarks)

    def _locked(self) -> set[int]:
        # Terrain sits half a cell up and left of the object grid, so a landmark also covers
        # the terrain column just past its right side and the row just past its bottom.
        out = set()
        for m in self.landmarks:
            x0, y0, x1, y1 = m["x"], m["y"], m["x"] + m["width"], m["y"] + m["height"]
            for y in range(max(0, int(y0) - 1), min(self.height, int(y1) + 2)):
                for x in range(max(0, int(x0) - 1), min(self.width, int(x1) + 2)):
                    if x - .5 < x1 and x + .5 > x0 and y - .5 < y1 and y + .5 > y0:
                        out.add(y * self.width + x)
        return out

    def inside(self, x, y):
        return 0 <= x < self.width and 0 <= y < self.height

    def h(self, x, y) -> int:
        """Height at a cell; -1 off the map."""
        return self.level[y * self.width + x] if self.inside(x, y) else -1

    def is_grass(self, x, y):
        return self.inside(x, y) and self.zones[y * self.width + x] == GRASS

    def on_grass(self, x, y) -> bool:
        """Terrain overhangs its upper and left neighbours by half a cell, so they need grass too."""
        return all(self.is_grass(x - dx, y - dy) for dx in (0, 1) for dy in (0, 1))

    def can_edit(self, x, y) -> bool:
        i = y * self.width + x
        return self.inside(x, y) and self.on_grass(x, y) and i not in self.locked and i not in self.occupied

    def put(self, x, y, kind, level) -> bool:
        """Set one column. Returns False where the ground cannot be built on."""
        if not self.can_edit(x, y):
            return False
        i = y * self.width + x
        if kind == LAND and level == 0:
            kind = NONE
        self.kind[i], self.level[i] = kind, level
        return True

    def snapshot(self):
        return self.kind[:], self.level[:], self.road[:], [dict(i) for i in self.items], dict(self.corners), self.arbor

    def restore(self, snap):
        self.kind, self.level, self.road = snap[0][:], snap[1][:], snap[2][:]
        self.items = [dict(i) for i in snap[3]]
        self.corners, self.arbor = dict(snap[4]), snap[5]
        self.refresh()

    # Rules -------------------------------------------------------------------------------

    def _capped(self, x, y, lv, dx, dy) -> bool:
        """Follow water along an edge until land; it must be land exactly at the water's level."""
        while True:
            x, y = x + dx, y + dy
            if not self.inside(x, y):
                return False
            i = y * self.width + x
            if self.level[i] != lv or self.kind[i] == NONE:
                return False
            if self.kind[i] == LAND:
                return True

    def falls(self):
        """Every waterfall face as (x, y, direction)."""
        out = []
        W = self.width
        for i, k in enumerate(self.kind):
            if k != WATER or self.level[i] == 0:
                continue
            x, y, lv = i % W, i // W, self.level[i]
            for d, (dx, dy) in DIRS.items():
                if 0 <= self.h(x + dx, y + dy) < lv and self._capped(x, y, lv, dy, dx) and self._capped(x, y, lv, -dy, -dx):
                    out.append((x, y, d))
        return out

    def check(self) -> list[Problem]:
        W, H, kind, level = self.width, self.height, self.kind, self.level
        out: list[Problem] = []
        for i, k in enumerate(kind):
            if k == NONE:
                continue
            x, y, lv = i % W, i // W, level[i]
            if not self.on_grass(x, y):
                out.append(Problem("ground", x, y, "terrain needs grass under it and on its upper and left sides"))
            if lv + 1 > self.max_layer:
                out.append(Problem("height", x, y, f"layer {lv + 1} is above the limit of {self.max_layer}"))
            if k == LAND:
                if lv >= 4 and any(self.h(x + dx, y + dy) < lv - 3 for dx, dy in AROUND):
                    out.append(Problem("support", x, y, f"layer {lv + 1} needs all 8 cells around it at layer {lv - 2} or higher"))
                continue
            for dx, dy in DIRS.values():
                n = self.h(x + dx, y + dy)
                if n >= lv:
                    continue
                if n < 0:
                    out.append(Problem("water", x, y, "water runs off the edge of the map"))
                    break
                if not (self._capped(x, y, lv, dy, dx) and self._capped(x, y, lv, -dy, -dx)):
                    out.append(Problem("water", x, y, f"water on layer {lv + 1} spills: it needs land at exactly layer {lv + 1} on both sides of the drop"))
                    break
        for x, y, d in self.falls():
            dx, dy = DIRS[d]
            here = self.h(x + dx, y + dy)
            # The falling edge and its two caps all look down on one flat row.
            if any(self.h(x + dx + s * abs(dy), y + dy + s * abs(dx)) != here for s in (-1, 1)):
                out.append(Problem("landing", x, y, "the row below a waterfall, caps included, must be one level"))
        if self.items or any(self.road):
            from .things import check
            out += check(self)
        return out

    # Support -----------------------------------------------------------------------------

    def hold_up(self, keep=frozenset()) -> int:
        """Raise land around high ground until it is supported, leaving the cells in `keep` alone.
        Returns the cells raised."""
        changed = set()
        for lv in range(9, 3, -1):
            for i in [i for i, v in enumerate(self.level) if v == lv and self.kind[i] == LAND]:
                x, y = i % self.width, i // self.width
                for dx, dy in AROUND:
                    a, b = x + dx, y + dy
                    if (a, b) not in keep and 0 <= self.h(a, b) < lv - 3 and self.kind[b * self.width + a] != WATER and self.put(a, b, LAND, lv - 3):
                        changed.add((a, b))
        return len(changed)

    def settle(self, keep=frozenset()) -> int:
        """Lower land that is too high for what surrounds it, leaving the cells in `keep` alone.
        Returns the cells lowered."""
        changed = set()
        todo = [i for i, v in enumerate(self.level) if v >= 4 and self.kind[i] == LAND]
        while todo:
            i = todo.pop()
            x, y = i % self.width, i // self.width
            if (x, y) in keep or self.kind[i] != LAND or self.level[i] < 4:
                continue
            most = max(3, 3 + min(max(0, self.h(x + dx, y + dy)) for dx, dy in AROUND))
            if self.level[i] > most and self.put(x, y, LAND, most):
                changed.add(i)
                todo += [(y + dy) * self.width + x + dx for dx, dy in AROUND if self.inside(x + dx, y + dy)]
        return len(changed)

    def stats(self) -> dict:
        land, water = {}, {}
        for k, v in zip(self.kind, self.level):
            if k:
                d = land if k == LAND else water
                d[v + 1] = d.get(v + 1, 0) + 1
        return {"grass_cells": self.zones.count(GRASS), "land_cells_by_layer": dict(sorted(land.items())),
                "water_cells_by_layer": dict(sorted(water.items())), "waterfall_cells": len(self.falls()),
                "road_cells": sum(1 for r in self.road if r), "objects": len(self.items)}
