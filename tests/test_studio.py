"""Interactive edits and generators must agree with CLI and MCP transactions."""
import json
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

from petit_terra import editor, mcp_server, planning, shapes, store, things, viewer
from petit_terra.world import TerraError, WATER


class PlanningTests(unittest.TestCase):
    def setUp(self):
        self.w = store.island()

    def build(self, *ops):
        shapes.apply(self.w, list(ops))
        self.assertFalse(self.w.check())

    def test_auto_crossings(self):
        for barrier, crossing, end in [
            (dict(op="water", rect=[40, 20, 4, 75]), "bridge", [58, 45]),
            (dict(op="fill", rect=[40, 20, 36, 50], layer=2), "ramp", [51, 45]),
        ]:
            self.w = store.island()
            self.build(barrier, dict(op="route", start=[25, 45], end=end))
            self.assertEqual([things.model(i) for i in self.w.items], [crossing])
            self.assertEqual(planning.analyze(self.w)["networks"], 1)
            self.build(dict(op="route", start=end, end=[25, 45]))
            self.assertEqual(len(self.w.items), 1)

    def test_river_detours_around_objects(self):
        self.build(dict(op="place", item="house", at=[44, 40]),
                   dict(op="river", start=[25, 42], end=[66, 42], width=3, meander=0))
        for x in (25, 66):
            self.assertEqual(self.w.kind[42*self.w.width+x], WATER)
        self.assertEqual(len(self.w.items), 1)

    def test_landscape_has_waterfall_and_trees(self):
        self.build(dict(op="landscape", rect=[21, 21, 46, 68], seed=3, top=9))
        self.assertTrue(self.w.falls())
        self.assertTrue(self.w.items)
        self.assertEqual(max(self.w.level), 8)

    def test_settlement_and_route_to_building(self):
        self.build(dict(op="settlement", rect=[20, 25, 45, 35], houses=8, density=0))
        report = planning.analyze(self.w)
        self.assertEqual((report["buildings"], report["disconnected"]), (8, []))
        self.build(dict(op="place", item="home", at=[110, 40]))
        self.assertEqual(len(planning.analyze(self.w)["disconnected"]), 1)
        i = self.w.items[0]
        self.build(dict(op="route", start=[111, 41], end=[i["x"], i["y"]]))
        self.assertFalse(planning.analyze(self.w)["disconnected"])

    def test_deterministic_forest_preserves_paving(self):
        ops = [dict(op="road", rect=[24, 28, 30, 1]), dict(op="forest", rect=[24, 20, 30, 20], seed=123)]
        self.build(*ops)
        self.assertTrue(self.w.items)
        self.assertFalse(any(i["y"] == 28 for i in self.w.items))
        other = store.island()
        shapes.apply(other, ops)
        self.assertEqual(self.w.snapshot(), other.snapshot())

    def test_failed_generation_rolls_back_whole_batch(self):
        before = self.w.snapshot()
        with self.assertRaises(TerraError):
            shapes.apply(self.w, [dict(op="raise", rect=[30, 30, 2, 2]),
                                  dict(op="settlement", rect=[20, 20, 12, 19], houses=11)])
        self.assertEqual(before, self.w.snapshot())

    def test_blueprint_rotates_terrain_road_and_object(self):
        self.build(dict(op="fill", rect=[20, 20, 4, 4], layer=2),
                   dict(op="place", item="tree", at=[27, 23]),
                   dict(op="road", rect=[25, 26, 2, 1]))
        bp = editor.capture(self.w, [20, 20, 10, 8])
        op = dict(op="stamp", blueprint=bp, at=[45, 20], turn=1)
        self.build(op)
        self.assertEqual(self.w.h(52, 20), 1)
        self.assertTrue(self.w.road[25*self.w.width+46])
        self.assertEqual((self.w.items[-1]["x"], self.w.items[-1]["y"]), (49, 27))
        before = self.w.snapshot()
        with self.assertRaises(TerraError):
            shapes.apply(self.w, [op])
        self.assertEqual(before, self.w.snapshot())


class StudioTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        maps = patch.object(store, "MAPS", Path(folder.name))
        maps.start()
        self.addCleanup(maps.stop)
        self.initial = viewer.edit(dict(action="create", map="demo"))
        self.ops = [dict(op="raise", mask=dict(at=[40, 40], rows=["##", ".#"]))]

    def send(self, data, action, **fields):
        return viewer.edit(dict(map="demo", revision=data["revision"], action=action, **fields))

    def test_ranked_layouts_replay_without_saving(self):
        op = dict(op="settlement", houses=4, rect=[20, 25, 45, 35], planting="garden")
        result = mcp_server.call("terra_generate", dict(map="demo", op=op))
        ranked = json.loads(result[0]["text"])["ranked"]
        self.assertEqual(len(ranked), 3)
        self.assertGreaterEqual(ranked[0]["score"], ranked[-1]["score"])
        best = self.send(self.initial, "preview", ops=[ranked[0]["op"]])
        self.assertEqual(best["rating"]["score"], ranked[0]["score"])
        self.assertEqual(viewer.payload("demo"), self.initial)

    def test_locked_proposals_are_rejected(self):
        data = self.send(self.initial, "lock", layers=[1])
        result = planning.candidates(store.Project.open("demo"),
                                     dict(op="forest", rect=[30, 30, 12, 12], planting="orchard", density=1))
        self.assertEqual(len(result["rejected"]), 3)
        self.assertFalse(result["ranked"])
        self.assertEqual(viewer.payload("demo"), data)

    def test_preview_history_and_stale_commit(self):
        preview = self.send(self.initial, "preview", ops=self.ops)
        self.assertNotEqual(preview["level"], self.initial["level"])
        self.assertEqual(viewer.payload("demo"), self.initial)
        applied = self.send(self.initial, "apply", ops=self.ops)
        self.assertEqual(applied["level"], preview["level"])
        self.assertEqual(applied["undo"], 1)
        with self.assertRaisesRegex(TerraError, "changed"):
            self.send(self.initial, "apply", ops=self.ops)
        undone = self.send(applied, "undo")
        self.assertEqual(undone["level"], self.initial["level"])
        self.assertEqual(self.send(undone, "redo")["level"], applied["level"])

    def test_lock_applies_to_preview_undo_and_mcp(self):
        applied = self.send(self.initial, "apply", ops=self.ops)
        locked = self.send(applied, "lock", layers=[2])
        for action in ("preview", "undo", "apply"):
            with self.assertRaisesRegex(TerraError, "Locked"):
                self.send(locked, action, ops=self.ops)
        with self.assertRaisesRegex(TerraError, "Locked"):
            mcp_server.call("terra_build", dict(map="demo", ops=self.ops))
        self.assertEqual(viewer.payload("demo"), locked)
        unlocked = self.send(locked, "lock", layers=[])
        self.assertEqual(self.send(unlocked, "undo")["undo"], 0)

    def test_http_edits_require_local_origin_and_studio_header(self):
        server = viewer.ThreadingHTTPServer(("127.0.0.1", 0), viewer.Handler)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        host, port = server.server_address
        body = json.dumps(dict(action="apply", map="demo", revision=self.initial["revision"], ops=self.ops))
        headers = {"Content-Type": "application/json"}
        for expected in (403, 403, 200):
            conn = HTTPConnection(host, port, timeout=5)
            conn.request("POST", "/api/edit", body, headers)
            response = conn.getresponse()
            self.assertEqual(response.status, expected)
            response.read()
            conn.close()
            if "Origin" in headers:
                headers["X-Petit-Terra"] = "studio"
            headers["Origin"] = f"http://{host}:{port}"
