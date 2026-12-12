#!/bin/sh
# Build the store app and send it to TestFlight with the App Store Connect API key (no Xcode sign-in
# needed). The key stays outside the repo: ~/.appstoreconnect/private_keys/AuthKey_<KEY_ID>.p8.
# Usage: ASC_KEY_ID=... ASC_ISSUER_ID=... sh scripts/testflight.sh   (bump CURRENT_PROJECT_VERSION first)
set -e
cd "$(dirname "$0")/.."
: "${ASC_KEY_ID:?set ASC_KEY_ID}" "${ASC_ISSUER_ID:?set ASC_ISSUER_ID}"
KEY="$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
# Apple's own rule set first (Simon, 2026-12-12: never send a build at odds with what App Store
# Connect has emailed about). Every "issues" email so far and how each is checked here:
#   ITMS-90725 (builds 1-13): built with the iOS 26.5 SDK; from April 2027 uploads need the iOS 27
#     SDK (Xcode 27 or later). Refused below unless ALLOW_OLD_SDK=1 is set on purpose.
#   ITMS-90683 (builds 1-3): no NSLocationAlwaysAndWhenInUseUsageDescription. Checked below.
# After every upload: read App Store Connect's email for the build before calling it done.
SDK=$(xcrun --sdk iphoneos --show-sdk-version)
if [ "${SDK%%.*}" -lt 27 ] && [ "$ALLOW_OLD_SDK" != 1 ]; then
  echo "refused: iOS SDK $SDK; Apple's ITMS-90725 needs the iOS 27 SDK (Xcode 27). Install Xcode 27, or set ALLOW_OLD_SDK=1 knowingly." >&2
  exit 2
fi
for k in NSLocationWhenInUseUsageDescription NSLocationAlwaysAndWhenInUseUsageDescription NSMotionUsageDescription ITSAppUsesNonExemptEncryption; do
  /usr/libexec/PlistBuddy -c "Print :$k" ios/App/App/Info.plist > /dev/null 2>&1 || { echo "refused: Info.plist lacks $k (ITMS-90683)" >&2; exit 2; }
done
# App Store Preflight checks (skill ~/.claude/skills/app-store-preflight-skills, run 2026-12-12):
#   5.1.1 privacy manifest: the app and the widget use UserDefaults, so each ships PrivacyInfo.xcprivacy.
#   5.1.1(i) privacy policy reachable in the app: the footer links to /privacy/.
#   armv7 is a 32-bit requirement from the old Capacitor template; the app is arm64.
for f in ios/App/App/PrivacyInfo.xcprivacy ios/App/SubwayWidgets/PrivacyInfo.xcprivacy; do
  plutil -lint "$f" > /dev/null 2>&1 || { echo "refused: $f missing or broken (privacy manifest, guideline 5.1.1)" >&2; exit 2; }
done
grep -q 'simons-subway/privacy/' index.html || { echo "refused: no in-app Privacy link (guideline 5.1.1(i))" >&2; exit 2; }
if grep -q '<string>armv7</string>' ios/App/App/Info.plist; then echo "refused: Info.plist still requires armv7" >&2; exit 2; fi
BUILD=$(grep -m1 'CURRENT_PROJECT_VERSION = ' ios/App/App.xcodeproj/project.pbxproj | tr -dc 0-9)
ARCHIVE="release/apple/SimonsSubway-1.0-$BUILD.xcarchive"
PATH="/usr/local/bin:$PATH" npm run build:app > release/apple/web-build.log 2>&1
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination generic/platform=iOS \
  -archivePath "$ARCHIVE" -allowProvisioningUpdates -packageAuthorizationProvider netrc \
  -authenticationKeyPath "$KEY" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID" \
  archive > release/apple/archive.log 2>&1
rm -rf "release/apple/export-$BUILD"
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist release/apple/ExportOptions.plist \
  -exportPath "release/apple/export-$BUILD" -allowProvisioningUpdates \
  -authenticationKeyPath "$KEY" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID" \
  > release/apple/upload.log 2>&1
grep -q 'Upload succeeded' release/apple/upload.log && echo "build $BUILD uploaded"
