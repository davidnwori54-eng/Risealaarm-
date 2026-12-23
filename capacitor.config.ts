import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.riseup.alarm',
  appName: 'RiseUp',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Never enable cleartext HTTP; Android talks exclusively over HTTPS.
    cleartext: false,
  },
  android: {
    backgroundColor: '#06090F',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    FirebaseAuthentication: {
      // Return the native Google ID token to Firebase JS SDK so Firestore
      // (with custom databaseId) and server Bearer tokens share one session.
      skipNativeAuth: true,
      providers: ['google.com'],
    },
  },
};

export default config;
