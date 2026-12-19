const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Monorepo: Metro must resolve from apps/mobile, not the workspace root.
// expo/metro-config is hoisted to root node_modules, so __dirname here is root.
const projectRoot = path.resolve(__dirname, 'apps/mobile');
const config = getDefaultConfig(projectRoot);

config.projectRoot = projectRoot;
config.server.unstable_serverRoot = projectRoot;
config.watchFolders = [projectRoot];

module.exports = config;