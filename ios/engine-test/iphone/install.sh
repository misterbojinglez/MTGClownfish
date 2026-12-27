#!/bin/bash
# Sign the app compile.sh made, install it on a connected iPhone and run it with its output shown here.
#   install.sh <iosapp folder> <iPhone UDID> <work folder>
# Needs a valid "Apple Development" certificate (security find-identity -v -p codesigning). If the Mac has one but calls it
# invalid, Apple's intermediate is missing: https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer
set -euo pipefail
APP_IN=$1; DEV=$2; W=$3; HERE=$(cd "$(dirname "$0")" && pwd)
ID=$(security find-identity -v -p codesigning | awk '/Apple Development/{id=$2} END{print id}')
# a tiny app with the same bundle id, only so that Xcode fetches a provisioning profile
xcodebuild -project "$HERE/profile/Stub.xcodeproj" -scheme EngineTest -destination "id=$DEV" -derivedDataPath "$W/dd" \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration build > "$W/profile.log" 2>&1
A=$W/EngineTest.app; rm -rf "$A"; cp -R "$APP_IN" "$A"; rm -rf "$A/_CodeSignature"
cp "$W/dd/Build/Products/Debug-iphoneos/EngineTest.app/embedded.mobileprovision" "$A/"
xattr -cr "$A"; chmod -R u+rwX,go+rX,go-w "$A"
codesign -f -s "$ID" --entitlements "$HERE/entitlements.plist" --generate-entitlement-der "$A"
xcrun devicectl device install app --device "$DEV" "$A"
xcrun devicectl device process launch --console --terminate-existing --device "$DEV" app.mtgclownfish.enginetest
