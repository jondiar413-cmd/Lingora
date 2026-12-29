// Metro config for the pnpm/Turborepo monorepo: watch the workspace root so
// @lingora/shared and @lingora/design-tokens (TypeScript sources) resolve.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
// NOTE: do NOT set disableHierarchicalLookup with pnpm: transitive deps are
// symlinked inside node_modules/.pnpm/<pkg>/node_modules and Metro must be
// able to walk up into those folders (e.g. expo -> expo-modules-core,
// expo-router -> @expo/metro-runtime, @babel/runtime).

module.exports = config;
