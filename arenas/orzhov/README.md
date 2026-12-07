# The Orzhov basilica

A battlefield environment built and lit in Blender from scripts, then brought into the game through the
blender-to-web skill (`~/.claude/skills/blender-to-web`). Everything is re-runnable: no hand-edited .blend.

| File | What it is |
|---|---|
| `kit.py` | materials (marble, gold, wood, glass, glow), mesh helpers, runes, the game's camera |
| `floor.py` | the floor: marble tiles, the gilded medallion under the table, the framed square, aisle, rune strips |
| `church.py` | the walls with stained glass windows and the vault: only their light reaches the game |
| `props.py` | pillar, pew, statue, brazier, candelabrum (one object per material, as blender-to-web expects) |
| `render.py` | `floor` renders the game's floor texture straight down; `lookdev` the whole church |
| `lookdev.py` | the church from the game's camera (duel, four players) and down the nave |
| `props_blend.py` | builds `out/props.blend`, one collection per prop, for the web export |
| `web.json` | the contract blender-to-web's scripts read (sections, emissive coals and flames, budgets) |

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
cd arenas/orzhov
$B -b --factory-startup -P render.py -- floor              # out/floor.png (4096 x 3672); add --preview to look
$B -b --factory-startup -P render.py -- light              # out/light.png: the same light on a white floor (1024)
$B -b --factory-startup -P render.py -- lookdev --preview  # out/game_duel, game_four, nave
$B -b --factory-startup -P props_blend.py                  # out/props.blend
mkdir -p web && cp web.json web/
cd ~/.claude/skills/blender-to-web/scripts
$B -b <repo>/arenas/orzhov/out/props.blend --factory-startup -P build_web_glb.py -- <repo>/arenas/orzhov/web/web.json --tag props
python3 finish.py <repo>/arenas/orzhov/web/web.json --source <repo>/arenas/orzhov/out/props.blend   # look at web_out/compare_*.jpg
```

Then into the client: `out/floor.png` to `client/public/arena/orzhov/floor.webp` (WebP, quality 88), `out/light.png`
to `client/public/arena/orzhov/light.webp` (the carpets are lit with it),
`web/web_out/props.glb` to `client/public/arena/orzhov/props.glb`. The game side is `client/src/scene/orzhov.ts`
(props laid out round the mats, and the light beams and dust, which mirror `church.py`'s windows and suns: change one,
change both) and the `orzhov` floor shader in `client/src/scene/environments.ts` (the carpets).

The shared helpers (materials, meshes, runes, the camera) are `arenas/kit.py`.

Coordinates: Blender is Z-up, the game Y-up; game (x, y, z) is Blender (x, -z, y), one unit each (a card is 2.5
wide). The medallion's centre is the table circle's, game (0, 0, -2.35). If the floor's area or framing changes,
update `ORZHOV_FLOOR` in environments.ts.
