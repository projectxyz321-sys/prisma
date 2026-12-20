const { createRunOncePlugin } = require("expo/config-plugins");

const withNearbyConnections = createRunOncePlugin(
  (config) => {
    return config;
  },
  "nearby-connections",
  "1.0.0"
);

module.exports = withNearbyConnections;
