# The Selesnya enclave

A battlefield environment built and lit in Blender from scripts, the way the Orzhov basilica is (see
`arenas/orzhov/README.md` for the pipeline in full). It replaced the Meadow; the Meadow's bramble defeat and music
carried over. Shared helpers: `arenas/kit.py` (materials, meshes, runes, the camera) and `arenas/propkit.py`.

| File | What it is |
|---|---|
| `floor.py` | the clearing's moss, the flagstone plaza, the tree of life in gold with its sun, runes, moss ring, roots |
| `grove.py` | the trunks round the clearing, the gaps the low sun comes through (`GAPS`), the canopy, the two suns |
| `props.py` | ancient tree, stone lantern, dryad statue, bench, fern (one object per material) |
| `render.py` | `floor`, `light` (the lightmap) and `lookdev` |
| `lookdev.py` | the clearing from the game's camera (duel, four players) and a wide view |
| `props_blend.py`, `web.json` | the props for blender-to-web's export, and its contract |

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
cd arenas/selesnya
$B -b --factory-startup -P render.py -- floor     # out/floor.png -> client/public/arena/selesnya/floor.webp
$B -b --factory-startup -P render.py -- light     # out/light.png -> client/public/arena/selesnya/light.webp
$B -b --factory-startup -P props_blend.py         # out/props.blend, then build_web_glb.py + finish.py as for Orzhov
```

The game side: the `SELESNYA` config in `client/src/scene/arenaSet.ts` (placements, the gaps as light shafts, motes,
falling leaves) and the `selesnya` floor shader in `client/src/scene/environments.ts` (the moss beds). If `GAPS` or
the sun change in `grove.py`, change `selesnyaApertures()` to match.
