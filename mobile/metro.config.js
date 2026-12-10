const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Include the address rules shared with the website and API.
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../public/assets')];

module.exports = config;
