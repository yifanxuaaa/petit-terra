"""Pictures of a map with nothing but the standard library: a top view, a 3D view and plain text."""
from __future__ import annotations

from collections import Counter

import struct
import zlib

from . import things

from .world import DIRS, GRASS, LAND, RIM, SAND, SEA, WATER, TerraError, World

LANDS = [(196, 228, 160), (170, 212, 128), (146, 196, 102), (122, 180, 82), (100, 163, 66),
         (82, 146, 54), (66, 128, 46), (54, 110, 40), (44, 93, 36), (36, 78, 34)]
WATERS = [(120, 190, 240), (128, 197, 244), (136, 204, 247), (145, 210, 249), (154, 216, 250),
          (163, 221, 251), (172, 226, 252), (181, 231, 253), (190, 236, 254), (200, 240, 255)]
GROUND = {SEA: (74, 144, 205), SAND: (250, 224, 150), GRASS: LANDS[0], RIM: (228, 214, 146)}
MARKS = {"center": (240, 150, 178), "harbor": (180, 150, 224)}
FOAM = (232, 246, 255)
FONT = {"0": (7, 5, 5, 5, 7), "1": (2, 6, 2, 2, 7), "2": (7, 1, 7, 4, 7), "3": (7, 1, 7, 1, 7), "4": (5, 5, 7, 1, 1),
        "5": (7, 4, 7, 1, 7), "6": (7, 4, 7, 5, 7), "7": (7, 1, 2, 2, 2), "8": (7, 5, 7, 5, 7), "9": (7, 5, 7, 1, 7)}


def shade(c, f):
    return tuple(max(0, min(255, round(v * f))) for v in c)


class Canvas:
    def __init__(self, w, h, back=(246, 247, 243)):
        self.w, self.h, self.px = w, h, bytearray(bytes(back) * (w * h))

    def rect(self, x, y, w, h, c):
        x0, x1 = max(0, x), min(self.w, x + w)
        if x1 > x0:
            row = bytes(c) * (x1 - x0)
            for q in range(max(0, y), min(self.h, y + h)):
                i = (q * self.w + x0) * 3
                self.px[i:i + len(row)] = row

    def text(self, x, y, s, c=(70, 70, 70), k=2):
        for n, ch in enumerate(s):
            for j, bits in enumerate(FONT[ch]):
                for i in range(3):
                    if bits >> (2 - i) & 1:
                        self.rect(x + (n * 4 + i) * k, y + j * k, k, k, c)

    def png(self) -> bytes:
        def part(tag, data):
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
        raw = b"".join(b"\0" + self.px[y * self.w * 3:(y + 1) * self.w * 3] for y in range(self.h))
        return (b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", self.w, self.h, 8, 2, 0, 0, 0))
                + part(b"IDAT", zlib.compress(raw, 6)) + part(b"IEND", b""))


def area(w: World, crop):
    if crop is None:
        return 0, 0, w.width, w.height
    if not isinstance(crop, (list, tuple)) or len(crop) != 4 or any(isinstance(v, bool) or not isinstance(v, int) for v in crop):
        raise TerraError("region must be four whole numbers: x, y, width, height.")
    x, y, a, b = crop
    x0, y0, x1, y1 = max(0, x), max(0, y), min(w.width, x + a), min(w.height, y + b)
    if x1 <= x0 or y1 <= y0:
        raise TerraError("That region is off the map.")
    return x0, y0, x1 - x0, y1 - y0


def color(w, x, y):
    i = y * w.width + x
    if w.kind[i] == WATER:
        return WATERS[w.level[i]]
    return LANDS[w.level[i]] if w.kind[i] == LAND else GROUND.get(w.zones[i], GROUND[SEA])


def mark_at(w, x, y):
    return next((m["id"] for m in w.landmarks if m["x"] <= x + .5 < m["x"] + m["width"] and m["y"] <= y + .5 < m["y"] + m["height"]), None)


# Plan and isometric views use the same material and object keys as the viewer.
INK = {"tree": (45, 121, 75), "plant": (211, 85, 131), "crop": (164, 180, 44),
       "house": (193, 85, 59), "span": (153, 100, 57), "plain": (97, 85, 119)}
PAVING = [(230, 181, 120), (201, 130, 99), (169, 173, 172), (155, 110, 73)]


def overlays(w):
    """Placement coordinates. The plan applies the half-tile shift at draw time."""
    for index, road in enumerate(w.road):
        if road:
            yield index % w.width, index // w.width, 1, 1, PAVING[things.road_tone(road) - 1], None
    for item in w.items:
        family = things.kind_for(item).family
        yield (*things.body(item), INK.get(family, INK["plain"]), item)


def projection(w):
    """Sample the visible object at each cell for the small isometric and text views."""
    out = {}
    for x, y, a, b, rgb, item in overlays(w):
        for u, v in things.tiles(x, y, a, b):
            if not w.inside(u, v):
                continue
            h = w.h(u, v)
            if item:
                family = things.kind_for(item).family
                if family == "span":
                    h = things.elevation(w, item) if things.model(item) == "bridge" else h
                h += {"house": 1.6, "tree": 1.25, "span": .22}.get(family, .45)
            out[u, v] = (rgb, h, item)
    return out


def top(w: World, crop=None) -> bytes:
    """The plan view. Dark edges are drops; numbers along the sides are cell coordinates."""
    x0, y0, a, b = area(w, crop)
    k = max(4, min(24, 1100 // max(a, b)))
    pad = 30
    c = Canvas(a * k + pad + 6, b * k + pad + 6)
    falls = {(x, y): d for x, y, d in w.falls()}
    for y in range(y0, y0 + b):
        for x in range(x0, x0 + a):
            px, py = pad + (x - x0) * k, pad + (y - y0) * k
            m = mark_at(w, x, y)
            c.rect(px, py, k, k, MARKS[m] if m else color(w, x, y))
            h = w.h(x, y)
            line = max(1, k // 6)
            for d, (dx, dy) in DIRS.items():
                if 0 <= w.h(x + dx, y + dy) < h:
                    foam = falls.get((x, y)) == d
                    t = max(2, k // 3) if foam else line
                    ink = FOAM if foam else shade(color(w, x, y), .55)
                    c.rect(px + (k - t if dx > 0 else 0), py + (k - t if dy > 0 else 0), t if dx else k, t if dy else k, ink)
            if k >= 18 and h > 0 and not m:
                c.text(px + (k - 6 * len(str(h + 1))) // 2, py + k // 2 - 5, str(h + 1), (30, 50, 30))
    for x, y, width, height, ink, item in overlays(w):
        left, right = max(x0, x + .5), min(x0 + a, x + .5 + width)
        upper, lower = max(y0, y + .5), min(y0 + b, y + .5 + height)
        if left >= right or upper >= lower:
            continue
        px, py = pad + round((left - x0) * k), pad + round((upper - y0) * k)
        dx, dy = round((right - left) * k), round((lower - upper) * k)
        c.rect(px, py, dx, dy, shade(ink, .65) if item else ink)
        if item and min(dx, dy) > 2:
            c.rect(px + 1, py + 1, dx - 2, dy - 2, ink)
            if things.kind_for(item).family == "house":
                c.rect(px + 1, py + dy // 2, dx - 2, 1, shade(ink, 1.4))
    gap = 5 if k >= 18 else 10 if k >= 8 else 20
    for x in range(x0, x0 + a):
        if x % gap == 0:
            c.rect(pad + (x - x0) * k, pad - 6, 1, 6, (110, 110, 110))
            c.text(pad + (x - x0) * k - 4, 8, str(x))
    for y in range(y0, y0 + b):
        if y % gap == 0:
            c.rect(pad - 6, pad + (y - y0) * k, 6, 1, (110, 110, 110))
            c.text(0, pad + (y - y0) * k - 4, str(y))
    return c.png()


def iso(w: World, crop=None, turn=0) -> bytes:
    """The 3D view. turn=0-3 rotates the camera a quarter circle each time."""
    if isinstance(turn, bool) or turn not in (0, 1, 2, 3):
        raise TerraError("turn must be 0, 1, 2 or 3.")
    x0, y0, a, b = area(w, crop)
    U, V = (a, b) if turn % 2 == 0 else (b, a)
    back = [lambda u, v: (x0 + u, y0 + v), lambda u, v: (x0 + v, y0 + b - 1 - u),
            lambda u, v: (x0 + a - 1 - u, y0 + b - 1 - v), lambda u, v: (x0 + a - 1 - v, y0 + u)][turn]
    q = max(2, min(12, 600 // (U + V) * 2 // 2))
    half, rise = 2 * q, max(3, round(q * 1.6))
    c = Canvas((U + V) * half + 20, (U + V) * q + 11 * rise + 24)
    ox, oy = V * half + 10, 11 * rise + 6
    falls = {(x, y, d) for x, y, d in w.falls()}

    features = projection(w)

    def tall(u, v):
        if not (0 <= u < U and 0 <= v < V):
            return -1
        x, y = back(u, v)
        if (x, y) in features:
            return features[x, y][1]
        return w.h(x, y) + (1.2 if mark_at(w, x, y) else 0)

    for v in range(V):
        for u in range(U):
            x, y = back(u, v)
            h, m = tall(u, v), mark_at(w, x, y)
            tone = features[x, y][0] if (x, y) in features else MARKS[m] if m else color(w, x, y)
            cx, cy = ox + (u - v) * half, oy + (u + v) * q - round(h * rise)
            for dy in range(2 * q):
                n = (dy + 1 if dy < q else 2 * q - dy) * 2
                c.rect(cx - n, cy + dy, 2 * n, 1, tone)
            for du, dv, f in ((0, 1, .78), (1, 0, .62)):
                low = tall(u + du, v + dv)
                if low >= h:
                    continue
                nx, ny = back(u + du, v + dv)
                d = next(k for k, t in DIRS.items() if t == (nx - x, ny - y))
                deep = round((h - max(low, -.6)) * rise)
                face = FOAM if (x, y, d) in falls else shade((176, 150, 116) if w.kind[y * w.width + x] == LAND and not m else tone, f)
                for s in range(half):
                    px = cx - half + s if dv else cx + half - 1 - s
                    c.rect(px, cy + q + s // 2, 1, deep, face)
    return c.png()


def text(w: World, crop=None) -> str:
    """Two characters a cell: 'd ' land on layer d (A = 10), 'd~' water, '. ' sand, '  ' sea, '##' landmark."""
    x0, y0, a, b = area(w, crop)
    step = max(1, -(-max(a, b) // 60))
    xs, ys = range(x0, x0 + a, step), range(y0, y0 + b, step)
    lines = [f"One mark is {step}x{step} cells." if step > 1 else "One mark is one cell.",
             "     " + "".join(f"{x:<10}" for x in xs[::5])]
    features = projection(w)
    counts = Counter()
    for x, y, width, height, ink, item in overlays(w):
        if x < x0 + a and y < y0 + b and x + width > x0 and y + height > y0:
            counts[item["kind"] if item else things.ROAD_IDS[w.road[y * w.width + x]]] += 1
    for y in ys:
        row = ""
        for x in xs:
            i = y * w.width + x
            d = "123456789A"[w.level[i]]
            if (x, y) in features:
                item = features[x, y][2]
                row += d + (item["kind"][0].upper() if item else "=")
                continue
            row += ("##" if mark_at(w, x, y) else d + "~" if w.kind[i] == WATER else d + " " if w.kind[i] == LAND
                    else {SEA: "  ", GRASS: "1 "}.get(w.zones[i], ". "))
        lines.append(f"{y:>4} {row}".rstrip())
    if counts:
        lines.append("Roads (=) and objects: " + ", ".join(f"{kind} x{n}" for kind, n in counts.items()))
    return "\n".join(lines)
