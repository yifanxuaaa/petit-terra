"""Construction records, printable output and portable exchange."""
import csv
from http.client import HTTPConnection
from io import BytesIO, StringIO
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from petit_terra import construction, mcp_server, shapes, store, viewer
from petit_terra.world import WATER


class ConstructionTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        maps = patch.object(store, "MAPS", Path(folder.name))
        maps.start()
        self.addCleanup(maps.stop)
        self.p = store.Project.create("brook", "island")
        self.w = self.p.world

    def build_brook(self):
        ops = json.loads((store.ROOT/"examples/brook.json").read_text())
        notes = self.p.edit(lambda w: shapes.apply(w, ops))
        self.assertFalse(any("skipped" in text for text in notes))
        self.assertFalse(self.w.check())

    def test_flat_island_has_base_sheet_and_empty_inventories(self):
        data = construction.plan(self.p)
        self.assertEqual(len(data["layers"]), 1)
        self.assertEqual(data["shopping"], [])
        self.assertEqual(list(construction.terrain_runs(self.w)), [])

    def test_construction_records_replay(self):
        self.build_brook()
        w, data = self.w, construction.plan(self.p)
        self.assertEqual(data["analysis"]["disconnected"], [])
        self.assertEqual(data["analysis"]["networks"], 1)
        heights, water = [0]*len(w.level), set()
        for action, h, x, y, n in construction.terrain_runs(w):
            for i in range(y*w.width+x,y*w.width+x+n):
                if action == "water":
                    self.assertEqual(heights[i], h-1)
                    water.add(i)
                else:
                    heights[i] += 1
                    self.assertEqual(heights[i], h-1)
        self.assertEqual(heights, list(w.level))
        self.assertEqual(water, {i for i,k in enumerate(w.kind) if k==WATER})
        self.assertEqual(sum(r[3] for r in data["roads"]), sum(bool(k) for k in w.road))
        self.assertEqual(sum(r[-1] for r in data["shopping"]), len(w.items)+sum(bool(k) for k in w.road))
        bridge = next(row for row in data["items"] if row[1]=="bridge-plank")
        self.assertEqual((bridge[7], bridge[9]), (90, 3))

    def test_package_round_trip(self):
        self.build_brook()
        revision = self.p.revision
        with ZipFile(BytesIO(construction.package(self.p))) as archive:
            self.assertIsNone(archive.testzip())
            self.assertIn(b"Exploded layers", archive.read("index.html"))
            self.assertTrue(archive.read("overview.png").startswith(b"\x89PNG"))
            self.assertTrue(archive.read("island.png").startswith(b"\x89PNG"))
            self.assertEqual(json.loads(archive.read("construction.json"))["revision"], revision)
            items = list(csv.DictReader(StringIO(archive.read("items.csv").decode("utf-8-sig"))))
            self.assertEqual(len(items), len(self.w.items))
            copy, _ = store.from_petitmaker("copy", json.loads(archive.read("brook.petitmaker.json")))
        other = construction.plan(copy)
        for key in ("levels", "kinds", "roads", "shopping", "items", "falls"):
            self.assertEqual(other[key], construction.plan(self.p)[key])
        self.assertEqual(store.Project.open("brook").revision, revision)

    def test_file_and_mcp_share_the_same_destination(self):
        path = construction.write(self.p)
        result = mcp_server.call("terra_package", dict(map="brook"))
        self.assertEqual(result[0]["text"], str(path))
        self.assertTrue(path.is_file())

    def test_untrusted_labels_remain_data(self):
        data = construction.plan(self.p)
        data["name"] = "</script><script>bad()</script>"
        self.assertNotIn(data["name"].encode(), construction.guide(data))
        row = construction.table(["tag"], [["=demo"]]).decode("utf-8-sig")
        self.assertIn("'=demo", row)

    def test_guide_is_bound_to_a_revision(self):
        server = viewer.ThreadingHTTPServer(("127.0.0.1", 0), viewer.Handler)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        for route, status in (("guide/brook", 200), ("package/brook?revision=stale", 409), ("package/brook", 200)):
            conn = HTTPConnection(*server.server_address, timeout=10)
            conn.request("GET", "/"+route)
            response = conn.getresponse()
            self.assertEqual(response.status, status)
            data = response.read()
            if route=="package/brook":
                self.assertIn("attachment", response.getheader("Content-Disposition"))
                self.assertIn("index.html", ZipFile(BytesIO(data)).namelist())
            conn.close()
