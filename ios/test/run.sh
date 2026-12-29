#!/usr/bin/env bash
# Plays a game by itself in the installed app on a connected iPhone, with the sound off, and prints the app's log.
#   ios/test/run.sh ["Commander"|"Duel"|"Commander duel"] [turns]
set -euo pipefail
# (what follows -- is the app's: devicectl has a --quiet of its own)
HERE="$(cd "$(dirname "$0")" && pwd)"
DEVICE="${DEVICE:-$(xcrun devicectl list devices 2>/dev/null | grep -i iphone | grep -i connected | grep -oE '[0-9A-F]{8}-[0-9A-F]{16}' | head -1)}"
JS="$( (printf 'const GAME = "%s", TURNS = %s;\n' "${1:-Commander}" "${2:-12}"; cat "$HERE/autoplay.js") | base64 | tr -d '\n')"
exec xcrun devicectl device process launch --console --terminate-existing --device "$DEVICE" app.mtgclownfish -- --quiet --console "--run=$JS"
