# Petit Terra agent handoff

The next proposed task is **visual phase 4, buildings and furniture**. The planning engine and visual phases 1–3 are in place. Start from the latest merged main. Check the current request before taking on later phases.

## Reproduce the review scene

Use Python 3.10+ and the two external planet templates described in the [setup guide](README.md#setup). Set `PETITMAKER_DIR` to their parent project directory and `PETIT_TERRA_MAPS` to a writable data directory outside the source. The editor needs its local HTTP server. Existing saves, downloaded templates and generated packages stay outside this repository.

Run these commands with a fresh map directory. For existing saves, skip creation and generation and run the viewer directly.

```sh
./terra new Hexia --planet hexia --arbor 31
./terra town Hexia layout=riverside stage=villa seed=7
./terra new Taffeh --planet taffeh --arbor 31
./terra town Taffeh layout=hamlets stage=villa seed=7
./terra check Hexia
./terra analyze Hexia
./terra view Hexia --port 8423 --no-open
```

Open [the riverside view](http://localhost:8423/?map=Hexia&focus=60,56,47&season=spring&hour=10). Check the front path, the bridge, the two waterfall drops and the shop across the river. The second map exercises the hamlets layout. Both plans should show eight completed requirements, 13 connected entrances, ten neighbor sites, one road network and 24 farm plots. The square and pier approach have their own path checks. Press **G** to toggle the active grid. View settings controls the season, clock, lighting and focus.

Without the templates, use `./terra new brook --planet island`, `./terra build brook examples/brook.json` and `./terra view brook`. This smaller demo uses a synthetic coast and different harbor position.

## Where to work

| Area | Entry points |
| --- | --- |
| Geometry and placement | [world.py](petit_terra/world.py), [things.py](petit_terra/things.py), [catalog.py](petit_terra/catalog.py) |
| Complete layouts, routes and reports | [islands.py](petit_terra/islands.py), [planning.py](petit_terra/planning.py), [shapes.py](petit_terra/shapes.py) |
| Map state, undo, stamps and interchange | [store.py](petit_terra/store.py), [editor.py](petit_terra/editor.py), [exchange.py](petit_terra/exchange.py) |
| HTTP editor and build sheets | [viewer.py](petit_terra/viewer.py), [construction.py](petit_terra/construction.py), [guide.js](web/js/guide.js) |
| Editing and plan view | [studio.js](web/js/studio.js), [tools.js](web/js/tools.js), [island.js](web/js/island.js), [plan.js](web/js/plan.js) |
| 3D models and lighting | [things.js](web/js/things.js), [landmarks.js](web/js/landmarks.js), [scene.js](web/js/scene.js), [sky.js](web/js/sky.js), [lens.js](web/js/lens.js) |
| Terrain and seasonal vegetation | [land.js](web/js/land.js), [materials.js](web/js/materials.js), [flora.js](web/js/flora.js) |

## Next visual work

1. **Phase 4** — Start with one original cottage and one shop facade on Hexia. Use the current procedural models as fallbacks. Give the player house, neighbor variants, gallery, shop and landmarks distinct silhouettes. Add modular roofs, windows, porches and trim within each footprint. For any new GLB assets, document origin and license, match the bundled Three.js version and test local loading. Keep model placement consistent with the renderer's `stand` transform and the server's `door` calculation.
2. **Phase 5** — Extend the existing water shaders, spray and wind with reflections, ripples and ambient motion. Respect reduced motion and keep an inexpensive rendering path.
3. **Phase 6** — Improve streets, gardens and neighborhood composition, then the catalog and placement UI. Run actual decorations through the placement and load checks. Purely visual scenery must stay out of saves and shopping lists.

## Invariants and open questions

- Both templates are 169 × 140. Roads and object coordinates are offset by half a tile from terrain. Load regions are 16 × 16 with a 10,000 limit. The fixed square includes Luca Arbor. The harbor path ends at buildable land before the beach.
- A starter or small home is 5 × 4. Larger stages are 7 × 4. Preserve the entrance on upgrade and reserve the larger site before landscaping. Check all four rotations, legacy homes and half-tile furniture.
- The 7 × 7 shop and 4 × 6 museum, crossing clearances and starting neighbor capacity use planner or community estimates. Confirm them in game before changing validation. Fishing guidance is advisory.
- Season, lighting and focus are display settings. Preserve the 2D fallback, grid alignment, layer locks, map revisions, preview isolation, undo and export round trips. Test close and distant views, daylight and night, and repeated map switching for resource leaks.

## Verification

Run in a LayerFS Docker Sandbox when working in the LayerFS-managed environment. Follow its outer AGENTS.md and use a new writer branch from `dev/petit-terra` main. The original visual milestone was `meadow-7d2e` at `126d169265fc26`. Its source history remains in LayerFS.

```sh
python3 -m unittest discover -s tests
for f in web/js/*.js; do node --input-type=module --check < "$f" || exit 1; done
node --experimental-default-type=module tests/brush.mjs
node --experimental-default-type=module tests/visuals.mjs
```

The visual milestone passed 68 Python tests with both templates installed, plus the brush and scene checks on Node 22.16.0. Template tests can skip when the data is missing. The scene checks run without a GPU, so also inspect the live WebGL view for shader errors, rendering artifacts and frame pacing.
