// Prevent Metro from resolving the server root to the monorepo workspace root.
// Without this, getMetroServerRoot() returns the workspace root, causing
// convertEntryPointToRelative() to produce "apps/mobile/index.js" instead of
// "index.js", which createBundleUrlPath() wraps as /apps/mobile/index.bundle.
process.env.EXPO_NO_METRO_WORKSPACE_ROOT = '1';

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Monorepo: Metro must resolve from apps/mobile, not the workspace root.
// expo/metro-config is hoisted to root node_modules, so __dirname here is root.
const projectRoot = path.resolve(__dirname, 'apps/mobile');
const config = getDefaultConfig(projectRoot);

config.projectRoot = projectRoot;
config.watchFolders = [projectRoot];

module.exports = config;
