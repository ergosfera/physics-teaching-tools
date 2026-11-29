#!/bin/bash
# Builds PhysicsCalculator.apk (Physics Calculator for Android) into build/PhysicsCalculator.apk.
# The app shows page/calculator.html, with the engine cut out of tools/teaching/notebook_calculator.html at every build.
# Needs JDK 17, Gradle 8.10 and the Android SDK (ANDROID_HOME); GitHub's Ubuntu runners have them.
# Set STICKY_KEYSTORE and STICKY_KEYSTORE_PASSWORD to sign with the release key (see build.gradle);
# without them the APK is signed with the debug key and won't install over a released version.
set -euo pipefail
cd "$(dirname "$0")"
gradle --no-daemon --console=plain assembleRelease
mkdir -p build
cp build/outputs/apk/release/*.apk build/PhysicsCalculator.apk
# The page must be inside, or the app opens blank
for f in calculator.html engine.js; do
  unzip -l build/PhysicsCalculator.apk | grep -q "assets/$f" || { echo "assets/$f is missing from the APK" >&2; exit 1; }
done
ls -l build/PhysicsCalculator.apk
