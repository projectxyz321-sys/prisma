const fs = require("fs");
const path = require("path");
const { createRunOncePlugin, withAndroidManifest, withAppBuildGradle, withDangerousMod } = require("expo/config-plugins");

const NEARBY_DEPENDENCY = 'implementation("com.google.android.gms:play-services-nearby:19.1.0")';

const withNearbyConnectionsGradle = (config) => {
  return withAppBuildGradle(config, (cfg) => {
    const contents = cfg.modResults.contents;
    if (!contents.includes('play-services-nearby')) {
      cfg.modResults.contents = contents.replace(
        /(implementation\("com\.facebook\.react:react-android"\))/,
        `$1\n\n    ${NEARBY_DEPENDENCY}`
      );
    }
    return cfg;
  });
};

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

const withNearbyConnectionsNative = (config) => {
  return withDangerousMod(config, [
    {
      platform: "android",
      modify: async (config) => {
        const pluginDir = path.dirname(__filename);
        const srcKotlin = path.join(pluginDir, "native", "NearbyConnectionsModule.kt");
        const srcConfig = path.join(pluginDir, "native", "expo-module.config.json");

        const projectRoot = config.projectRoot || path.resolve(pluginDir, "..");
        const destDir = path.join(projectRoot, "android", "app", "src", "main", "java", "com", "chattingapplication", "mobile", "bluetooth");
        fs.mkdirSync(destDir, { recursive: true });

        fs.copyFileSync(srcKotlin, path.join(destDir, "NearbyConnectionsModule.kt"));
        fs.copyFileSync(srcConfig, path.join(destDir, "expo-module.config.json"));

        return config;
      },
    },
  ]);
};

const withNearbyConnections = createRunOncePlugin(
  (config) => {
    config = withNearbyConnectionsNative(config);
    config = withNearbyConnectionsGradle(config);
    config = withNearbyConnectionsManifest(config);
    return config;
  },
  "nearby-connections",
  "1.0.0"
);

module.exports = withNearbyConnections;
