"""Map files, the built-in planets, and exchange with PetitMaker's JSON format."""
from __future__ import annotations

import hashlib
from contextlib import contextmanager
from uuid import uuid4
import json
import math
import os
import re
import tempfile
from itertools import groupby
from pathlib import Path

from . import editor
from .world import GRASS, LAND, NONE, SAND, SEA, TOP_LAYER, WATER, TerraError, World

ROOT = Path(__file__).resolve().parent.parent
MAPS = Path(os.environ.get("PETIT_TERRA_MAPS", ROOT / "maps"))
PETITMAKER = Path(os.environ.get("PETITMAKER_DIR", ROOT.parent / "PetitMaker"))
PLANETS = {"hexia": "hexia", "taffeh": "tafa", "tafa": "tafa", "island": "island"}
UNDO_LIMIT = 50
CODES = {NONE: "_", LAND: "L", WATER: "W"}


def pack(tokens) -> str:
    return ",".join(f"{n}*{t}" if (n := len(list(g))) > 1 else str(t) for t, g in groupby(tokens))


def unpack(text: str, size: int) -> list[str]:
    out = []
    for part in text.split(","):
        n, star, token = part.partition("*")
        if star and (not n.isdigit() or int(n) > size):
            raise TerraError("The map file has a broken run of cells.")
        count = int(n) if star else 1
        if count < 1 or count > size - len(out):
            raise TerraError("The map file has a broken run of cells.")
        out.extend([token if star else part] * count)
    if len(out) != size:
        raise TerraError("The map file does not hold the right number of cells.")
    return out


def pack_terrain(kind, level):
    return pack(CODES[k] if k == NONE else f"{CODES[k]}{v + 1}" for k, v in zip(kind, level))


def unpack_terrain(text, size):
    kind, level = [], []
    for t in unpack(text, size):
        m = re.fullmatch(r"_|([LW])(10|[1-9])", t)
        if not m:
            raise TerraError(f"The map file has an unknown cell {t[:20]!r}.")
        kind.append(NONE if t == "_" else LAND if m[1] == "L" else WATER)
        level.append(0 if t == "_" else int(m[2]) - 1)
    return kind, level


def read_petitmaker(text, size):
    """PetitMaker cells: t<1 land|2 water>:<height>[:corners][:P patch][:B<real height>].
    Patches are trimmed corners with no mass, so they come back as the block under them."""
    kind, level = [], []
    for t in unpack(text, size):
        k, v = NONE, 0
        if t != "_":
            m = re.fullmatch(r"t([012]):(\d)((?::[A-Z0-9]*)*)(?:\+.*)?", t)
            if not m:
                raise TerraError(f"Unknown PetitMaker cell {t[:20]!r}.")
            k, v = int(m[1]), int(m[2])
            extra = m[3].split(":")
            if "P" in extra:
                base = next((int(e[1:]) for e in extra if re.fullmatch(r"B\d", e)), v - 1)
                k, v = (LAND, base) if base > 0 else (NONE, 0)
            if k == NONE or (k == LAND and v == 0):
                k, v = NONE, 0
        kind.append(k)
        level.append(v)
    return kind, level


def island():
    """A plain stand-in planet for when PetitMaker's planet files are not there."""
    W, H = 169, 140
    zones = []
    for y in range(H):
        for x in range(W):
            edge = min(x, y, W - 1 - x, H - 1 - y) + 1.5 * math.sin(x / 7) + 1.5 * math.sin(y / 9)
            zones.append(SEA if edge < 3 else SAND if edge < 14 else GRASS)
    marks = [{"id": "center", "x": 79, "y": 64, "width": 20, "height": 27},
             {"id": "harbor", "x": 26.5, "y": 119.5, "width": 16, "height": 20}]
    # The station is coastal. Its north edge touches sand and its south edge is at sea.
    for y in range(119, H):
        for x in range(26, 43):
            zones[y * W + x] = SAND if y == 119 else SEA
    return World("", "island", W, H, zones, landmarks=marks, chunk_origin=(-15, -23))


def planet(name: str, original=False) -> World:
    key = PLANETS.get(str(name).lower())
    if not key:
        raise TerraError("planet must be hexia, taffeh or island.")
    if key == "island":
        return island()
    path = PETITMAKER / "src/config/maps" / f"{key}.json"
    try:
        d = json.loads(path.read_text())
    except FileNotFoundError:
        raise TerraError(f"{path} is missing. Set PETITMAKER_DIR to a PetitMaker checkout, or use planet=island.") from None
    W, H = d["width"], d["height"]
    marks = [{"id": "center" if m["id"] == "__plaza__" else "harbor", **{k: m[k] for k in ("x", "y", "width", "height")}} for m in d["landmarks"]]
    w = World("", key, W, H, [z for row in d["zones"] for z in row], landmarks=marks,
              chunk_origin=(d["chunkGrid"]["origin"]["x"], d["chunkGrid"]["origin"]["y"]))
    kind, level = read_petitmaker(d["cells"], W * H)
    for i in range(W * H) if original else w.locked:
        w.kind[i], w.level[i] = kind[i], level[i]
    if original:
        w.source["cells"] = d["cells"]
    return w


def map_path(name) -> Path:
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", name):
        raise TerraError("A map name uses letters, digits, - and _ (64 at most).")
    return MAPS / f"{name}.json"


def write(path: Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def freeze(w) -> dict:
    return freeze_snapshot(w.snapshot())


def freeze_snapshot(snapshot):
    kind, level, road, items, corners, arbor = snapshot
    return {"terrain": pack_terrain(kind, level), "road": pack(road), "items": items, "corners": corners, "arbor": arbor}


def upgrade_items(w):
    """v1 plans placed bridges from the first gap tile and had one generic cabin."""
    from . import things
    cabins = iter(things.CABINS)
    for item in w.items:
        if item["kind"] == "house":
            item["catalog"] = next(cabins, things.ALIASES["house"])
        elif item["kind"] in ("bridge", "ramp"):
            aligned = things.align(w, item, True, item.get("span"))
            if aligned:
                item.update(aligned)
    w.refresh()


def thaw(w, state):
    # Maps saved before roads and objects existed keep plain terrain text in their undo history.
    state = state if isinstance(state, dict) else {"terrain": state}
    size = w.width * w.height
    w.kind, w.level = unpack_terrain(state["terrain"], size)
    w.road = [int(r) for r in unpack(state["road"], size)] if state.get("road") else [0] * size
    w.items = [dict(i) for i in state.get("items", [])]
    w.corners = dict(state.get("corners", {}))
    w.arbor = state.get("arbor", w.arbor)
    if state.get("legacy"):
        upgrade_items(w)
    else:
        w.refresh()


@contextmanager
def map_lock(path):
    """Serialize the revision check and replace, even across independent CLI processes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.with_suffix(".lock").open("a+b") as lock:
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX)
        yield  # closing releases the lock, including on failure


def fingerprint(path):
    try:
        return hashlib.sha256(path.read_bytes()).digest()
    except FileNotFoundError:
        return None


class Project:
    """One saved map with its undo history."""
    def __init__(self, world: World, undo=None, redo=None):
        self.world, self.undo_stack, self.redo_stack = world, undo or [], redo or []
        self._revision = None
        self.locks = set()

    @property
    def revision(self):
        return self._revision.hex()

    def set_locks(self, layers):
        if not isinstance(layers, list) or not all(type(n) is int and 1 <= n <= self.world.max_layer for n in layers):
            raise TerraError("Choose valid layer numbers.")
        previous, self.locks = self.locks, set(layers)
        try:
            self.save()
        except BaseException:
            self.locks = previous
            raise

    @classmethod
    def create(cls, name, planet_name="hexia", start="flat", max_layer=TOP_LAYER, replace=False, arbor=None):
        prior = fingerprint(map_path(name))
        if prior is not None and not replace:
            raise TerraError(f"A map called {name} already exists. Pick another name.")
        if start not in ("flat", "original"):
            raise TerraError('start must be "flat" or "original".')
        if isinstance(max_layer, bool) or not isinstance(max_layer, int) or not 2 <= max_layer <= TOP_LAYER:
            raise TerraError(f"max_layer must be from 2 to {TOP_LAYER}.")
        w = planet(planet_name, start == "original")
        if (tallest := max(w.level) + 1) > max_layer:
            raise TerraError(f"This planet's original land reaches layer {tallest}. Use start=flat or a higher max_layer.")
        if arbor is not None and (type(arbor) is not int or not 1 <= arbor <= 40):
            raise TerraError("Arbor level must be 1 to 40 or omitted for unlimited plots.")
        w.name, w.max_layer, w.arbor = name, max_layer, arbor
        p = cls(w)
        p._revision = prior
        p.save()
        return p

    @classmethod
    def open(cls, name):
        try:
            raw = map_path(name).read_bytes()
            d = json.loads(raw)
            if d.get("name") != name or d.get("format") != "petit-terra.map":
                raise TerraError("This file does not match the requested map.")
        except FileNotFoundError:
            raise TerraError(f"There is no map called {name}. Maps: {', '.join(names()) or 'none yet'}.") from None
        n = d["width"] * d["height"]
        kind, level = unpack_terrain(d["terrain"], n)
        w = World(d["name"], d["planet"], d["width"], d["height"], [int(z) for z in unpack(d["zones"], n)], kind, level,
                  d["landmarks"], tuple(d["chunk_origin"]), d["max_layer"], [int(r) for r in unpack(d["road"], n)] if d.get("road") else [], d.get("items", []))
        w.source = d.get("source", {})
        w.arbor = d.get("arbor")
        w.corners = d.get("corners", {})
        if d.get("version", 1) == 1:
            upgrade_items(w)
            for state in d["undo"] + d["redo"]:
                if isinstance(state, dict):
                    state["legacy"] = True
        elif d["version"] != 2:
            raise TerraError("This version of Petit Terra cannot read this map.")
        p = cls(w, d["undo"], d["redo"])
        p.locks = set(d.get("lockedLayers", []))
        p._revision = hashlib.sha256(raw).digest()
        return p

    def save(self):
        w = self.world
        path = map_path(w.name)
        data = json.dumps({
            "revision": uuid4().hex, "lockedLayers": sorted(self.locks), "source": w.source,
            "format": "petit-terra.map", "version": 2, "name": w.name, "planet": w.planet, "width": w.width, "height": w.height,
            "max_layer": w.max_layer, "chunk_origin": w.chunk_origin, "landmarks": w.landmarks, "zones": pack(w.zones),
            **freeze(w), "undo": self.undo_stack[-UNDO_LIMIT:], "redo": self.redo_stack}, indent=1)
        with map_lock(path):
            if fingerprint(path) != self._revision:
                raise TerraError("This map changed since it was opened. Reload it and retry the edit.")
            write(path, data)
            self._revision = hashlib.sha256(data.encode()).digest()

    def edit(self, change, dry_run=False):
        """Run change(world); keep the result as one undo step."""
        w = self.world
        before = w.snapshot()
        undo, redo = self.undo_stack, self.redo_stack
        try:
            out = change(w)
            editor.protect(w, before, self.locks)
            if dry_run:
                w.restore(before)
            elif w.snapshot() != before:
                self.undo_stack, self.redo_stack = (undo + [freeze_snapshot(before)])[-UNDO_LIMIT:], []
                self.save()
            return out
        except BaseException:
            w.restore(before)
            self.undo_stack, self.redo_stack = undo, redo
            raise

    def step(self, back=True):
        a, b = (self.undo_stack, self.redo_stack) if back else (self.redo_stack, self.undo_stack)
        if not a:
            raise TerraError(f"There is nothing to {'undo' if back else 'redo'}.")
        w = self.world
        snapshot = w.snapshot()
        before = freeze_snapshot(snapshot)
        try:
            thaw(w, a[-1])
            editor.protect(w, snapshot, self.locks)
            b.append(before)
            taken = a.pop()
            try:
                self.save()
            except BaseException:
                a.append(taken)
                b.pop()
                raise
        except BaseException:
            thaw(w, before)
            raise


def names():
    return sorted(p.stem for p in MAPS.glob("*.json")) if MAPS.exists() else []


def to_petitmaker(w: World) -> Path:
    from .exchange import write as export_map
    return export_map(w)


def from_petitmaker(name, file) -> tuple[Project, int]:
    from .exchange import read
    return read(name, file)
