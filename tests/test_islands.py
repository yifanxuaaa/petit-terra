"""Regression coverage for gameplay profiles and complete island plans."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from petit_terra import editor, exchange, islands, planning, shapes, store, things, viewer
from petit_terra.world import TerraError


class IslandTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        maps = patch.object(store, "MAPS", Path(tmp.name))
        maps.start()
        self.addCleanup(maps.stop)
        self.w = store.island()

    def test_object_probe_is_read_only(self):
        d = viewer.edit(dict(action="create", map="check", planet="island"))
        request = dict(action="probe", map="check", revision=d["revision"],
                       placement=dict(op="place", item="bench", at=[45,45], turn=1))
        result = viewer.edit(request)
        self.assertTrue(result["valid"])
        self.assertEqual(result["footprint"], (45,45,1,2))
        self.assertLess(result["load"], result["limit"])
        self.assertEqual(viewer.payload("check"), d)
        applied = viewer.edit(dict(request, action="apply", ops=[request["placement"]]))
        with self.assertRaises(TerraError):
            viewer.edit(request)
        request["revision"] = applied["revision"]
        saved = viewer.payload("check")
        self.assertFalse(viewer.edit(request)["valid"])
        self.assertEqual(viewer.payload("check"), saved)
        locked = viewer.edit(dict(request, action="lock", layers=[1]))
        request["revision"] = locked["revision"]
        request["placement"]["at"] = [50,45]
        with self.assertRaises(TerraError):
            viewer.edit(request)

    def test_milestones(self):
        for n, expected in [(1,6), (16,6), (17,7), (23,7), (24,8), (27,8), (28,9), (30,9), (31,10), (40,10)]:
            self.assertEqual(islands.capacity(n), expected)
        for i, n in enumerate((1,3,6,8,11,16,18,21,22,26,27,29)):
            self.w.arbor = n
            self.assertEqual(things.farm_limit(self.w), 35+5*i)

    def test_upgrade_keeps_door_and_fails_atomically_on_collision(self):
        w = self.w
        shapes.apply(w,[dict(op="place", item="home", stage="starter", at=[45,45])])
        self.assertEqual(things.size(w.items[0]), (5,4))
        gate = planning.door(w.items[0])
        for stage in ("small","charming","bright","villa"):
            shapes.apply(w,[dict(op="upgrade", stage=stage)])
            self.assertEqual(planning.door(w.items[0]), gate)
        self.assertEqual(things.measurements(w.items[0])["support"], [8,5])
        shapes.apply(w,[dict(op="upgrade",stage="small"), dict(op="place",item="lamp",at=[44,45])])
        before = w.snapshot()
        with self.assertRaises(TerraError):
            shapes.apply(w,[dict(op="upgrade",stage="villa")])
        self.assertEqual(w.snapshot(), before)

    def test_corners_stamps_and_locked_layers(self):
        p = store.Project.create("corner","island",arbor=6)
        p.edit(lambda w: shapes.apply(w,[dict(op="road",style="brick",rect=[45,45,2,2]),
                                         dict(op="fill",rect=[48,48,2,2],layer=2)]))
        ops = [dict(op="corner",target="road",corner=0,at=[45,45]),
               dict(op="corner",target="land",corner=2,at=[49,49]),
               dict(op="profile",arbor=None)]
        p.set_locks([2])
        with self.assertRaises(TerraError):
            p.edit(lambda w: shapes.apply(w,ops))
        self.assertFalse(p.world.corners)
        p.set_locks([])
        p.edit(lambda w: shapes.apply(w,ops))
        p = store.Project.open("corner")
        self.assertEqual(sorted(p.world.corners.values()), [1,4])
        p.step()
        self.assertEqual(p.world.arbor, 6)
        self.assertFalse(p.world.corners)
        p.step(False)
        self.assertIsNone(p.world.arbor)
        bp = editor.capture(p.world,[45,45,5,5])
        shapes.apply(self.w,[dict(op="stamp",at=[40,40],turn=1,blueprint=bp)])
        self.assertEqual(sorted(self.w.corners.values()), [2,8])

    def test_home_and_profile_exchange(self):
        p = store.Project.create("out","island",arbor=17)
        shapes.apply(p.world,[dict(op="place",item="home",stage="villa",at=[43,50],turn=1),
                              dict(op="road",style="stone",rect=[50,52,1,1]),
                              dict(op="corner",target="road",at=[50,52],corner=1)])
        d = exchange.document(p.world)
        imported, _ = exchange.read("back",d)
        w = imported.world
        self.assertEqual(w.corners,p.world.corners)
        self.assertEqual(w.arbor,17)
        self.assertEqual(things.body(w.items[0]),(43,50,4,7))
        shapes.apply(w,[dict(op="upgrade",stage="starter")])
        again,_ = exchange.read("small",exchange.document(w))
        self.assertEqual(things.body(again.world.items[0]),things.body(w.items[0]))

    def test_habitat_is_advisory(self):
        shapes.apply(self.w,[dict(op="water",rect=[30,30,6,5])])
        self.assertFalse(islands.advice(self.w)["lowland"])
        shapes.apply(self.w,[dict(op="water",rect=[30,35,6,1])])
        self.assertTrue(islands.advice(self.w)["lowland"])
        self.assertFalse(islands.advice(self.w)["mountain"])

    @unittest.skipUnless(all((store.PETITMAKER/"src/config/maps"/f"{m}.json").is_file()
                             for m in ("hexia","tafa")), "external planet templates unavailable")
    def test_complete_plans(self):
        for planet, grass in (("hexia",16340),("taffeh",16367)):
            for layout in islands.LOTS:
                with self.subTest(planet=planet,layout=layout):
                    w = store.planet(planet)
                    w.arbor = 1
                    self.assertEqual((w.width,w.height,w.zones.count(2)),(169,140,grass))
                    self.assertEqual(w.landmarks[1]["y"],133.5)
                    shapes.apply(w,[dict(op="town",layout=layout,seed=7,stage="small")])
                    self.assertEqual(things.size(w.items[0]),(5,4))
                    shapes.apply(w,[dict(op="upgrade",stage="villa")])
                    self.assertEqual(things.size(w.items[0]),(7,4))
                    a = planning.analyze(w)
                    self.assertFalse(w.check())
                    self.assertEqual((a["buildings"],a["networks"],a["disconnected"]),(13,1,[]))
                    self.assertEqual(a["requirements"]["reserved"],4)
                    self.assertTrue(all(a["requirements"]["checks"].values()))
                    self.assertTrue(all(a["requirements"]["approaches"].values()))
                    self.assertEqual(a["advice"]["plots"],24)
                    self.assertTrue({"bench","lamp","flower","fence"} <= {i["kind"] for i in w.items})
                    self.assertTrue(all(w.road[y*w.width+50] for y in (58,59,60)))
                    self.assertNotEqual(w.kind[66*w.width+62],w.kind[75*w.width+62])
                    self.assertEqual(len(w.falls()),6)
                    self.assertTrue(all(things.size(i)==(5,4) for i in w.items if i["kind"]=="house"))
                    with self.assertRaises(TerraError):
                        shapes.apply(w,[dict(op="town")])

    def test_missing_houses_and_unconnected_doors(self):
        d = viewer.edit(dict(action="create",map="new",planet="island",arbor=24))
        self.assertEqual(d["analysis"]["requirements"]["capacity"],8)
        checks = d["analysis"]["requirements"]["checks"]
        self.assertFalse(checks["entrances"])
        self.assertFalse(checks["neighbors"])
        self.assertFalse(checks["museum"])
