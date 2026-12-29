import http.client
import json
import os
import random
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from petit_terra import mcp_server, render, shapes, store, things, viewer  # noqa: E402
from petit_terra.world import GRASS, LAND, NONE, WATER, TerraError, World  # noqa: E402

HAS_PLANETS = (store.PETITMAKER / "src/config/maps/hexia.json").exists()


def field(rows):
    """A small grass map from text: digits are land layers, a-j water on layers 1-10. A grass rim is added."""
    H, W = len(rows) + 4, len(rows[0]) + 4
    w = World("t", "island", W, H, [GRASS] * (W * H))
    for y, row in enumerate(rows, 2):
        for x, c in enumerate(row, 2):
            i = y * W + x
            if c.isdigit():
                w.level[i] = int(c) - 1
                w.kind[i] = LAND if w.level[i] else NONE
            else:
                w.kind[i], w.level[i] = WATER, ord(c) - 97
    return w


def broken(rows):
    return {p.rule for p in field(rows).check()}


class Rules(unittest.TestCase):
    def test_support(self):
        self.assertEqual(broken(["4"]), set())
        self.assertEqual(broken(["5"]), {"support"})
        self.assertEqual(broken(["222", "252", "222"]), set())
        self.assertEqual(broken(["222", "252", "221"]), {"support"})
        self.assertEqual(broken(["222", "262", "222"]), {"support"})

    def test_water(self):
        self.assertEqual(broken(["a"]), set())
        self.assertEqual(broken(["b"]), {"water"})
        self.assertEqual(broken(["222", "2b2", "222"]), set())
        self.assertEqual(broken(["222", "2b2"]), set(), "a capped edge is a waterfall")
        self.assertEqual(broken(["222", "2b3"]), {"water"}, "a taller bank does not cap water")

    def test_landing_is_level(self):
        self.assertEqual(broken(["333", "3c3", "2b2", "222"]), set())
        self.assertIn("landing", broken(["333", "3c3", "2b1", "222"]))

    def test_height_limit(self):
        w = field(["333"])
        w.max_layer = 2
        self.assertEqual({p.rule for p in w.check()}, {"height"})

    @unittest.skipUnless(HAS_PLANETS, "needs the PetitMaker planets")
    def test_the_games_own_planets_break_no_rule(self):
        for name in ("hexia", "taffeh"):
            self.assertEqual(store.planet(name, original=True).check(), [], name)


class Shapes(unittest.TestCase):
    def setUp(self):
        self.w = store.island()

    def refused(self, *ops, text=""):
        before = self.w.snapshot()
        with self.assertRaisesRegex(TerraError, text):
            shapes.apply(self.w, list(ops))
        self.assertEqual(self.w.snapshot(), before, "a refused edit must change nothing")

    def test_every_shape_covers_cells(self):
        for s in ({"rect": [40, 40, 5, 4]}, {"circle": [40, 40, 5]}, {"ellipse": [40, 40, 6, 3]}, {"ring": [40, 40, 8, 5]},
                  {"polygon": [[30, 30], [50, 30], [40, 50]]}, {"line": [[30, 30], [50, 44]], "width": 3}, {"heart": [40, 40, 16]},
                  {"star": [40, 40, 9, 5]}, {"blob": [40, 40, 9, 7]}, {"mask": {"at": [40, 40], "rows": ["#.#", ".#."]}}):
            self.assertGreater(len(shapes.region(self.w, s)), 2, s)
        self.assertEqual(len(shapes.region(self.w, {"rect": [40, 40, 5, 4], "except": {"rect": [40, 40, 2, 4]}})), 12)

    def test_heart_width(self):
        xs = [x for x, _ in shapes.region(self.w, {"heart": [60, 40, 26]})]
        self.assertAlmostEqual(max(xs) - min(xs) + 1, 26, delta=3)

    def test_mesa_reaches_the_top_layer(self):
        shapes.apply(self.w, [{"op": "mesa", "circle": [40, 40, 9], "top": 10}])
        self.assertEqual(self.w.h(40, 40), 9)

    def test_cascade_splits_big_drops(self):
        shapes.apply(self.w, [{"op": "cascade", "at": [120, 40], "dir": d, "top": 8, "bottom": 1} for d in "S"])
        self.assertGreaterEqual(len(self.w.falls()), 9)
        self.refused({"op": "cascade", "at": [60, 40], "top": 8, "bottom": 1, "steps": 2}, text="at most 3")

    def test_cascade_in_every_direction_through_a_hill(self):
        for d in "NESW":
            w = store.island()
            shapes.apply(w, [{"op": "hill", "circle": [120, 45, 24], "top": 8, "step": 2}, {"op": "cascade", "at": [120, 45], "dir": d, "top": 8, "bottom": 2}])
            self.assertEqual({f[2] for f in w.falls()}, {d})

    def test_all_or_nothing(self):
        self.refused({"op": "fill", "rect": [40, 40, 5, 5], "layer": 3}, {"op": "water", "rect": [41, 41, 1, 1], "layer": 9, "support": "none"}, text="support")

    def test_bad_requests(self):
        self.refused({"op": "explode"}, text="op must be")
        self.refused({"op": "fill", "rect": [40, 40, 5, 5]}, text="needs layer")
        self.refused({"op": "fill", "rect": [40, 40, 5, 5], "layer": 11}, text="1 to 10")
        self.refused({"op": "fill", "rect": [40, 40, 5, 5], "layer": 2, "colour": 1}, text="unknown option colour")
        self.refused({"op": "fill", "layer": 2}, text="exactly one shape")
        self.refused({"op": "fill", "circle": [40, 40, float("nan")], "layer": 2}, text="number")
        self.refused({"op": "fill", "rect": [900, 900, 2, 2], "layer": 2}, text="no cells")

    def test_landmarks_stay(self):
        before = [(self.w.kind[i], self.w.level[i]) for i in sorted(self.w.locked)]
        notes = shapes.apply(self.w, [{"op": "fill", "rect": [60, 50, 60, 60], "layer": 3}])
        self.assertIn("skipped", notes[0])
        self.assertEqual([(self.w.kind[i], self.w.level[i]) for i in sorted(self.w.locked)], before)

    def test_random_building_never_breaks_a_rule(self):
        rng, done = random.Random(7), 0
        for _ in range(12):
            w = store.planet("hexia", rng.random() < .5) if HAS_PLANETS else store.island()
            for _ in range(12):
                x, y, r = rng.randint(20, 150), rng.randint(15, 120), rng.randint(3, 16)
                shape = rng.choice([{"circle": [x, y, r]}, {"blob": [x, y, r, rng.randint(1, 99)]}, {"rect": [x, y, r, r]}, {"star": [x, y, r]}])
                op = rng.choice([{"op": "hill", "top": rng.randint(2, 10), "step": rng.randint(1, 3)}, {"op": "mesa", "top": rng.randint(2, 10)}, {"op": "water"},
                                 {"op": "water", "layer": rng.randint(1, 10)}, {"op": "clear"}, {"op": "lower", "by": 2}, {"op": "raise", "by": 2}, {"op": "fill", "layer": rng.randint(1, 10)}])
                before = w.snapshot()
                try:
                    shapes.apply(w, [{**op, **shape}])
                    done += 1
                    self.assertEqual(w.check(), [])
                except TerraError:
                    self.assertEqual(w.snapshot(), before)
        self.assertGreater(done, 70, "most random edits should land")
        print(f"\nrandom building: {done} of 144 edits landed", file=sys.stderr)


class Files(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        old, store.MAPS = store.MAPS, Path(self.dir.name)
        self.addCleanup(setattr, store, "MAPS", old)

    def test_save_undo_redo(self):
        p = store.Project.create("a", "island")
        flat = p.world.snapshot()
        p.edit(lambda w: shapes.apply(w, [{"op": "hill", "circle": [40, 40, 9], "top": 5}]))
        hill = p.world.snapshot()
        q = store.Project.open("a")
        self.assertEqual(q.world.snapshot(), hill)
        q.step()
        self.assertEqual(store.Project.open("a").world.snapshot(), flat)
        q.step(back=False)
        self.assertEqual(store.Project.open("a").world.snapshot(), hill)
        with self.assertRaises(TerraError):
            store.Project.create("a", "island")

    def test_dry_run_saves_nothing(self):
        p = store.Project.create("a", "island")
        p.edit(lambda w: shapes.apply(w, [{"op": "fill", "circle": [40, 40, 4], "layer": 3}]), dry_run=True)
        self.assertNotIn(LAND, store.Project.open("a").world.kind)

    def test_names_cannot_leave_the_folder(self):
        for bad in ("../x", "a/b", "", ".hidden", "a" * 65, None):
            with self.assertRaises(TerraError):
                store.map_path(bad)

    @unittest.skipUnless(HAS_PLANETS, "needs the PetitMaker planets")
    def test_petitmaker_round_trip(self):
        p = store.Project.create("a", "taffeh", "original")
        q, left = store.from_petitmaker("b", store.to_petitmaker(p.world))
        self.assertEqual((q.world.snapshot(), left), (p.world.snapshot(), 0))

    def test_pictures(self):
        w = store.island()
        shapes.apply(w, [{"op": "cascade", "at": [50, 40], "top": 6, "bottom": 1}])
        for png in (render.top(w), render.top(w, [40, 30, 25, 25]), *(render.iso(w, turn=t) for t in range(4)), render.iso(w, [40, 30, 25, 25])):
            self.assertTrue(png.startswith(b"\x89PNG"))
        self.assertIn("6~", render.text(w, [40, 30, 25, 25]))

    def test_roads_and_objects(self):
        w = store.planet("island")
        x, y = next((x, y) for y in range(w.height) for x in range(w.width) if all(w.is_grass(x + i, y + j) and w.can_edit(x + i, y + j) for i in range(24) for j in range(16)))
        put = lambda *ops: shapes.apply(w, list(ops))
        put({"op": "fill", "layer": 2, "rect": [x + 12, y, 12, 16]}, {"op": "road", "rect": [x, y, 24, 2]})
        road = lambda a, b: w.road[(y + b) * w.width + x + a]
        self.assertEqual([road(a, 0) for a in (0, 10, 11, 12)], [1, 1, 0, 1])  # no road across the step
        put({"op": "place", "item": "ramp", "at": [x + 10, y + 4], "turn": "E"}, {"op": "place", "item": "house", "at": [x + 1, y + 4], "color": "blue"},
            {"op": "place", "item": "tree", "rect": [x, y + 3, 8, 9]}, {"op": "water", "rect": [x + 14, y + 8, 4, 6]}, {"op": "place", "item": "bridge", "at": [x + 14, y + 9], "turn": "E", "span": 3})
        kinds = [i["kind"] for i in w.items]
        self.assertEqual([kinds.count(k) for k in ("ramp", "house", "bridge")], [1, 1, 1])
        self.assertEqual(w.check(), [])
        trees = [(i["x"], i["y"]) for i in w.items if i["kind"] == "tree"]
        self.assertTrue(trees and all(max(abs(a - c), abs(b - d)) > 1 for a, b in trees for c, d in trees if (a, b) != (c, d)))
        before = w.level[:]
        put({"op": "raise", "rect": [x + 2, y + 5, 2, 2]})
        self.assertEqual(w.level, before)  # the land under a house stays
        put({"op": "place", "item": "fruit", "rect": [x + 18, y + 2, 6, 14], "every": [1, 1]}, {"op": "place", "item": "shop", "rect": [x, y, 24, 16], "every": [1, 1]})
        self.assertLessEqual(max(things.loads(w).values()), 10000)
        put({"op": "remove", "rect": [x, y, 24, 16]})
        self.assertEqual((w.items, any(w.road)), ([], False))

    def test_objects_survive_saving_and_undo(self):
        p = store.Project.create("b", "island")
        x, y = next((i % p.world.width, i // p.world.width) for i in range(len(p.world.zones)) if things.road_fits(p.world, i % p.world.width, i // p.world.width))
        p.edit(lambda w: shapes.apply(w, [{"op": "road", "rect": [x, y, 1, 1]}]))
        p.edit(lambda w: shapes.apply(w, [{"op": "remove", "rect": [x, y, 1, 1]}, {"op": "place", "item": "flower", "color": "red", "at": [x, y]}]))
        w = store.Project.open("b").world
        self.assertEqual((w.items[0]["kind"], sum(w.road)), ("flower", 0))
        q = store.Project.open("b")
        q.step()
        self.assertEqual((q.world.items, sum(q.world.road)), ([], 1))
        q.step(back=False)
        self.assertEqual(len(q.world.items), 1)

    @unittest.skipUnless(HAS_PLANETS, "needs the PetitMaker planets")
    def test_garden_town_example(self):
        w = store.planet("hexia")
        shapes.apply(w, json.loads((ROOT / "examples" / "garden-town.json").read_text()))
        kinds = [i["kind"] for i in w.items]
        self.assertEqual([kinds.count(k) for k in ("bridge", "ramp", "house", "home", "shop")], [2, 7, 9, 1, 1])
        self.assertEqual(w.check(), [])

    def test_viewer(self):
        p = store.Project.create("a", "island")
        server = viewer.ThreadingHTTPServer(("127.0.0.1", 0), viewer.Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def get(path, host="127.0.0.1"):
            c = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=10)
            c.request("GET", path, headers={"Host": host})
            r = c.getresponse()
            body = r.read()
            c.close()
            return r.status, body

        self.assertEqual(json.loads(get("/api/maps")[1]), ["a"])
        d = json.loads(get("/api/map/a")[1])
        self.assertEqual({len(d[k]) for k in ("zones", "kind", "level")}, {d["width"] * d["height"]})
        self.assertEqual(get("/api/map/a?since=" + d["stamp"])[0], 204)
        p.edit(lambda w: shapes.apply(w, [{"op": "mesa", "circle": [40, 40, 9], "top": 10}]))
        status, body = get("/api/map/a?since=" + d["stamp"])
        self.assertEqual((status, json.loads(body)["level"].count("9") > 0), (200, True))
        self.assertIn(b"Petit Terra", get("/")[1])
        for path in ("/../petit_terra/cli.py", "/%2e%2e/README.md", "/api/map/..%2fx", "/api/map/none"):
            self.assertEqual(get(path)[0], 404, path)
        self.assertEqual(get("/api/maps", "evil.example")[0], 403)

    def test_mcp_session(self):
        msgs = [("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}), ("tools/list", {}),
                ("tools/call", {"name": "terra_new", "arguments": {"map": "m", "planet": "island"}}),
                ("tools/call", {"name": "terra_build", "arguments": {"map": "m", "ops": [{"op": "mesa", "circle": [40, 40, 8], "top": 7}]}}),
                ("tools/call", {"name": "terra_build", "arguments": {"map": "m", "ops": [{"op": "fill", "circle": [40, 40, 8], "layer": 99}]}}),
                ("tools/call", {"name": "terra_look", "arguments": {"map": "m"}}), ("nope", {})]
        lines = [json.dumps({"jsonrpc": "2.0", "id": i, "method": m, "params": p}) for i, (m, p) in enumerate(msgs)]
        lines[1:1] = [json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}), "not json"]
        out = subprocess.run([str(ROOT / "terra"), "mcp"], input="\n".join(lines) + "\n", capture_output=True, text=True, timeout=60,
                             env={**os.environ, "PETIT_TERRA_MAPS": self.dir.name})
        self.assertEqual(out.stderr, "")
        replies = [json.loads(x) for x in out.stdout.splitlines()]
        self.assertEqual(replies.pop(1)["error"]["code"], -32700)
        self.assertEqual([r["id"] for r in replies], list(range(7)))
        self.assertEqual(replies[0]["result"]["serverInfo"]["name"], "petit-terra")
        self.assertEqual(len(replies[1]["result"]["tools"]), len(mcp_server.TOOLS))
        self.assertIn("Saved", replies[3]["result"]["content"][0]["text"])
        self.assertTrue(replies[4]["result"]["isError"])
        self.assertEqual(replies[5]["result"]["content"][0]["mimeType"], "image/png")
        self.assertEqual(replies[6]["error"]["code"], -32601)


if __name__ == "__main__":
    unittest.main()
