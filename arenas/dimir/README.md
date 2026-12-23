# The Dimir hideout

A drowned stone passage under dead trees: a battlefield environment built and lit in Blender from scripts, the way the
Orzhov basilica is (see `arenas/orzhov/README.md` for the pipeline in full). From concept art of a ruined arch over
black water, blue lightning alive in its stones and pale shafts of light falling through mist. Shared helpers:
`arenas/kit.py` and `arenas/propkit.py`.

| File | What it is |
|---|---|
| `maps.py` | the floor worked out with numpy: how high the stone stands (0 is the water), its colour, and where the blue magic glows. Flagstones, the arch stones laid in a ring, the well and the eye in its bed, the rest of the house's sigil engraved round it, the cracks |
| `hideout.py` | the light (`SUN_FROM`, 38 degrees up over the far left), the pools it makes (`POOLS`) and the trees that break it up: only their light and shadow reach the floor render |
| `props.py` | ruined arch, dead tree, rock slab, glowing shard, rubble, thicket, tussock (one object per material) |
| `render.py` | `floor` (dry: the game floods it), `maps` (`height`, `glow`, `carve`), `light` (the lightmap), `canopy` (what the water mirrors overhead), `wide` (the arch as in the concept art: the chooser's thumbnail) |
| `props_blend.py`, `web.json` | the props for blender-to-web's export, and its contract |
| `props.py` `leaf()`, `platform.json` | a player's platform, in two halves that are the leaves of its trapdoor, and its export's contract |

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
cd arenas/dimir
$B -b --factory-startup -P render.py -- floor     # out/floor.png -> client/public/arena/dimir/floor.webp (WebP, quality 88)
$B -b --factory-startup -P render.py -- maps      # out/height.png, out/glow.png, out/carve.png -> .webp (quality 93); again whenever maps.py changes, with floor
$B -b --factory-startup -P render.py -- light     # out/light.png -> light.webp (88)
$B -b --factory-startup -P render.py -- canopy    # out/canopy.png -> canopy.webp (82)
$B -b --factory-startup -P render.py -- wide --preview   # out/wide_preview.png -> client/public/env/dimir.jpg, 480 x 270
$B -b --factory-startup -P props_blend.py         # out/props.blend
mkdir -p web && cp web.json web/
cd ~/.claude/skills/blender-to-web/scripts
$B -b <repo>/arenas/dimir/out/props.blend --factory-startup -P build_web_glb.py -- <repo>/arenas/dimir/web/web.json --tag props
python3 finish.py <repo>/arenas/dimir/web/web.json --source <repo>/arenas/dimir/out/props.blend   # look at web_out/compare_*.jpg
# web/web_out/props.glb -> client/public/arena/dimir/props.glb

# the players' platforms, the same way (from arenas/dimir again)
$B -b --factory-startup -P props_blend.py -- platform         # out/platform.blend
mkdir -p web/platform && cp platform.json web/platform/web.json
# build_web_glb.py on out/platform.blend with web/platform/web.json --tag platform, then finish.py
# web/platform/web_out/platform.glb -> client/public/arena/dimir/platform.glb
```

The build warns that `BlueMagic` has no Principled shader: it's pure light, listed under `emissive` in `web.json`.

The game side:

- `DIMIR` in `client/src/scene/arenaSet.ts`: where the props stand, the motes, and how the magic burns and now and then
  flares (`burn`: the props' glow, their lights, the floor and the mist together, through `uBolt`; no flares with the
  system's Reduce Motion on).
- `DIMIR_MAIN` in `client/src/scene/environments.ts`: the water. Depth is the height map under a level surface; ripples
  bend what's seen through it and what it mirrors. It lies `DIMIR_GROUND` (1.5) below the table, so the platforms stand
  out of it, and it runs to any open shaft.
- `CARVE_GLSL`, in the same file: the engraving, cut into the well's bed and across the platforms' stone alike, shaded by
  the arena's light from `carve.webp` (`CARVE_R` in `maps.py` is how far it reaches). Only the eye and the cracks glow.
- `client/src/scene/platforms.ts`: the platform under each seat, and a lost player's trapdoor: the leaves' swing, what's
  on them sliding off and falling, the shaft and the water pouring in. It follows `uMats` and `uMatLost` alone, so
  joining late, a table closing up to a duel and a new game need nothing more. `PLAT_X`, `PLAT_Y`, `PLAT_H` in
  `props.py` are its `MODEL` and `-DIMIR_GROUND`.
- `client/src/scene/mirror.ts`: the props mirrored in the water, drawn again only when the camera or the layout changes.
- `client/src/scene/mist.ts`: the mist and its shafts, ray-marched into a small buffer. Each step looks up the lightmap
  where the sun's ray through it lands, so every shaft stands on its own pool. Off with Particles, coarser on low
  Battlefield detail.

If the light moves in `hideout.py`, or its pools do, render `floor` and `light` again and change `DIMIR_SUN` and
`DIMIR_POOLS` (arenaSet.ts) and the key light (`Stage.setEnvironment`) to match. `H_MIN` and `H_MAX` in `maps.py` are
`hMin` and `hMax` in `DIMIR_FLOOR`.

Coordinates as the other arenas: Blender is Z-up, the game Y-up; game (x, y, z) is Blender (x, -z, y). The well's centre
is the table circle's, game (0, 0, -2.35).
