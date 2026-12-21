#!/usr/bin/env node
/**
 * Restore native Bluetooth (PRISMA Nearby Connections) files after `expo prebuild`.
 *
 * Expo prebuild regenerates android/ and can wipe the native module files and
 * Gradle changes written by the config plugin. This script re-applies them so a
 * CI/debug build includes the Nearby Connections module.
 */
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const BLUETOOTH_PKG = "com.chattingapplication.mobile.bluetooth";
const DEST_DIR = path.join(
  ROOT,
  "android",
  "app",
  "src",
  "main",
  "java",
  ...BLUETOOTH_PKG.split("."),
);
const PLUGIN_DIR = path.join(ROOT, "plugins", "native");

const PERMISSIONS = [
  "android.permission.BLUETOOTH",
  "android.permission.BLUETOOTH_ADMIN",
  "android.permission.BLUETOOTH_CONNECT",
  "android.permission.BLUETOOTH_SCAN",
  "android.permission.BLUETOOTH_ADVERTISE",
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.ACCESS_WIFI_STATE",
  "android.permission.CHANGE_WIFI_STATE",
  "android.permission.NEARBY_WIFI_DEVICES",
];

function ensureNativeFiles() {
  fs.mkdirSync(DEST_DIR, { recursive: true });
  for (const file of [
    "NearbyConnectionsModule.kt",
    "expo-module.config.json",
  ]) {
    const src = path.join(PLUGIN_DIR, file);
    const dest = path.join(DEST_DIR, file);
    if (!fs.existsSync(src)) {
      console.error(`Missing native source: ${src}`);
      process.exit(1);
    }
    fs.copyFileSync(src, dest);
    console.log(`restored ${path.relative(ROOT, dest)}`);
  }
}

function ensureGradleDependency() {
  const gradlePath = path.join(ROOT, "android", "app", "build.gradle");
  if (!fs.existsSync(gradlePath)) {
    console.error(`Missing Gradle file: ${gradlePath}`);
    process.exit(1);
  }
  let contents = fs.readFileSync(gradlePath, "utf8");
  if (contents.includes("play-services-nearby")) {
    console.log("Gradle dependency already present");
    return;
  }
  const marker = 'implementation("com.facebook.react:react-android")';
  if (!contents.includes(marker)) {
    console.error("Could not find react-android dependency to augment");
    process.exit(1);
  }
  contents = contents.replace(
    marker,
    `${marker}\n\n    implementation("com.google.android.gms:play-services-nearby:19.1.0")`,
  );
  fs.writeFileSync(gradlePath, contents);
  console.log("added play-services-nearby dependency");
}

function ensureManifestPermissions() {
  const manifestPath = path.join(
    ROOT,
    "android",
    "app",
    "src",
    "main",
    "AndroidManifest.xml",
  );
  if (!fs.existsSync(manifestPath)) {
    console.error(`Missing manifest: ${manifestPath}`);
    process.exit(1);
  }
  let contents = fs.readFileSync(manifestPath, "utf8");
  const missing = PERMISSIONS.filter(
    (perm) => !contents.includes(`android:name="${perm}"`),
  );
  if (missing.length === 0) {
    console.log("manifest permissions already present");
    return;
  }
  const entries = missing
    .map((perm) => `  <uses-permission android:name="${perm}" />`)
    .join("\n");
  contents = contents.replace("</manifest>", `${entries}\n</manifest>`);
  fs.writeFileSync(manifestPath, contents);
  console.log(`added ${missing.length} manifest permission(s)`);
}

ensureNativeFiles();
ensureGradleDependency();
ensureManifestPermissions();
console.log("native Bluetooth preparation complete");
