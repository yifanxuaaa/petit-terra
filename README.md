# Petit Terra

A small planet simulator for Petit Planet. You describe shapes, it builds them in layers, and it refuses anything the game's building rules would not allow. It has a command line, a 2D and 3D editor, and an MCP server, so Claude can use it too. It needs Python 3.10 or newer. WebGL 2 enables the 3D view. The 2D editor also runs without WebGL.

Terrain is land, water, cliffs and waterfalls. Roads, houses, bridges, ramps, trees, flowers and crops stand on top of it. Their models are simple ones of our own, not the game's.

This is an unofficial fan project, not affiliated with or endorsed by HoYoverse or PetitMaker.

## Setup

The stand-in island works with Python alone. Start with `./terra new home --planet island`.

For Hexia and Taffeh, set `PETITMAKER_DIR` to a directory containing the two published
[planet data files](https://github.com/Stry233/PetitMaker/tree/17e7b2399796494978a9c931af9e0a5f897afc1e/src/config/maps)
at `src/config/maps/hexia.json` and `src/config/maps/tafa.json`. The default directory is
`../PetitMaker`. No external editor is needed to run the engine.

## Command line

```bash
./terra new home                                         # flat Hexia; add --start original for the game's own land
./terra hill home circle=120,40,24 top=6 step=3          # terraces
./terra cascade home at=120,52 dir=S width=5 top=6 bottom=1
./terra water home "line=120,60;118,80;122,105" width=5  # river
./terra render home                                      # 3D picture; --view top for a plan with coordinates
./terra undo home
./terra export home                                      # a file PetitMaker can import
```

## Catalog and placement

```bash
./terra catalog bridge
./terra catalog path --offset 0 --limit 20
./terra new village --planet island --arbor 11
./terra road village style=path-garden-stone rect=28,35,8,1
./terra place village item=tree-apple at=29,35
./terra place village item=furniture-park-bench at=36.5,33 turn=E
./terra water village rect=40,40,3,6
./terra place village item=bridge-iron at=40,42 --dry-run
```

Search by category or part of an ID. The catalog lists the unturned size, load,
rotation support, quantity limit and traits. Use a road ID as a style and any other
ID as an item. Short names like `home`, `house` and `tree` still work. Each generic
house takes an available cabin type. Objects marked `halfStep` accept half tiles.
Only eligible items can stand on sand. A crop adds an automatic plot that leaves with
it. Use `style=farm` for permanent plots. The optional Arbor level (1–40) sets a plot
limit. Without a level the plot count is unrestricted.

A bridge can start on a bank or in the gap. Its span counts water or lower tiles,
with an extra tile in its stored footprint for the bank. Omit the span or direction
to let the engine fit the crossing. Ramps snap to a one-layer cliff. A blocked
placement is skipped with a reason. An invalid final state rolls back the batch.
A dry run previews the result without changing the world or undo stack. A stale
writer must reload before retrying. Save files now use version 2. Older files and
undo steps are upgraded in memory when read.

## PetitMaker v3 exchange

```bash
./terra import visit island.json
./terra check visit
./terra export visit
```

Export writes `maps/exports/visit.petitmaker.json`. The stand-in island travels as a
custom planet. Built-in saves use the original planet ID and need the planet data
on import. An untouched v3 map re-exports with the same JSON data. Edited exports
keep untouched terrain tokens, corner cuts, road records, object IDs, custom
templates and extra fields. Old checksums, history, statistics, generation settings,
catalog summaries and provenance are omitted after edits. Keep the original file
for those sections. Optional sections such as conversations can contain personal
information. Check a file before sharing it.

Imported cuts and decorative patches are preserved in the file. The simulator uses
the supporting column for physics. New terrain replaces its old cuts. Object colors
and short names use a Petit Terra extension that other editors can ignore. Unknown
objects are retained and flagged by `check`. Their footprint is estimated as one
tile with unknown load. The viewer uses simplified models and four road palettes.
Exact catalog art, tabletop stacking and editing individual cut corners are outside
this release.

## Interactive editor

```bash
./terra new garden-town
./terra build garden-town examples/garden-town.json
./terra view garden-town
```

`garden-town` is a whole planet traced from a picture; it needs the Hexia planet from Setup.

Run `./terra view` to open the local editor. Choose **+** for a new Hexia or Taffeh map, or use the synthetic demo without external template data. Choose **Original terrain** to keep the source landscape or **Cleared terrain** for a fresh build with the same coast and landmarks.
Drag with **Pan** to move, right-drag in 3D to turn, and scroll to zoom. The plan and 3D view share the same edits.

- **G** switches the tile grid on and off. Land and water use terrain coordinates. Roads, erasing, routing and objects use an origin half a tile farther east and south. Compatible objects can snap every half tile. Zoom in for individual squares. The 2D regional grid uses lettered rows and numbered columns.
- **Game** offers 1×1, 2×2 and 3×3 square brushes. A 2×2 brush centers on the nearest grid intersection. **Creative** adds large round brushes and removes the Arbor farm and neighbor limits. Both modes enforce support, protected land, catalog quantities and regional load. **Refine corner** toggles individual paved corners and exposed land corners along cliffs and water. Blueprint rotations include the corner directions.
- **Land**, **Water**, **Road** and **Erase** have freehand, line and rectangle brushes. A stroke saves as one undo step. Hold Shift as you release to preview first. Erase removes objects and roads. Land → clear resets the terrain.
- **Objects** searches the catalog. Click to preview an object. Compatible objects support rotation and half-tile placement. Bridges and ramps align to nearby banks.
- **Select** a rectangle, then save a named blueprint or preview clearing the area. Blueprints capture marked terrain heights relative to the lowest selected tile, roads and whole objects. Bare ground is transparent. Pick a rotation and click the destination corner to preview a stamp. The library stays in this browser for this local address.
- **Layers** shows a read-only section below a chosen height. Select All to resume painting. Numbered locks persist with the map and protect changes from the browser, CLI and MCP, including support repairs and undo. The load overlay labels occupied 16 × 16 areas in the plan. Amber means over 6,000 and red means over 9,000 of 10,000.
- Use Ctrl/Cmd Z to undo and Ctrl/Cmd Shift Z to redo. Escape cancels a stroke or pending preview. The viewer picks up saved changes from other clients when idle. An outdated preview cannot overwrite a newer save.

## Camera and lighting

Open **View settings** to choose Perspective, Orthographic or Walk. Orthographic keeps parallel edges aligned while editing. Walk starts near the camera target on accessible ground. Drag to look around, move with WASD or arrows, hold Shift to move faster, and press Escape to leave. Paths across bridges and ramps follow the deck. This is a design preview with approximate collisions.

**Season** changes grass, shrubs and tree colors in 3D. In spring, pink trees bloom and shed petals. Blades, little wildflowers, stones and roots are scenery. They add no objects or load to the plan. The 2D plan and build guide keep their functional colors.

**Lighting effects** enables contact shadows, bloom and color grading. Switch it off for lighter rendering. **Miniature focus** softens the foreground and background when using Pan in perspective. The editor keeps a sharp view during tool use, grid display, previews, walking, orthographic viewing and at whole-island scale. A link can include `season=autumn`, `hour=16.5`, `effects=off` or `focusBlur=off`.

Press **P** to frame a photo with the tools and grid hidden. **Save PNG** captures the canvas. Press **P** or **Escape** to return. **Ambient particles** controls petals, spray, chimney smoke, butterflies and fireflies. Near the river, **Lighting effects** also enables approximate reflections of buildings, trees and crossings.

Open **Objects** to browse the shelf by category or search within the selected group. Scroll the cards horizontally. A green footprint shows a valid placement and its estimated regional load. Red explains the obstruction. Click to see the full preview and choose **Apply** to save it. The shelf uses the same procedural geometry as the island. Some objects share family models or use simplified footprint blocks.

Use the time slider for daylight, sunset and illuminated windows after dark. The renderer respects reduced-motion settings. A link can select a camera with `view=ortho`, `view=walk` or `view=2d` and optionally focus on `focus=x,y,distance`.

## Construction guide

Run these commands with a fresh map name to try a bridge village with two waterfalls.

```bash
./terra new brook --planet island
./terra build brook examples/brook.json
./terra package brook
./terra view brook
```

For a closer view open `http://127.0.0.1:8420/?map=brook&focus=41,55,40` on the default port.
Choose **Build guide** in the editor for the last saved revision. The guide includes a zoning plan, a rotatable exploded view with layer isolation, cumulative terrain sheets, paving runs, numbered placement diagrams by region, and a shopping list. Print the current sheet or the full guide in landscape orientation. If the design changes, reopen the guide to download the new revision.

**Download ZIP**, `./terra package MAP` and `terra_package` produce the same bundle. The CLI and MCP save it under the map folder’s `exports` directory. Extract the ZIP and open `index.html` for the offline guide. It also contains plan and isometric PNGs, the PetitMaker v3 JSON, the construction data, and CSV tables for shopping, objects, roads, terrain and waterfalls. The guide uses the editable map. Extra interchange records retained only for round trips remain in the PetitMaker file.

Start from the flat planet template and preserve fixed landmarks. Coordinates begin at zero in the northwest. X increases east and Y south. Read terrain rows eastward from the stated X and Y, including the first tile. For each layer raise the support tiles before adding water. Heights start at layer 1. Place surfaces and objects on the separate object grid offset by half a tile in both directions. Turns are clockwise from the editor’s default pose. Quantities describe the finished design, without inventory or price assumptions.

## Complete island planning

Choose **+ → Complete island** to create a cleared map and preview a plan. **Discard** keeps the empty map. **Apply** saves the island in one undo step. On an existing cleared template, use **Create → Complete island**. The generator refuses occupied maps and original terrain. Seeds vary foliage and roof colors within the chosen neighborhood.

```bash
./terra new spring --planet taffeh --arbor 17
./terra town spring layout=riverside stage=small seed=7
./terra analyze spring
./terra upgrade spring stage=villa
./terra profile spring arbor=31
```

Layouts are `village`, `riverside`, `country` and `hamlets`. The **Game requirements** button counts the square with Luca Arbor, station, player home, shop, gallery, ten neighbor sites, paved door access and load. The station path ends at buildable grass before the beach. Door access is measured on the largest connected paved network including crossings. A complete plan also checks both landmark approaches.

**Island settings** updates Arbor level and resizes the player house around its front door. Starter and small houses use 5×4. Charming, bright and villa use 7×4. Existing unstaged houses keep their old footprint until upgraded. The generator rotates 4×5 cabins to 5×4. All ten sites occupy land and count toward load. At levels 1, 17, 24, 28 and 31 the active capacity is estimated at 6, 7, 8, 9 and 10. Extra sites represent future homes. One 4×6 museum site covers Ecohouse and Omni-Gallery. The 7×7 shop and 4×6 museum use planner measurements, as do the crossing rules below. Bridge decks include one more tile than the water gap. A three-tile ramp needs four terrain rows. Check clearances in the game before investing materials.

**Farming & fishing** reports plots, six-plot work batches and suggested habitats. A 6×6 patch of water on one level qualifies as a pond. Layers 1–2 are lowland. Layers 3 and higher are mountain water. A three-wide patch or a waterfall landing is a design hint, with no guarantee of fish spawns. Petit Terra saves corner and progression details as extra metadata in exported maps. Other viewers may ignore them.

## Smart generation

Choose **Create** and drag over open terrain. A settlement lays out cabins facing a plaza with individual paths. A landscape combines a terraced spring, waterfall, river, lake and woodland. Forest and settlement also support garden, orchard and farm planting. For a river or connecting road, drag from the start to the end. A road can start inside a building to use its entrance. Give a river a level or lower outlet.

**Next seed** tries another layout from the original map. Select a previous seed to revisit it. **Apply** saves the preview as one undo step. All generators also work through `terra_build` and the command line.

```bash
./terra new valley --planet island
./terra landscape valley rect=21,21,46,68 top=6 seed=1
./terra settlement valley rect=100,23,45,35 houses=6 seed=2 planting=garden
./terra river valley start=112,70 end=135,107 width=3 seed=4
./terra route valley start=120,40 end=145,88 style=stone
./terra forest valley rect=42,96,24,16 planting=orchard density=0.8
./terra analyze valley
./terra view valley
```

To build the same design as a single undo step, start an empty island and run `./terra build home examples/valley.json`.

Use `./terra candidates home '{"op":"settlement","rect":[20,25,45,35],"houses":4}'` on a map with that area free. It checks three successive seeds by default. Pass `--count` for 1–8.
The ranking gives up to 40 points for the share of entrances on the largest paved network, 20 for remaining capacity in the busiest region, 20 for spatial balance about the midpoint of the changed area, and 20 for lower estimated work. Work counts terrain changes by height, paving changes and object edits. This heuristic compares similar proposals. It does not simulate character movement or estimate actual construction time.

For portable stamps, `./terra blueprint valley --region 100,23,45,35` prints JSON for the `blueprint` field of a `stamp` operation. Give it an `at` coordinate and a clockwise `turn` from 0 to 3.

## Plans

`./terra shapes` lists every shape and operation. `./terra build home examples/sample-plan.json` runs a list of them as one step. To plan with fewer layers, start the map with `--max-layer 5`.

## MCP server

```bash
claude mcp add petit-terra -- "$PWD/terra" mcp
```

Use `terra_generate` to rank seeded proposals without saving. Pass a returned operation to `terra_build` to apply it. Use `terra_analyze` for road connectivity and regional load, and `terra_blueprint` to capture a selection.

Other tools include `terra_catalog`, `terra_new`, `terra_build`, `terra_look` (returns pictures), `terra_check`, `terra_undo`, `terra_import`, `terra_export`, `terra_maps`.

## Rules it enforces

- Layer 1 is the ground and layer 10 is the top.
- Terrain stands on grass, and the Neighbor Center and harbor cannot be changed.
- Land on layer 5 or higher needs all 8 cells around it to be at most 3 layers lower.
- Where water drops, the land on both sides must be exactly as high as the water.
- The row below a waterfall, side banks included, must be one level.
- Most objects need flat, dry ground. They sit half a tile down and right of the land grid, so one more tile to the right and below must be flat too.
- Trees keep one open tile from other trees and from houses.
- A bridge crosses a gap of 3 to 6 tiles between banks of equal height. A ramp climbs one layer.
- Each 16x16 area carries at most 10,000 load.
- Land under an object cannot be reshaped until the object is removed.

## Where the facts come from

The engine implements [PetitMaker's published building rules](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/docs/spec/rules.md)
and [v3 map format](https://github.com/Stry233/PetitMaker/blob/17e7b2399796494978a9c931af9e0a5f897afc1e/docs/spec/files.md).
The [catalog](https://github.com/Stry233/PetitMaker/tree/17e7b2399796494978a9c931af9e0a5f897afc1e/src/config/catalog)
supplies identifiers, dimensions, placement traits, counts and regional load values
for interoperability. The two fixed landmarks are separate from the 869 catalog
entries. PetitMaker is licensed under FSL-1.1-ALv2. No models or icons are bundled.

Run `python3 -m unittest discover -s tests` from the project root. Planet-dependent
tests skip if the original planet data is unavailable. Run the brush geometry checks with Node 22 using `node --experimental-default-type=module tests/brush.mjs`. With Node 22.15+ you can also run `node --experimental-default-type=module tests/visuals.mjs` to check botanical meshes and seasonal transitions without a browser.

## License

MIT, see [LICENSE](LICENSE). Three.js in `web/vendor` has its own MIT license, [THREE-LICENSE](web/vendor/THREE-LICENSE). PetitMaker and the game's planets are not part of this repository and keep their own terms.
