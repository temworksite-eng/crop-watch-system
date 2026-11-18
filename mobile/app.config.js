const origin = process.env.EXPO_PUBLIC_CROPWATCH_ORIGIN || 'https://cropwatch-caraga.onrender.com';
const projectId = process.env.CROPWATCH_EAS_PROJECT_ID || '072bb03f-b8ec-4d13-b7be-227fa0ed010b';
const fs = require('node:fs');
const path = require('node:path');
const localGoogleServicesFile = './google-services.json';
const googleServicesFile = process.env.CROPWATCH_GOOGLE_SERVICES_FILE ||
  (fs.existsSync(path.join(__dirname, localGoogleServicesFile)) ? localGoogleServicesFile : undefined);
const allowLocalHttp = process.env.CROPWATCH_LOCAL_HTTP === '1';

module.exports = {
  expo: {
    name: 'CropWatch Caraga',
    slug: 'cropwatch-caraga',
    version: '2.1.1',
    scheme: 'cropwatch',
    orientation: 'default',
    icon: './assets/icon.png',
    android: {
      package: 'ph.cropwatch.caraga',
      versionCode: 6,
      softwareKeyboardLayoutMode: 'resize',
      allowBackup: false,
      ...(googleServicesFile ? { googleServicesFile } : {}),
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#233e2e',
      },
    },
    ios: { bundleIdentifier: 'ph.cropwatch.caraga', supportsTablet: true },
    plugins: [
      'expo-secure-store',
      'expo-sqlite',
      'expo-video',
      ['expo-camera', { cameraPermission: 'Allow CropWatch to photograph crop evidence.', recordAudioAndroid: false }],
      ['expo-image-picker', { photosPermission: 'Choose a picture for your CropWatch profile.', cameraPermission: 'Allow CropWatch to capture crop photos.', microphonePermission: false }],
      ['expo-notifications', { color: '#233e2e', defaultChannel: 'case-updates' }],
      ...(allowLocalHttp ? ['./local-http-plugin.js'] : []),
    ],
    extra: { apiOrigin: origin, localHttp: allowLocalHttp, ...(projectId ? { eas: { projectId } } : {}) },
  },
};
