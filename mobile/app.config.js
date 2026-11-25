const origin = process.env.EXPO_PUBLIC_CROPWATCH_ORIGIN || 'https://cropwatch-caraga.onrender.com';
const projectId = process.env.CROPWATCH_EAS_PROJECT_ID || '072bb03f-b8ec-4d13-b7be-227fa0ed010b';
const fs = require('node:fs');
const path = require('node:path');
const packageId = 'ph.cropwatch.caraga';
const localGoogleServicesFile = './google-services.json';
const googleServicesFile = process.env.CROPWATCH_GOOGLE_SERVICES_FILE ||
  (fs.existsSync(path.join(__dirname, localGoogleServicesFile)) ? localGoogleServicesFile : undefined);
const allowLocalHttp = process.env.CROPWATCH_LOCAL_HTTP === '1';
const apiUrl = new URL(origin);
const localHost = ['10.0.2.2', 'localhost', '127.0.0.1'].includes(apiUrl.hostname);
if (apiUrl.origin !== origin || (apiUrl.protocol !== 'https:' && !(allowLocalHttp && localHost && apiUrl.protocol === 'http:'))) {
  throw new Error('Configure the CropWatch API origin as an HTTPS origin.');
}
if (allowLocalHttp && (!localHost || apiUrl.protocol !== 'http:')) {
  throw new Error('The local HTTP build profile requires a local development origin.');
}
if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(projectId)) {
  throw new Error('Set CROPWATCH_EAS_PROJECT_ID to the UUID of the intended Expo project.');
}
if (googleServicesFile) {
  let firebase;
  try {
    firebase = JSON.parse(fs.readFileSync(path.resolve(__dirname, googleServicesFile), 'utf8'));
  } catch {
    throw new Error('The configured Firebase Android client file could not be read.');
  }
  const sensitive = /"(?:private_key(?:_id)?|client_email|service_account|refresh_token|access_token)"\s*:/i;
  if (sensitive.test(JSON.stringify(firebase)) || !firebase?.project_info?.project_id
      || !Array.isArray(firebase.client)
      || !firebase.client.some(client => client?.client_info?.android_client_info?.package_name === packageId
        && client.client_info.mobilesdk_app_id)) {
    throw new Error('Provide Firebase Android client configuration for ph.cropwatch.caraga.');
  }
}

module.exports = {
  expo: {
    name: 'CropWatch Caraga',
    slug: 'cropwatch-caraga',
    version: '2.1.1',
    scheme: 'cropwatch',
    orientation: 'default',
    icon: './assets/icon.png',
    android: {
      package: packageId,
      versionCode: 10,
      softwareKeyboardLayoutMode: 'resize',
      allowBackup: false,
      blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.SYSTEM_ALERT_WINDOW'],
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
    extra: { apiOrigin: origin, localHttp: allowLocalHttp, androidPushConfigured: Boolean(googleServicesFile), eas: { projectId } },
  },
};
