# Engine test for iOS (draft, 2026-12-26)

Forge and the bridge compiled ahead of time with RoboVM (MobiVM 2.3.24), through Forge's own forge-gui-ios pipeline, to see
whether the game can run on an iPhone with no Mac. `mac/` builds a command-line program for this Mac on the same runtime,
which needs no phone, simulator or certificate; `iphone/` builds an app that plays an all-AI Commander game and shows what
it measured.

The scripts are as they were run, with paths into a temporary folder: a copy of engine/forge (`forge`), of ~/.m2 (`home/.m2`)
and of bridge (`bridge`), and RoboVM's jars and distribution (`rvm`) beside them. They need those paths changed to run again.
`patches/` holds what was changed in those copies:

- bridge.patch: Java that iOS's runtime lacks (ConcurrentHashMap.newKeySet, record components, StackWalker), replays off, and
  stand-ins for Gameplan and TableTalk, whose Claude API library isn't in the build.
- pipeline.patch: the converter now always replaces Stream.toList's stub, translates the stackless exception constructor
  (Forge's "time's up" signals crashed on it), and its checker no longer takes a parent's constructor for a class's own.
- pom.patch: the module without Forge's own screens, with the bridge.

`iphone/install.sh` signs the app, installs it and runs it (written from the steps that worked, not yet run as a script).

## Result on an iPhone Air, iOS 27.3 (2026-12-26)

One four-player Commander game, all AI at hard, seed 7: finished at turn 35 in 381 s with no exception or crash.
Cards loaded in 24.6 s. Java heap 390 MB after loading, 703 MB at most, 593 MB after the game; the app's whole memory wasn't
measured. A turn took 9 s in the middle and 27 s at the longest. 202 look-ahead rollouts, none failed: 0.5 a second, against
0.8 for the same build on an M5 Max and 3.8 for normal Java there, so the hard bots see less far ahead on the phone.
