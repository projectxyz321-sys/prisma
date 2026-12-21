const { createRunOncePlugin, withAndroidManifest } = require("expo/config-plugins");

// The Nearby Connections Kotlin module and its Gradle dependency live in the
// autolinkable local module at `modules/nearby-connections`. This plugin only
// injects the required Bluetooth permissions into the Android manifest.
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

const withNearbyConnectionsManifest = (config) => {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;

    if (!manifest.manifest.hasOwnProperty("uses-permission")) {
      manifest.manifest["uses-permission"] = [];
    }
    const existing = manifest.manifest["uses-permission"].map(
      (p) => p.$?.["android:name"] || p,
    );
    for (const perm of PERMISSIONS) {
      if (!existing.includes(perm)) {
        manifest.manifest["uses-permission"].push({
          $: { "android:name": perm },
        });
      }
    }

    return cfg;
  });
};

const withNearbyConnections = createRunOncePlugin(
  (config) => withNearbyConnectionsManifest(config),
  "nearby-connections",
  "1.0.0"
);

module.exports = withNearbyConnections;
