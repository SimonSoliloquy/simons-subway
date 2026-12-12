#!/bin/sh
# Build the store app and send it to TestFlight with the App Store Connect API key (no Xcode sign-in
# needed). The key stays outside the repo: ~/.appstoreconnect/private_keys/AuthKey_<KEY_ID>.p8.
# Usage: ASC_KEY_ID=... ASC_ISSUER_ID=... sh scripts/testflight.sh   (bump CURRENT_PROJECT_VERSION first)
set -e
cd "$(dirname "$0")/.."
: "${ASC_KEY_ID:?set ASC_KEY_ID}" "${ASC_ISSUER_ID:?set ASC_ISSUER_ID}"
KEY="$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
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
