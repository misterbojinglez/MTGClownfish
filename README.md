# MTGClownfish

An Arena-style 3D client for playing Commander with real people and/or Forge AI opponents: 1v1 or 4-player
Ships as a desktop app (Electron) for macOS and Windows.
Picking the project up? Start with [docs/handoff.md](docs/handoff.md).

```
client/   Three.js 3D table + HTML HUD (TypeScript, Vite)
bridge/   Java WebSocket bridge: runs Forge headless and speaks JSON to the client
relay/    Cloudflare Worker for online lobbies
desktop/  Electron shell that packages the bridge, a Java runtime and the client
engine/   Forge (fetched by scripts/build-engine.sh at the commit in engine/FORGE_REV, not committed),
          plus engine/patches/: our fixes to Forge itself, applied by the build
scripts/  build + smoke-test helpers
docs/     protocol and Arena reference notes
```

## Running

```sh
scripts/build-engine.sh                      # once: clone + build Forge, build the bridge jar
java -jar bridge/target/forge-bridge-0.1.0.jar   # starts ws://127.0.0.1:7777
node scripts/smoke-test.mjs commander 4      # optional: plays a whole game headless
```

Card images come from Scryfall. Rules, cards and AI come from [Forge](https://github.com/Card-Forge/forge) (GPL-3.0).

This project is NOT affiliated in any way with Wizards of the Coast

## License

MTGClownfish is free software under the [GNU General Public License, version 3](LICENSE.txt) (GPL-3.0-only), the
same license as Forge, which it is built on. It comes with no warranty. An [additional permission](LICENSE-EXCEPTION.txt) lets
you share it combined with GSAP, whose own license the GPL would not otherwise allow.

That covers this project's own code. What it uses from others stays under its owners' terms, among them:

- the music and sound effects (Pixabay; their makers are named under Credits on the start screen)
- [GSAP](https://gsap.com/standard-license), the client's animation library (GreenSock's standard "no charge" license)
- the Beleren typeface, card images and card text, which belong to Wizards of the Coast
