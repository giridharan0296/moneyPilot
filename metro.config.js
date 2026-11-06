const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Web only (used for browser testing): stub expo-sqlite, whose web worker
// needs a wasm file that isn't installed. Native platforms are unaffected.
const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && moduleName === 'expo-sqlite') {
    return { type: 'sourceFile', filePath: require('path').join(__dirname, 'web-test', 'expo-sqlite-stub.js') };
  }
  const resolved = (upstreamResolve ?? context.resolveRequest)(context, moduleName, platform);
  // Web only: react-native-web's Alert is a no-op; use the test shim instead.
  if (platform === 'web' && resolved?.filePath && /react-native-web[\\/]dist[\\/](cjs[\\/])?exports[\\/]Alert[\\/]index\.js$/.test(resolved.filePath)) {
    return { type: 'sourceFile', filePath: require('path').join(__dirname, 'web-test', 'alert-shim.js') };
  }
  return resolved;
};

module.exports = config;
