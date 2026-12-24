# The ritual circle

A clearing in a dead forest at night, a carved stone medallion in its middle: a battlefield environment built in Blender
from scripts, the way the Orzhov basilica is (see `arenas/orzhov/README.md` for the pipeline in full). From concept art of
a silver star round a violet seal, votive candles round the play areas, great candles in glass jars and trees with spreading roots.
Shared helpers: `arenas/kit.py` and `arenas/propkit.py`.

| File | What it is |
|---|---|
| `maps.py` | the floor worked out with numpy: height, colour, the moonlight through the branches, and the masks for what the game draws itself: red, the violet glass of the star and the gems; green, silver. Once for the whole clearing, and once finer for the medallion (`dais`) |
| `clearing.py` | the light: an even sky for the colour, and the moon over the far left (`SUN_FROM`) |
| `props.py` | dead tree, candle on its stump, stump, fallen branch, wisp |
| `render.py` | `floor`, `relief`, `maps` (`glow`), each also with `dais`; `light` (the lightmap the mist is lit by). `--preview` is quick and rough |
| `props_blend.py`, `web.json` | the props for blender-to-web's export, and its contract. `cull` is `none`: the section cull cut holes in the tree |
| `demon.py` | the demon who comes for a losing player: body, wings, fingers, bones |
| `cultist.py` | the two cultists who chant at the middle: robe, cloak, hood, sleeves, hands, bones (it borrows `demon.py`'s helpers) |

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
cd arenas/ritual
for m in floor relief maps; do      # out/floor.png, relief.png, glow.png, and the same with _dais
  $B -b --factory-startup -P render.py -- $m
  $B -b --factory-startup -P render.py -- $m dais
done                                # -> client/public/arena/ritual/*.webp with cwebp (relief: -q 76 -m 6, relief_dais: -q 80 -m 6)
$B -b --factory-startup -P render.py -- light     # out/light.png -> light.webp
$B -b --factory-startup -P props_blend.py         # out/props.blend
mkdir -p web && cp web.json web/
cd ~/.claude/skills/blender-to-web/scripts
$B -b <repo>/arenas/ritual/out/props.blend --factory-startup -P build_web_glb.py -- <repo>/arenas/ritual/web/web.json --tag props
python3 finish.py <repo>/arenas/ritual/web/web.json --source <repo>/arenas/ritual/out/props.blend   # look at web_out/compare_*.jpg
# web/web_out/props.glb -> client/public/arena/ritual/props.glb

$B -b --factory-startup -P demon.py               # (from arenas/ritual again) out/demon.glb
node ~/.claude/skills/blender-to-web/scripts/gltf_tools.mjs compress out/demon.glb ../../client/public/arena/ritual/demon.glb
$B -b --factory-startup -P demon.py -- look       # out/demon_front.png, out/demon_head.png

$B -b --factory-startup -P cultist.py             # out/cultist.glb, compressed the same way; -- look: out/cultist_front.png, out/cultist_side.png
```

`relief.png` is four grey pictures in one: how the ground slopes east (top left) and north (top right), its height (bottom left) and the
moon on it (bottom right); `relief()` in the floor shader reads it back.

The chooser's picture (`client/public/env/ritual.jpg`, 480 x 270) is the game itself, seen from lower down with no cards on the table.

The game side:

- `RITUAL` in `client/src/scene/arenaSet.ts`: where the props stand; `dressClearing()` brings up the dark-baked wood and adds the
  candles' glass and the wisps' halos.
- `RITUAL_MAIN` in `client/src/scene/environments.ts`: the ground lit live (moon, seal, gems, candles, wisps, votives), the silver, glass and
  seal, the pit the demon comes from, and burnt ground.
- `client/src/scene/votives.ts`: the votive candles, strewn round whatever mats there are, and the map of their light for the floor.
- `client/src/scene/cultists.ts`: the cultists' chanting, their joy at a demon and their walk off. `REST` is how they're built in `cultist.py`.
- `client/src/scene/demon.ts`: the demon's coming, start to finish. `RATE` is how fast he plays it all; `REST` is how he's built in `demon.py`: change both.
- `client/src/scene/blaze.ts`: the fire, his shadow, and the light that drives him off.

If the light moves in `clearing.py`, render all of it again and change `Lm` in `RITUAL_MAIN`, the mist's `sun` in `RITUAL` and the key light
(`Stage.setEnvironment`) to match. Coordinates as the other arenas: Blender is Z-up, the game Y-up; game (x, y, z) is
Blender (x, -z, y). The medallion's centre is game (0, 0, -2.35).
