# The Boros fortress

The Boros Legion's training fortress: a battlefield environment built and lit in Blender from scripts, the way the
Orzhov basilica and the Selesnya enclave are (see `arenas/orzhov/README.md` for the pipeline in full). From the concept
art of a sandstone courtyard with a red-and-gold dais at its heart. Shared helpers: `arenas/kit.py` (materials,
meshes, runes, the camera) and `arenas/propkit.py`; the yards' dry grass and pebbles come from
`arenas/selesnya/plants.py`.

| File | What it is |
|---|---|
| `floor.py` | the courtyard's flagstones, the sand yards, gold drill lines, chalk squares, the red runners, and the dais: curb, red band with gold shields, runes, gear roundels, compass star, sunburst and fist |
| `fortress.py` | the walls, towers, gatehouse, arches and banners, the low afternoon sun (`SUN_FROM`, 17 degrees up over the right wall, as in the concept art) and the sky: only their light and shadow reach the floor render |
| `props.py` | winged knight statue, brazier, weapon rack, dummy, target, barrels, crates, banner (one object per material) |
| `render.py` | `floor`, `light` (the lightmap), `gold` (where the floor's gold is, for the game's metal), `crop X Y SIZE`, `lookdev`, and `props` (every prop side by side) |
| `lookdev.py` | the courtyard from the game's camera (duel, four players) and a wide view (the chooser's thumbnail) |
| `props_blend.py`, `web.json` | the props for blender-to-web's export, and its contract |
| `soldier.py`, `soldier_blend.py`, `soldier.json` | the legionnaire of a lost player's defeat, in the pieces that move (each with its joint at its origin), and their export's contract; `-- look` stands them together in `out/soldier_front.png` and `soldier_game.png` |

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
cd arenas/boros
$B -b --factory-startup -P render.py -- floor     # out/floor.png -> client/public/arena/boros/floor.webp (WebP, quality 88)
$B -b --factory-startup -P render.py -- light     # out/light.png -> client/public/arena/boros/light.webp
$B -b --factory-startup -P render.py -- gold      # out/gold.png -> client/public/arena/boros/gold.webp (re-render whenever floor.py's gold moves)
$B -b --factory-startup -P render.py -- lookdev   # out/game_duel, game_four, wide (wide -> client/public/env/boros.jpg, 480 x 270)
$B -b --factory-startup -P props_blend.py         # out/props.blend
mkdir -p web && cp web.json web/
cd ~/.claude/skills/blender-to-web/scripts
$B -b <repo>/arenas/boros/out/props.blend --factory-startup -P build_web_glb.py -- <repo>/arenas/boros/web/web.json --tag props
python3 finish.py <repo>/arenas/boros/web/web.json --source <repo>/arenas/boros/out/props.blend   # look at web_out/compare_*.jpg
# web/web_out/props.glb -> client/public/arena/boros/props.glb
# the legionnaire, the same way (from arenas/boros again)
$B -b --factory-startup -P soldier_blend.py                 # out/soldier.blend
mkdir -p web/soldier && cp soldier.json web/soldier/web.json
# build_web_glb.py on out/soldier.blend with web/soldier/web.json --tag soldier, then finish.py
# web/soldier/web_out/soldier.glb -> client/public/arena/boros/soldier.glb
```

The game side: the `BOROS` config in `client/src/scene/arenaSet.ts` (placements, which `lookdev.py` mirrors; the
sunbeams through the right wall's arches; and `shadeFrom`, the lightmap the props in the walls' shadow are darkened by) and the `boros` floor shader in `client/src/scene/environments.ts` (the sparring rings, a
lost player's scorched ring and the sun's warmth and the haze toward it) and `client/src/scene/clouds.ts` (the clouds' shadows drifting over
the floor and the cards on it, `BOROS.clouds`: the Meadow's clouds, brought back). The stage puts its key light where
`SUN_FROM` is in this arena too (`Stage.setEnvironment`), so the props' shadows agree with the floor's. If the sun moves
in `fortress.py`, move that key light to match, and the sun's direction in the boros floor shader (the gold's highlight,
the haze) and in `borosApertures`.

A lost player's defeat is `client/src/scene/legion.ts`: the squad's charge, blows and withdrawal, worked out from the clock
(no keyframes), the spears and the pools of blood; the fire after it is the floor shader's scorch. Its joint lengths mirror
`soldier.py`'s `JOINTS`: change both together.

Coordinates as the other arenas: Blender is Z-up, the game Y-up; game (x, y, z) is Blender (x, -z, y). The dais's
centre is the table circle's, game (0, 0, -2.35). Anything of the fortress standing inside the floor render's area
(x within 58, y within 52) leaves a dark patch: hidden from the camera, it still blocks the sky.
