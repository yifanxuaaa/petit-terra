# Petit Terra

A small planet simulator for Petit Planet. You describe shapes, it builds them in layers, and it refuses anything the game's building rules would not allow. It has a command line, a 2D and 3D viewer, and an MCP server, so Claude can use it too. It needs Python 3.10 or newer; the viewer needs a browser with WebGL 2.

Terrain is land, water, cliffs and waterfalls. Roads, houses, bridges, ramps, trees, flowers and crops stand on top of it. Their models are simple ones of our own, not the game's.

This is an unofficial fan project, not affiliated with or endorsed by HoYoverse or PetitMaker.

## Setup

The game's planets, Hexia and Taffeh, are not in this repository. They are read from a PetitMaker checkout beside this folder:

```bash
git clone https://github.com/Stry233/PetitMaker.git ../PetitMaker
```

Without it, use the plain stand-in planet: `./terra new home --planet island`.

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

## Viewer

```bash
./terra new garden-town
./terra build garden-town examples/garden-town.json
./terra view garden-town
```

`garden-town` is a whole planet traced from a picture; it needs the Hexia planet from Setup.

Drag to move, right-drag to turn, scroll to zoom. The 2D and 3D buttons show the same map. Point at something to read its tile, layer and object. Edits made from the command line or by Claude appear within a second or two. It serves this computer only.

## Plans

`./terra shapes` lists every shape and operation. `./terra build home examples/sample-plan.json` runs a list of them as one step. To plan with fewer layers, start the map with `--max-layer 5`.

## MCP server

```bash
claude mcp add petit-terra -- "$PWD/terra" mcp
```

Tools: `terra_new`, `terra_build`, `terra_look` (returns pictures), `terra_check`, `terra_undo`, `terra_export`, `terra_maps`.

## Rules it enforces

- Layer 1 is the ground and layer 10 is the top.
- Terrain stands on grass, and the Neighbor Center and harbor cannot be changed.
- Land on layer 5 or higher needs all 8 cells around it to be at most 3 layers lower.
- Where water drops, the land on both sides must be exactly as high as the water.
- The row below a waterfall, side banks included, must be one level.
- Objects need flat, dry grass. They sit half a tile down and right of the land grid, so one more tile to the right and below must be flat too.
- Trees keep one open tile from other trees and from houses.
- A bridge crosses a gap of 3 to 6 tiles between banks of equal height. A ramp climbs one layer.
- Each 16x16 area carries at most 10,000 load.
- Land under an object cannot be reshaped until the object is removed.

## Where the facts come from

The rules were written from PetitMaker's published description of the game's rules; no PetitMaker code is used. Hexia and Taffeh are read at run time from a PetitMaker checkout in `../PetitMaker` (or `PETITMAKER_DIR`), whose licence is FSL-1.1-ALv2. Imported maps lose trimmed corners, roads and objects, and exported files carry the terrain only.

Tests: `python3 tests/test_terra.py`

## License

MIT, see [LICENSE](LICENSE). Three.js in `web/vendor` has its own MIT license, [THREE-LICENSE](web/vendor/THREE-LICENSE). PetitMaker and the game's planets are not part of this repository and keep their own terms.
