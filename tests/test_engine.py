"""Regression tests for editing, interchange and the CLI/MCP inspection paths."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from petit_terra import mcp_server, render, shapes, store, things, viewer
from petit_terra.world import LAND, TerraError


class Engine(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        maps = patch.object(store, "MAPS", Path(tmp.name))
        maps.start()
        self.addCleanup(maps.stop)
        self.p = store.Project.create("sample", "island")
        self.w = self.p.world

    def edit(self, *ops):
        return self.p.edit(lambda w: shapes.apply(w, list(ops)))

    def test_preview_and_failed_save_are_isolated(self):
        before = self.w.snapshot()
        command = lambda w: shapes.apply(w, [dict(op="raise", rect=[30, 30, 1, 1])])
        self.p.edit(command, dry_run=True)
        self.assertEqual(self.w.snapshot(), before)
        with patch.object(store, "write", side_effect=OSError("full")), self.assertRaises(OSError):
            self.p.edit(command)
        self.assertEqual(self.w.snapshot(), before)
        self.assertFalse(self.p.undo_stack)
        self.edit(dict(op="road", rect=[40, 40, 1, 1]))
        self.assertEqual(store.Project.open("sample").world.h(30, 30), 0)

    def test_stale_snapshot_and_undo(self):
        self.edit(dict(op="raise", rect=[30, 30, 1, 1]))
        stale = store.Project.open("sample")
        self.edit(dict(op="raise", rect=[31, 31, 1, 1]))
        with self.assertRaises(TerraError):
            stale.step()
        with self.assertRaises(TerraError):
            stale.save()
        self.assertEqual(stale.world.h(30, 30), 1)
        self.assertEqual(store.Project.open("sample").world.h(31, 31), 1)

    def test_look_matches_edits(self):
        def pictures():
            return [mcp_server.call("terra_look", dict(map="sample", view=v))[0] for v in ("top", "iso", "text")]
        before = pictures()
        for op in [dict(op="road", rect=[28, 30, 10, 1]), dict(op="place", item="house", at=[31, 31])]:
            self.edit(op)
            after = pictures()
            for a, b in zip(before, after):
                self.assertNotEqual(a, b)
            before = after
        self.assertIn("house", render.text(self.w))

    def test_unchanged_and_invalid(self):
        self.w.put(40, 40, LAND, 6)
        self.p.save()
        result = mcp_server.call("terra_build", dict(map="sample", ops=[dict(op="road", rect=[30, 30, 1, 1])]))
        self.assertIn("support", result[0]["text"])
        self.assertNotIn("Every building rule holds", result[0]["text"])
        result = mcp_server.call("terra_build", dict(map="sample", ops=[dict(op="place", item="tree", at=[0, 0])]))
        self.assertNotIn("Saved", result[0]["text"])

    def test_exact_line_width(self):
        for width in range(1, 7):
            for line in ([[25, 30], [55, 30]], [[55, 30], [25, 30]]):
                cells = shapes.region(self.w, dict(line=line, width=width))
                self.assertEqual(sum(x == 40 for x, _ in cells), width)

    def test_span_is_a_complete_gap(self):
        self.edit(dict(op="water", rect=[40, 40, 1, 1]), dict(op="place", item="bridge", at=[40, 40], span=6))
        self.assertFalse(self.w.items)
        self.edit(dict(op="water", rect=[40, 40, 3, 6]), dict(op="place", item="bridge", at=[40, 40], span=6))
        self.assertEqual(len(self.w.items), 1)
        self.assertEqual(self.w.check(), [])

    def test_farm_origin_and_limits(self):
        self.edit(dict(op="road", style="farm", rect=[31, 30, 1, 1]),
                  dict(op="place", item="crop", at=[[30, 30], [31, 30]]),
                  dict(op="remove", what="objects", rect=[30, 30, 2, 1]))
        n = 30 * self.w.width + 30
        self.assertEqual(self.w.road[n:n + 2], [0, things.ROADS["farm"]])
        self.edit(dict(op="place", item="tree", at=[31, 30]),
                  dict(op="place", item="home", at=[[35, 30], [45, 30]]))
        self.assertEqual([i["kind"] for i in self.w.items], ["home"])

    def test_original_fields_survive_an_unrelated_edit_and_undo(self):
        self.edit(dict(op="road", style="path-garden-stone", rect=[50, 50, 2, 1]),
                  dict(op="place", item="tree-apple", at=[30, 30]))
        path = store.to_petitmaker(self.w)
        original = json.loads(path.read_text())
        original.update(notes={"title": "Island"}, manifest={"old": True}, history={"steps": []})
        original["objects"][1].update(corners="FSSS", futureValue=39)
        original["objects"].append(dict(id="new-kind", catalogId="future-lantern", x=56.5, y=45, rotation=0))
        n = self.w.width * self.w.height
        cells = store.unpack(original["cells"], n)
        cells[5000:5002] = ["t1:1:FSSS", "t1:1:S2SS:P:B0"]
        original["cells"] = store.pack(cells)
        path.write_text(json.dumps(original))
        store.from_petitmaker("foreign", path)
        q = store.Project.open("foreign")
        export = lambda: json.loads(store.to_petitmaker(q.world).read_text())
        self.assertEqual(export(), original)
        q.edit(lambda w: shapes.apply(w, [dict(op="raise", rect=[35, 39, 1, 1])]))
        edited = export()
        self.assertEqual(edited["objects"], original["objects"])
        self.assertEqual(edited["notes"], original["notes"])
        self.assertNotIn("manifest", edited)
        self.assertNotIn("history", edited)
        self.assertEqual(store.unpack(edited["cells"], n)[5000:5002], cells[5000:5002])
        q.step()
        self.assertEqual(export(), original)

    def test_catalog_and_beach(self):
        reply = mcp_server.call("terra_catalog", {"query": "bridge", "limit": 100})
        ids = {item["id"] for item in json.loads(reply[0]["text"])["items"]}
        self.assertTrue({"bridge-plank", "bridge-iron"} <= ids)
        self.edit(dict(op="place", item="home", at=[30, 6]),
                  dict(op="place", item="tree", at=[44, 6]),
                  dict(op="place", item="building-myhouse", at=[45, 35]))
        self.assertEqual([i["kind"] for i in self.w.items], ["home"])
        self.assertEqual(self.w.check(), [])

    def test_narrow_bridge_and_half_tile_loading(self):
        self.edit(dict(op="water", rect=[40, 40, 1, 3]),
                  dict(op="place", item="bridge-plank", at=[39.5, 41]))
        bridge, = self.w.items
        self.assertEqual((bridge["x"], bridge["y"], bridge["span"]), (39.5, 39, 3))
        self.assertEqual(things.size(bridge), (1, 4))
        self.assertEqual(self.w.check(), [])
        self.edit(dict(op="place", item="decoration-bazaar-melody-post", at=[32.5, 30]))
        loads = sorted(things.loads(self.w, [self.w.items[-1]]).values())
        self.assertEqual(len(loads), 2)
        self.assertAlmostEqual(loads[0] * 2, loads[1])
        self.assertAlmostEqual(sum(loads), 150)

    def test_arbor_and_plantable_road(self):
        p = store.Project.create("low", "island", arbor=1)
        p.edit(lambda w: shapes.apply(w, [dict(op="road", style="farm", rect=[20, 30, 6, 6]),
                                          dict(op="place", item="crop", at=[32, 32])]))
        self.assertEqual(store.Project.open("low").world.arbor, 1)
        self.assertEqual(p.world.road.count(4), 35)
        self.assertFalse(p.world.items)
        self.edit(dict(op="road", style="path-flower-meadow", rect=[30, 35, 4, 1]),
                  dict(op="road", style="brick", rect=[35, 35, 1, 1]),
                  dict(op="place", item="tree", at=[[30, 35], [35, 35]]))
        self.assertEqual(len(self.w.items), 1)
        self.assertEqual(viewer.payload("sample")["surfaces"][35*self.w.width+30], "path-flower-meadow")

    def test_reject_bad_records_without_saving(self):
        path = store.to_petitmaker(self.w)
        data = json.loads(path.read_text())
        for obj in [None, {}, dict(catalogId="bridge-iron", x=4, y=5, rotation=0, spanLength=-1),
                    dict(catalogId="house", x=4.1, y=5, rotation=0)]:
            path.write_text(json.dumps(dict(data, objects=[obj])))
            with self.assertRaises(TerraError):
                store.from_petitmaker("broken", path)
            self.assertFalse(store.map_path("broken").exists())

    def test_four_rotations_of_older_ramps(self):
        from petit_terra import exchange
        for angle, expected in [(0, (40, 40)), (90, (40, 40)), (180, (40, 39)), (270, (39, 40))]:
            record = dict(id="r", catalogId="ramp-plank", x=40, y=40, rotation=angle)
            exchange._object(record, 1, self.w, {})
            item = self.w.items[-1]
            self.assertEqual((item["x"], item["y"]), expected)

    @unittest.skipUnless((store.PETITMAKER / "src/config/maps/hexia.json").exists(), "needs Hexia")
    def test_full_town_round_trip(self):
        plan = Path(__file__).resolve().parents[1] / "examples" / "garden-town.json"
        town = store.Project.create("town", "hexia")
        town.edit(lambda w: shapes.apply(w, json.loads(plan.read_text())))
        q, left = store.from_petitmaker("again", store.to_petitmaker(town.world))
        self.assertEqual(left, 0)
        self.assertEqual(q.world.snapshot(), town.world.snapshot())
        self.assertEqual(q.world.check(), [])

    def test_competing_writers_cannot_both_commit(self):
        import threading
        from concurrent.futures import ThreadPoolExecutor

        ready = threading.Barrier(2, timeout=10)

        def race(x):
            p = store.Project.open("sample")
            ready.wait()
            try:
                p.edit(lambda w: shapes.apply(w, [dict(op="raise", rect=[x, 40, 1, 1])]))
            except TerraError as exc:
                self.assertIn("Reload", str(exc))
                self.assertEqual(p.world.h(x, 40), 0)
                return False
            return True

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sum(pool.map(race, (30, 35))), 1)
        p = store.Project.open("sample")
        self.assertEqual(p.world.h(30, 40) + p.world.h(35, 40), 1)
        self.assertEqual(len(p.undo_stack), 1)

    def test_legacy_map_and_redo_receive_the_same_upgrade(self):
        self.edit(dict(op="water", rect=[40, 40, 3, 4]))
        path = store.map_path("sample")
        data = json.loads(path.read_text())
        data.update(version=1, items=[dict(id=1, kind="bridge", x=40, y=40, span=3, turn=0)])
        path.write_text(json.dumps(data))
        p = store.Project.open("sample")
        self.assertEqual((p.world.items[0]["y"], p.world.items[0]["span"]), (39, 4))
        p.step()
        p = store.Project.open("sample")
        p.step(False)
        self.assertEqual(p.world.check(), [])
        self.assertEqual(p.world.items[0]["y"], 39)

    def test_water_does_not_erase_paving(self):
        self.edit(dict(op="road", rect=[30, 30, 2, 2]))
        before = self.w.snapshot()
        with self.assertRaisesRegex(TerraError, "road"):
            self.edit(dict(op="raise", rect=[50, 50, 1, 1]), dict(op="water", rect=[32, 32, 1, 1]))
        self.assertEqual(self.w.snapshot(), before)

    def test_mcp_document_import(self):
        data = json.loads(store.to_petitmaker(self.w).read_text())
        result = mcp_server.call("terra_import", dict(map="received", document=data))
        self.assertIn("received", result[0]["text"])
        self.assertEqual(store.Project.open("received").world.zones, self.w.zones)
        with self.assertRaises(TerraError):
            mcp_server.call("terra_import", dict(map="received", document=data))

    def test_island_exchange(self):
        self.edit(dict(op="place", item="house", at=[30, 30], turn="E", color="blue"),
                  dict(op="road", style="stone", rect=[31, 38, 5, 1]))
        path = store.to_petitmaker(self.w)
        data = json.loads(path.read_text())
        self.assertEqual(len(data["objects"]), 6)
        self.assertEqual(data["templateId"], data["template"]["id"])
        q, left = store.from_petitmaker("copy", path)
        self.assertEqual(left, 0)
        self.assertEqual(self.w.snapshot(), q.world.snapshot())
        self.assertEqual(tuple(viewer.payload("copy")["items"][0]["size"]), (5, 4))
