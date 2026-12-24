# The ritual circle

A clearing in a dead forest at night, a carved stone medallion in its middle: a battlefield environment built in Blender
from scripts, the way the Orzhov basilica is (see `arenas/orzhov/README.md` for the pipeline in full). From concept art of
a silver star round a violet seal, a hedge of golden moss, great candles in glass jars and trees with spreading roots.
Shared helpers: `arenas/kit.py` and `arenas/propkit.py`.

| File | What it is |
|---|---|
| `maps.py` | the floor worked out with numpy: height, colour, and the masks for what the game draws itself: red, the violet glass of the star and the gems; green, silver |
| `clearing.py` | the light (`SUN_FROM`, the moon over the far left) |
| `props.py` | dead tree, candle on its stump, stump, fallen branch, wisp |
| `render.py` | `floor`, `maps` (`glow`), `light` (the lightmap) |
| `props_blend.py`, `web.json` | the props for blender-to-web's export, and its contract. `cull` is `none`: the section cull cut holes in the tree |
| `demon.py` | the demon who comes for a losing player: body, wings, bones |

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
cd arenas/ritual
$B -b --factory-startup -P render.py -- floor     # out/floor.png -> client/public/arena/ritual/floor.webp
$B -b --factory-startup -P render.py -- maps      # out/glow.png -> glow.webp; again whenever maps.py changes, with floor
$B -b --factory-startup -P render.py -- light     # out/light.png -> light.webp
$B -b --factory-startup -P props_blend.py         # out/props.blend
mkdir -p web && cp web.json web/
cd ~/.claude/skills/blender-to-web/scripts
$B -b <repo>/arenas/ritual/out/props.blend --factory-startup -P build_web_glb.py -- <repo>/arenas/ritual/web/web.json --tag props
python3 finish.py <repo>/arenas/ritual/web/web.json --source <repo>/arenas/ritual/out/props.blend   # look at web_out/compare_*.jpg
# web/web_out/props.glb -> client/public/arena/ritual/props.glb

$B -b --factory-startup -P demon.py               # (from arenas/ritual again) out/demon.glb, compressed with meshopt -> client/public/arena/ritual/demon.glb
$B -b --factory-startup -P demon.py -- look       # out/demon_front.png, out/demon_head.png
```

The chooser's picture (`client/public/env/ritual.jpg`, 480 x 270) is the game itself, seen from lower down with no cards on the table and the hedge
drawn as one ring round the medallion.

The game side:

- `RITUAL` in `client/src/scene/arenaSet.ts`: where the props stand; `dressClearing()` brings up the dark-baked wood and adds the
  candles' glass and the wisps' halos.
- `RITUAL_MAIN` in `client/src/scene/environments.ts`: night over the floor, the silver, glass and seal, the hedge round each mat (with
  blossoms in its commander's colours), the pit the demon comes from, and burnt ground.
- `client/src/scene/demon.ts`: the demon's coming, start to finish. `REST` there is how he's built in `demon.py`: change both.

If the light moves in `clearing.py`, render `floor` and `light` again and change `silver()` and the key light
(`Stage.setEnvironment`) to match. Coordinates as the other arenas: Blender is Z-up, the game Y-up; game (x, y, z) is
Blender (x, -z, y). The medallion's centre is game (0, 0, -2.35).
