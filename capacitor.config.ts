import type { CapacitorConfig } from '@capacitor/cli';

/**
 * ⚠️ appId is your app's permanent identity on Google Play and the App Store.
 * Change it to a reverse-domain you own BEFORE you create the store listings. It cannot be changed later.
 */
const config: CapacitorConfig = {
  appId: 'com.lifeos.app',
  appName: 'Life',
  webDir: 'dist',

  ios: {
    // Page is edge-to-edge (viewport-fit=cover); safe areas are padded in CSS (see index.css).
    contentInset: 'never',
  },

  plugins: {
    FirebaseAuthentication: {
      // The app keeps using the Firebase *web* SDK for Firestore, so the plugin only fetches the
      // Google/Apple credential natively and we sign in to the web SDK with it (see src/lib/nativeAuth.ts).
      skipNativeAuth: true,
      providers: ['google.com', 'apple.com'],
    },
    // Live updates: the app downloads new web code itself (see LIVE_UPDATES.md). Checks are done in src/services/liveUpdate.ts.
    CapacitorUpdater: {
      autoUpdate: false,
    },
    SystemBars: {
      insetsHandling: 'css',
      // LIGHT = dark status-bar icons for a light app background. Flip to DARK if icons are hard to see.
      style: 'LIGHT',
    },
  },
};

export default config;
