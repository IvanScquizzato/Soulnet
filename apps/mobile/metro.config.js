// El modelo compartido vive fuera de la app (packages/model): Metro tiene que mirarlo también.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const model = path.resolve(__dirname, '../../packages/model');
config.watchFolders = [model];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
