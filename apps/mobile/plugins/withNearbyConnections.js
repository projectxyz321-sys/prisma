const fs = require("fs");
const path = require("path");
const { createRunOncePlugin, withAndroidManifest } = require("expo/config-plugins");

const withNearbyConnectionsManifest = (config) => {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;

    const permissions = [
      "android.permission.BLUETOOTH",
      "android.permission.BLUETOOTH_ADMIN",
      "android.permission.BLUETOOTH_CONNECT",
      "android.permission.BLUETOOTH_SCAN",
      "android.permission.BLUETOOTH_ADVERTISE",
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.ACCESS_WIFI_STATE",
      "android.permission.CHANGE_WIFI_STATE",
    ];

    if (manifest.usesPermission) {
      const existing = manifest.usesPermission.map(
        (p) => p.$?.["android:name"] || p
      );
      for (const perm of permissions) {
        if (!existing.includes(perm)) {
          manifest.usesPermission.push({
            $: { "android:name": perm },
          });
        }
      }
    } else {
      manifest.usesPermission = permissions.map((perm) => ({
        $: { "android:name": perm },
      }));
    }

    const nearbyWifi = {
      $: { "android:name": "android.permission.NEARBY_WIFI_DEVICES" },
    };
    if (manifest.usesPermission) {
      const existing = manifest.usesPermission.map(
        (p) => p.$?.["android:name"] || p
      );
      if (!existing.includes("android.permission.NEARBY_WIFI_DEVICES")) {
        manifest.usesPermission.push(nearbyWifi);
      }
    }

    return cfg;
  });
};

const withNearbyConnections = createRunOncePlugin(
  (config) => {
    config = withNearbyConnectionsManifest(config);
    return config;
  },
  "nearby-connections",
  "1.0.0"
);

module.exports = withNearbyConnections;
