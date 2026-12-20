const { createRunOncePlugin, withAppBuildGradle } = require("expo/config-plugins");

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

const withNearbyConnections = createRunOncePlugin(
  (config) => {
    config = withNearbyConnectionsGradle(config);
    return config;
  },
  "nearby-connections",
  "1.0.0"
);

module.exports = withNearbyConnections;
