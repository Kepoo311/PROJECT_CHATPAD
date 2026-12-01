const fs = require('node:fs');
const path = require('node:path');

// Load monorepo root .env so EXPO_PUBLIC_* variables work without duplicating .env
function loadRootEnv() {
  const candidates = [
    path.resolve(__dirname, '.env'),
    path.resolve(__dirname, '../.env'),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim();
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

loadRootEnv();

module.exports = ({ config }) => ({
  ...config,
  name: 'ChatPad',
  slug: 'chatpad-mobile',
  owner: 'kepoxx',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  splash: {
    image: './assets/splash-icon.png',
    resizeMode: 'contain',
    backgroundColor: '#0C1F3E',
  },
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.chatpad.mobile',
    infoPlist: {
      NSFaceIDUsageDescription:
        'Gunakan Face ID untuk membuka ruang catatan terkunci di ChatPad.',
      CADisableMinimumFrameDurationOnPhone: true,
    },
  },
  android: {
    package: 'com.chatpad.mobile',
    adaptiveIcon: {
      backgroundColor: '#0C1F3E',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-sqlite',
    'expo-secure-store',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        backgroundColor: '#0C1F3E',
        imageWidth: 180,
      },
    ],
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          'Gunakan biometrik untuk membuka catatan terkunci di ChatPad.',
      },
    ],
  ],
  extra: {
    ...config.extra,
    eas: {
      projectId: '2817c780-986c-4a30-8f31-e3627e963029',
      ...config.extra?.eas,
    },
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  },
});
