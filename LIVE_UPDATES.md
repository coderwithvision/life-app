# Live updates (no new APK for every change)

Every push to `main` builds the app and also publishes the new web code (screens and logic) to GitHub Pages.
The installed app checks for it when you open it, downloads it quietly, and shows **Update ready, Restart now**.

## One-time setup

1. GitHub repo, **Settings**, **Pages**, **Source: GitHub Actions** (the build can usually set this itself).
2. Install one fresh APK (the first build that contains live updates). After that, installing APKs is rarely needed.

## Day to day

Change pushed, build green (about 4 minutes), open the app on the phone. Within a few seconds a banner appears: **Restart now**.
If you tap the cross instead, the update is used the next time the app is closed and reopened.
If a new version is broken and the app cannot start, it falls back to the previous version by itself.

## When a new APK is still needed

Live updates carry web code only. A new APK is needed when the **native shell** changes: a new Capacitor plugin, permission,
app icon, ad ids, or `capacitor.config.ts` / `scripts/patch-native.mjs` edits. The build detects this (the "native" fingerprint
in `site/update/version.json` differs) and the banner says **New version needs a fresh install** instead of installing something that would not work.
I will tell you whenever a change needs this.

## Under the hood

* Feed: `https://<owner>.github.io/<repo>/update/version.json` plus `bundle-<version>.zip` (only the newest is kept).
* Plugin: `@capgo/capacitor-updater` in manual mode (self-hosted, no Capgo account). Code: `src/services/liveUpdate.ts`, `src/components/UpdateBanner.tsx`.
* Version numbers are the GitHub run number (`1.0.<run>`), so newer builds always win.

## How a phone switches versions

The app downloads `bundle-<version>.zip` itself (through the web view), unpacks it into its private folder `live/<version>`, and on "Restart now" points the web view at that folder. The version becomes permanent only after it has run for a few seconds; a version that crashes before that is forgotten and the next start opens the one built into the APK. The status of the last check is shown on the More tab, under "Updates".
