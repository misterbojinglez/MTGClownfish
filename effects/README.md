# Card effects' 3D pieces

The models the card effects are made of, built in Blender from code (as the arenas are: no hand-edited .blend) and
exported for the web through the blender-to-web skill's tools.

| Piece | Used for |
|---|---|
| `Shield` | indestructible: a translucent phantasmal shield over the card (`client/src/scene/cardStatus.ts`) |
| `Hand` | a targeted exile: the void's hand that rises out of a portal on the card and drags it under; its grab is a shape key, exported as the morph target `Grab` |
| `Claw` | a green targeted destroy: four talons raking across the card |
| `Dagger` | a black targeted destroy: two thrown into the card from what cast it |
| `Tornado` | an overloaded Cyclonic Rift: funnels spinning out from the caster's side (UVs round and up it, for the scrolling wind shader) |

`models.py` builds them (units are game units: a card is 2.5 by 3.5; the orientation of each is in its docstring);
`build.py` renders a sheet of them to look at, and exports the GLB.

```sh
B=/Applications/Blender.app/Contents/MacOS/Blender
cd effects
$B -b --factory-startup -P build.py -- sheet     # out/sheet.png
$B -b --factory-startup -P build.py -- export    # out/effects_raw.glb
cd ~/.claude/skills/blender-to-web/scripts
node gltf_tools.mjs compress <repo>/effects/out/effects_raw.glb <repo>/client/public/fx/effects.glb
```

The game side is `client/src/scene/cardFx.ts`: the shaders (phantasmal pieces, the void and chaos vortices, the claw's
gashes, the wind) and the effects themselves, hooked into `game/table.ts` by what the bridge says moved each card
(`bridge/.../Causes.java`: the zone change's `cause`). Meshopt quantises each mesh into a small box and scales it back
on its node: use `fxPiece()`, which keeps the node's transform, never a mesh's geometry on its own.
