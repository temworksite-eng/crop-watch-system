const { withAndroidManifest } = require('expo/config-plugins');
module.exports = (config) => withAndroidManifest(config, (updated) => {
  updated.modResults.manifest.application[0].$['android:usesCleartextTraffic'] = 'true';
  return updated;
});
