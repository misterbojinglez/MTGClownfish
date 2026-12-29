# The iPhone app

MTGClownfish on an iPhone with no Mac: the client's page (its phone layout) in a web view, and Forge with the bridge in the
same app, compiled ahead of time by RoboVM (MobiVM 2.3.24) along Forge's own forge-gui-ios route.

    ios/build.sh install         # build all of it and put it on the connected iPhone (a few minutes)
    ios/build.sh page install    # only the page changed
    ios/test/run.sh Commander 14 # a game that plays itself on the iPhone for 14 turns, silent, its log printed here

- `app/shell/Shell.m`: the app. It starts Java on a thread of its own, shows the page from the app's files (clownfish://app/)
  and passes messages between the two. `collector.c` keeps Java's memory collector from stopping the screen: without it the
  picture freezes several times a second. No Java may run on the main thread.
- `app/java/tabletop/ios/App.java`: Java's end of it, which starts the engine.
- `app/java/tabletop/bridge/`: `NativeLink`, which hands messages between the page and the bridge with no socket (iOS closes
  sockets in the background), and stand-ins for Gameplan and TableTalk, whose Claude API library isn't in the app.
- `client/src/native.ts`: the page's end of that link, and `native`, which is true in the app only.
- `patches/forge-gui-ios.patch`: what Forge's iOS build needed.
- `build/` (not in git): copies of Forge and the Maven folder, the compiler's cache, the app.
- `engine-test/`: the first test of the engine on an iPhone, kept as a record.

A friend's game can be joined with its code (the page then talks to their computer through the relay, and the app's own
engine waits), but not hosted: iOS would stop the game for everyone whenever the app is in the background.
Not in the app: Tabletalk, gameplans, hosting. The bridge must keep to Java that the iOS runtime has: no
`ConcurrentHashMap.newKeySet`, `Class.getRecordComponents` or `StackWalker`.
The log of the last run is `log.txt` in the app's folder in the Files app.
