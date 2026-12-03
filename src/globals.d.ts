// Filled in by vite.config.ts at build time.
declare const __BUILD_ID__: string;
declare const __NATIVE_ID__: string;

interface ImportMetaEnv {
  /** Where the live-update feed lives (set by the GitHub build). */
  readonly VITE_UPDATE_URL?: string;
}
