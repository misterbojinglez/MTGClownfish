#!/usr/bin/env bash
# Signs MTGClownfish.app for downloading from the web, and has Apple notarize it, so it opens without a warning.
#   scripts/sign-mac.sh path/to/MTGClownfish.app
# Called by package.sh. What it does depends on what this Mac has:
#   a "Developer ID Application" certificate in the keychain (MAC_SIGN_ID picks one, if there are several):
#     signed with it, under the hardened runtime
#   and a notarization login saved as "mtgclownfish" (or NOTARY_PROFILE):
#     sent to Apple, and its approval attached to the app. To save one (it asks for an app-specific password, made at
#     account.apple.com):  xcrun notarytool store-credentials mtgclownfish --apple-id YOU --team-id TEAM
#   neither: signed ad hoc, enough to run on Apple Silicon after "Open Anyway"
# HARDENED_TEST=1 signs ad hoc but under the hardened runtime, to try that without a certificate (not for sharing).
# The last line printed says which it was: notarized, signed or adhoc.
set -euo pipefail
APP="${1:?usage: sign-mac.sh path/to/MTGClownfish.app}"
ENT="$(cd "$(dirname "$0")/../desktop/build" && pwd)"
PROFILE="${NOTARY_PROFILE:-mtgclownfish}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

ID=""
if [ -z "${HARDENED_TEST:-}" ]; then
  ID="${MAC_SIGN_ID:-$(security find-identity -v -p codesigning | sed -n 's/.*) \([0-9A-F]\{40\}\) "Developer ID Application.*/\1/p' | head -1)}"
fi
if [ -z "$ID" ] && [ -z "${HARDENED_TEST:-}" ]; then
  codesign --force --deep --sign - "$APP"
  codesign --verify --deep --strict "$APP"
  echo adhoc
  exit
fi

cp "$ENT/entitlements.app.plist" "$ENT/entitlements.java.plist" "$TMP/"
STAMP=--timestamp
if [ -n "${HARDENED_TEST:-}" ]; then
  ID=-
  STAMP=--timestamp=none
  # with no team to its name, code can't load even its own libraries
  for f in app java; do plutil -insert 'com\.apple\.security\.cs\.disable-library-validation' -bool true "$TMP/entitlements.$f.plist"; done
fi
sign() { codesign --force --options runtime "$STAMP" --sign "$ID" "$@" 2>&1 | { grep -v 'replacing existing signature' || true; }; }
is_code() { file -b "$1" | grep -q 'Mach-O'; }

# from the inside out: everything a signature covers has to be signed before it
RUNTIME="$APP/Contents/Resources/game/runtime"
while IFS= read -r -d '' f; do
  if is_code "$f"; then
    if [[ "$(file -b "$f")" == *executable* ]]; then sign --entitlements "$TMP/entitlements.java.plist" "$f"; else sign "$f"; fi
  fi
done < <(find "$RUNTIME" -type f -print0)
while IFS= read -r -d '' f; do
  if is_code "$f"; then sign "$f"; fi
done < <(find "$APP/Contents/Frameworks" -type f \( -path '*.framework/*/Libraries/*' -o -path '*.framework/*/Helpers/*' -o -path '*.framework/*/Resources/*' \) -print0)
for f in "$APP"/Contents/Frameworks/*.framework; do sign "$f"; done
for f in "$APP"/Contents/Frameworks/*.app; do sign --entitlements "$TMP/entitlements.app.plist" "$f"; done
sign --entitlements "$TMP/entitlements.app.plist" "$APP"
codesign --verify --deep --strict "$APP"

if [ "$ID" = - ]; then
  echo adhoc
  exit
fi
if ! xcrun notarytool history --keychain-profile "$PROFILE" >/dev/null 2>&1; then
  echo "signed, but not notarized: no working notarization login \"$PROFILE\" in the keychain (see the top of sign-mac.sh)" >&2
  echo signed
  exit
fi
echo "sending it to Apple to be notarized…" >&2
ditto -c -k --keepParent "$APP" "$TMP/app.zip"
xcrun notarytool submit "$TMP/app.zip" --keychain-profile "$PROFILE" --wait --output-format json > "$TMP/result.json" || true
status=$(plutil -extract status raw -o - "$TMP/result.json" 2>/dev/null || echo unknown)
if [ "$status" != Accepted ]; then
  echo "Apple didn't accept it ($status):" >&2
  cat "$TMP/result.json" >&2
  id=$(plutil -extract id raw -o - "$TMP/result.json" 2>/dev/null) && xcrun notarytool log "$id" --keychain-profile "$PROFILE" >&2
  exit 1
fi
xcrun stapler staple "$APP" >&2
spctl --assess --type execute --verbose "$APP" >&2
echo notarized
