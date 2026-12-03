# Life — Android & iOS app

Your AI Studio app "Life", packaged as a store-ready Android and iOS app with [Capacitor](https://capacitorjs.com).
The whole React app is reused as-is, so the web/PWA version keeps working too.

**Try it on your own phone first → [`PERSONAL_TESTING.md`](./PERSONAL_TESTING.md)** (Android test install, and how your AI Studio data carries over).

**Then publish → [`PUBLISHING.md`](./PUBLISHING.md)** (step-by-step: backend, Firebase, Android, iOS, store forms).

## What was added to your original code

| Area | Change |
|---|---|
| Native shell | `capacitor.config.ts`, Capacitor packages, `npm run build:mobile`, app icons + splash in `assets/` |
| Sign-in | `src/lib/nativeAuth.ts`: native Google account picker (and Sign in with Apple on iOS). The web popup flow can't run inside an app. |
| Account deletion | `src/services/accountService.ts` + "Delete Account" in the ⋮ menu. Required by both stores. |
| Backend calls | `src/lib/api.ts`: `/api/*` calls go to `VITE_API_BASE_URL` and carry the user's login token |
| Backend security | `server.ts`: only signed-in users can call the Gemini endpoints (it was open to anyone), CORS for the app, per-user rate limit, `PORT` env |
| AI provider | `aiProvider.ts`: AI calls go to **Cloudflare Workers AI** by default (`AI_PROVIDER=cloudflare`); `AI_PROVIDER=gemini` switches back. Setup in `PUBLISHING.md` Part 2. |
| Categories | `src/components/CategoryImporter.tsx` + `src/utils/categoryImport.ts`: Task Importer → "Import categories only" adds task categories (tags) that have no tasks yet |
| File export | `src/lib/saveFile.ts`: CSV / Excel exports use the system share sheet in the app (browser downloads don't work in a WebView) |
| Layout | safe-area padding for notch / status bar / gesture bar (`index.css`, `index.html`) |
| Auto-delete | `src/utils/archiveRetention.ts` + `renewalsService.ts`: scans of **archived** renewals are removed 5 × the renewal cycle after archiving (text details stay). The current renewal's images are never touched. |
| Ads | `src/components/AdBanner.tsx`: one small adaptive banner (AdMob) at the bottom, app only, shown on every screen. **Test ads only** until you set live IDs. |
| Misc | PWA install button hidden in the app, PWA service worker disabled for the app build, new square icons |

## Quick commands

```bash
npm install
npm run lint                  # type-check (do this first)
npm run dev                   # web version + backend on http://localhost:3000

npm run build:web:mobile      # bundle for the app (reads .env.mobile)
npm run mobile:add:android    # one time
npm run mobile:add:ios        # one time, on a Mac
npm run mobile:patch          # re-apply manifest/plist edits (AdMob app IDs, permissions) to existing android/ios
npm run mobile:assets         # generate icons + splash for both platforms
npm run build:mobile          # after any code change: rebuild + sync into android/ios
npm run open:android          # opens Android Studio
npm run open:ios              # opens Xcode (Mac only)
```
