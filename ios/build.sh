#!/usr/bin/env bash
# Builds the iPhone app: the client's page, and Forge with the bridge compiled ahead of time by RoboVM (Forge's own
# forge-gui-ios route), in one app that needs no Mac to play. Puts it on a connected iPhone too:
#   ios/build.sh              build everything into ios/build/MTGClownfish.app, not signed
#   ios/build.sh install      the same, then sign it and install it on the connected iPhone
#   ios/build.sh page [install]   only the page changed: keep the engine compiled last time
# Needs Xcode, Java 17, Maven, Node, and scripts/build-engine.sh run first. To install: an "Apple Development" certificate
# (Xcode > Settings > Accounts), the iPhone on a cable with Developer Mode on. DEVICE picks one iPhone of several.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
B="$ROOT/ios/build"; F="$B/forge"; APP="$B/MTGClownfish.app"; RVM=2.3.24
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"; export PATH="$JAVA_HOME/bin:/opt/homebrew/bin:$PATH"
PAGE_ONLY=""; INSTALL=""
for a in "$@"; do case "$a" in page) PAGE_ONLY=1 ;; install) INSTALL=1 ;; *) echo "unknown: $a" >&2; exit 1 ;; esac; done
JAR="$ROOT/bridge/target/forge-bridge-0.1.0.jar"
[ -f "$JAR" ] || { echo "run scripts/build-engine.sh first" >&2; exit 1; }
mkdir -p "$B/logs" "$B/stage"
step() { echo "== $1"; }
# a long step's output goes to a log, whose end is shown if it fails
logged() { local log="$B/logs/$1.log"; shift; "$@" > "$log" 2>&1 || { tail -30 "$log" >&2; echo "failed: see $log" >&2; exit 1; }; }

step "page"
[ -d "$ROOT/client/node_modules" ] || (cd "$ROOT/client" && npm install)
rm -rf "$B/stage/www"
(cd "$ROOT/client" && logged page node node_modules/vite/bin/vite.js build --outDir "$B/stage/www" --emptyOutDir)
# (Card Bling makes no art depth on a phone, so its model's runtime stays out)
find "$B/stage/www" -name '*.wasm' -delete; rm -rf "$B/stage/www/card-cache-sw.js" "$B/stage/www/phone"

if [ -z "$PAGE_ONLY" ]; then
  step "tools and a copy of Forge"
  # its own copy of the Maven folder: the conversion replaces libraries in it
  if [ ! -d "$F" ]; then
    cp -cR "$ROOT/engine/forge" "$F"
    git -C "$F" apply "$ROOT/ios/patches/forge-gui-ios.patch"
  fi
  mkdir -p "$B/home/.m2"
  [ -d "$B/home/.m2/repository" ] || cp -cR ~/.m2/repository "$B/home/.m2/repository"
  # Forge as build-engine.sh last built it
  rm -rf "$B/home/.m2/repository/forge/"{forge,forge-core,forge-game,forge-ai,forge-gui}
  cp -cR ~/.m2/repository/forge/{forge,forge-core,forge-game,forge-ai,forge-gui} "$B/home/.m2/repository/forge/"
  mkdir -p "$B/rvm"
  MVN=https://repo1.maven.org/maven2/com/mobidevelop/robovm
  for a in robovm-objc robovm-cocoatouch robovm-dist-compiler; do
    [ -f "$B/rvm/$a.jar" ] || { curl -fsSL -o "$B/rvm/$a.part" "$MVN/$a/$RVM/$a-$RVM.jar" && mv "$B/rvm/$a.part" "$B/rvm/$a.jar"; }
  done
  [ -d "$B/rvm/dist-$RVM/robovm-$RVM" ] || { mkdir -p "$B/rvm/dist-$RVM"; curl -fsSL "$MVN/robovm-dist/$RVM/robovm-dist-$RVM-nocompiler.tar.gz" | tar xz -C "$B/rvm/dist-$RVM"; }

  step "bridge"
  rm -rf "$B/bridge"; mkdir -p "$B/bridge/src" "$B/bridge/classes"
  cp -R "$ROOT/bridge/src/main/java/." "$B/bridge/src/"
  # stand-ins for what needs the Claude API library; the app's own classes go in with Forge's iOS module
  cp "$ROOT/ios/app/java/tabletop/bridge/"*.java "$B/bridge/src/tabletop/bridge/"
  logged bridge javac --release 17 -proc:none -cp "$JAR" -d "$B/bridge/classes" $(find "$B/bridge/src" -name '*.java')
  [ ! -d "$ROOT/bridge/src/main/resources" ] || cp -R "$ROOT/bridge/src/main/resources/." "$B/bridge/classes/"
  jar cf "$B/bridge/bridge.jar" -C "$B/bridge/classes" .

  step "Forge and the bridge, converted for iOS's Java"
  convert() (
    export HOME="$B/home" JAVA_TOOL_OPTIONS="-Duser.home=$B/home" APP_ID=app.mtgclownfish APP_EXEC=MTGClownfish
    cd "$B" && mvn -q install:install-file -Dfile="$B/bridge/bridge.jar" -DpomFile="$ROOT/bridge/pom.xml"
    cd "$F/forge-gui-ios"
    # the module without Forge's own screens: only its stand-ins for missing Java, and the app
    [ -d src/forge/compat ] && find src -mindepth 1 -maxdepth 1 ! -name forge -exec rm -rf {} + && find src/forge -mindepth 1 -maxdepth 1 ! -name compat -exec rm -rf {} +
    mkdir -p src/tabletop && cp -R "$ROOT/ios/app/java/tabletop/ios" src/tabletop/
    sed '/^bootstrap$/,$d' pipeline/ios-pipeline.sh > pipeline/lib.sh
    printf 'set -e\n. "$(dirname "$0")/lib.sh"\nbootstrap; classpath; build_module\n' > pipeline/run.sh
    bash pipeline/run.sh
  )
  logged convert convert

  step "card data"
  RES="$ROOT/engine/forge/forge-gui/res"; mkdir -p "$B/stage/res"
  rsync -a --delete --exclude=.DS_Store --exclude=/cardsfolder --exclude=/adventure --exclude=/music --exclude=/skins --exclude=/sound --exclude=/tutorial --exclude=/howto.txt "$RES/" "$B/stage/res/"
  mkdir -p "$B/stage/res/cardsfolder"; rm -f "$B/stage/res/cardsfolder/cardsfolder.zip"
  (cd "$RES/cardsfolder" && zip -qr "$B/stage/res/cardsfolder/cardsfolder.zip" . -x '.*' '*/.*')
fi

step "app"
# what surrounds Java: the screen, the page, and the collector's list of threads
for f in Shell.m collector.c; do
  xcrun -sdk iphoneos clang -arch arm64 -mios-version-min=16.0 -O2 -Wall $([ "$f" = Shell.m ] && echo -fobjc-arc) -I"$JAVA_HOME/include" -I"$JAVA_HOME/include/darwin" -c "$ROOT/ios/app/shell/$f" -o "$B/${f%.*}.o"
done
sed -e "s#@ROOT@#$ROOT#g" -e "s#@BUILD@#$B#g" "$ROOT/ios/app/config.xml" > "$B/config.xml"
W="$F/tmp/jvmdg/work"; CP="$F/forge-gui-ios/target/classes"
for j in $(ls "$W"/out/*.jar | grep -vE 'java-function-stubs|java-nio-supply|jvmdowngrader-java-api|streamsupport|osx-|linux-') "$W/java-time-supply.jar" \
  "$F/tmp/jvmdg/"{java-nio-supply,java-function-stubs,streamsupport-1.7.4,streamsupport-cfuture-1.7.4}.jar "$B/rvm/robovm-objc.jar" "$B/rvm/robovm-cocoatouch.jar"; do CP="$CP:$j"; done
compile() {
  rm -rf "$APP"; mkdir -p "$B/cache" "$B/tmp"
  HOME="$B/home" ROBOVM_HOME="$B/rvm/dist-$RVM/robovm-$RVM" java -Xmx12g -Duser.home="$B/home" -cp "$B/rvm/robovm-dist-compiler.jar" org.robovm.compiler.AppCompiler \
    -verbose -config "$B/config.xml" -os ios -skipsign -arch arm64 -cache "$B/cache" -tmp "$B/tmp" -d "$APP" -cp "$CP"
}
logged compile compile
python3 -I "$ROOT/ios/app/set-entry.py" "$APP/MTGClownfish" clownfish_entry
logged assets xcrun actool "$ROOT/ios/app/Assets.xcassets" "$ROOT/ios/app/AppIcon.icon" --compile "$APP" --platform iphoneos --minimum-deployment-target 16.0 --app-icon AppIcon --output-partial-info-plist "$B/icon.plist"
rm -rf "$APP/_CodeSignature"
echo "built $APP ($(du -sh "$APP" | cut -f1))"
[ -n "$INSTALL" ] || exit 0

step "signing and installing"
ID=$(security find-identity -v -p codesigning | awk '/Apple Development/{id=$2} END{print id}')
[ -n "$ID" ] || { echo "no valid Apple Development certificate (if there is one but it's called invalid, Apple's intermediate is missing: https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer)" >&2; exit 1; }
TEAM="${TEAM:-$(security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject -nameopt multiline | awk -F'= ' '/organizationalUnitName/{print $2}')}"
DEVICE="${DEVICE:-$(xcrun devicectl list devices 2>/dev/null | grep -i iphone | grep -iE ' (connected|available)' | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1 || true)}"
[ -n "$DEVICE" ] || { echo "no iPhone connected" >&2; exit 1; }
# a tiny app with the same identifier, only so that Xcode fetches a provisioning profile for it
logged profile xcodebuild -project "$ROOT/ios/app/signing/Profile.xcodeproj" -scheme MTGClownfish -destination "id=$DEVICE" -derivedDataPath "$B/profile" \
  DEVELOPMENT_TEAM="$TEAM" -allowProvisioningUpdates -allowProvisioningDeviceRegistration build
cp "$B/profile/Build/Products/Debug-iphoneos/MTGClownfish.app/embedded.mobileprovision" "$APP/"
cat > "$B/entitlements.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>application-identifier</key><string>$TEAM.app.mtgclownfish</string>
<key>com.apple.developer.team-identifier</key><string>$TEAM</string>
<key>get-task-allow</key><true/>
</dict></plist>
P
xattr -cr "$APP"; chmod -R u+rwX,go+rX,go-w "$APP"
logged sign codesign -f -s "$ID" --entitlements "$B/entitlements.plist" --generate-entitlement-der "$APP"
logged install xcrun devicectl device install app --device "$DEVICE" "$APP"
echo "installed on the iPhone"
