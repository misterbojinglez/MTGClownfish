#!/usr/bin/env bash
# Play on a phone (or any browser) on the same Wi-Fi, against the bots, with the rules engine on this Mac.
# Prints the address to open. Anyone on the network can open it while this runs. Ctrl+C stops both.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
JAR="$ROOT/bridge/target/forge-bridge-0.1.0.jar"
# its own ports, so it can run beside the game on this Mac
BRIDGE_PORT="${BRIDGE_PORT:-7792}"
PORT="${PORT:-5199}"

[ -f "$JAR" ] || "$ROOT/scripts/build-engine.sh"
[ -d "$ROOT/client/node_modules" ] || (cd "$ROOT/client" && npm install)

RUN_DIR="$ROOT/bridge/target/run"
mkdir -p "$RUN_DIR/no-credentials" && cp "$JAR" "$RUN_DIR/phone-bridge.jar"
# without this Mac's Anthropic credentials: others on the network could otherwise spend them on gameplans
env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_PROFILE ANTHROPIC_CONFIG_DIR="$RUN_DIR/no-credentials" \
  "$JAVA_HOME/bin/java" -Xmx3g -Dbridge.port="$BRIDGE_PORT" -Dforge.assets="$ROOT/engine/forge/forge-gui" -jar "$RUN_DIR/phone-bridge.jar" &
BRIDGE=$!
(cd "$ROOT/client" && VITE_LAN_BRIDGE="$BRIDGE_PORT" exec node node_modules/vite/bin/vite.js --port "$PORT") &
VITE=$!
trap 'kill $BRIDGE $VITE 2>/dev/null' EXIT INT TERM

IP="$(ipconfig getifaddr en0 || ipconfig getifaddr en1 || echo "<this Mac's address>")"
echo "On your phone: http://$IP:$PORT/ (the game) or http://$IP:$PORT/phone/ (the touch prototype)"
wait
