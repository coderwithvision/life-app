# Publishing "Life" to Google Play and the App Store

Do the parts in order. Each part says where to do it.

> **Honest status:** the code changes are written and every edited file was checked for syntax, but this
> project was prepared in a sandbox that could not install npm packages, so it has **not been built or run yet**.
> Part 1 is therefore "run it and fix anything that shows up". Expect to spend a little time there.

---

## 0. Decide these first (they are permanent)

| Decision | Where | Notes |
|---|---|---|
| **App ID** (`appId`) | `capacitor.config.ts` | Currently `com.lifeos.app`. Use a reverse-domain you own or are happy with forever. Changing it after the store listing exists is not possible. Change it **before** Part 3. |
| **App name** | `capacitor.config.ts` (`appName`) | Currently "Life". |
| **Accounts** | | Google Play Console (one-time fee). Apple Developer Program (yearly fee). Both need identity verification, which can take days. Start now. |
| **Mac for iOS** | | iOS builds need Xcode 26+ on a Mac. You are on Windows, so borrow a Mac, rent a cloud Mac, or use a cloud build service (Codemagic, GitHub Actions macOS runners). Android can be done entirely on your Windows PC. |

---

## 1. Run it locally

Needs Node 22+ and (for Android) Android Studio "Otter" (2025.2.1) or newer.

```bash
npm install
npm run lint      # type-check; fix anything it reports
npm run dev       # web version at http://localhost:3000 (needs the Cloudflare values in .env.local)
```

If `npm install` complains about a version, the fallback is `npm i <package>@latest-8` for the Capacitor plugins
(`@capacitor/share`, `@capacitor/filesystem`, `@capacitor-firebase/authentication`), or `@latest` for `vite-plugin-pwa`.

---

## 2. Deploy the backend (needed by the app)

The app has no server on the phone. Your AI features (scan card, scan RC, scan label, meal nutrition) call `server.ts`,
so it must be online, with your Cloudflare token kept on the server.

### Cloudflare AI setup (one time, about 10 minutes)

The server now uses **Cloudflare Workers AI** (free allowance of about 10,000 "neurons" a day, resets 00:00 UTC; Cloudflare says it does not train on your data). Gemini is still available as a switch (`AI_PROVIDER=gemini`).

1. Create a free account at dash.cloudflare.com. Copy your **Account ID** (Workers & Pages → Overview, right-hand side).
2. **My Profile → API Tokens → Create Token → "Workers AI" template** → create, and copy the token (shown once).
3. **Accept Meta's licence once** (the vision model refuses to run until you do). Run this in a terminal, with your own values:
   ```bash
   curl https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/run/@cf/meta/llama-3.2-11b-vision-instruct \
     -H "Authorization: Bearer YOUR_TOKEN" -d '{"prompt":"agree"}'
   ```
   (On Windows PowerShell use `curl.exe` instead of `curl`, and put the JSON in double quotes with the inner quotes escaped.)
4. Put `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in `.env.local` for local testing and in the Cloud Run env vars (below).

What to expect: accuracy on small printed card/ID text is lower than Gemini's, so **always glance at the scanned fields before saving**. If you use a back image too, the scan makes two requests. PDFs work only when they contain real text (scanned PDFs: upload a photo instead). When the free daily allowance runs out the app shows a friendly message; it never charges you on the free plan.

The copy of the backend that AI Studio hosts is the **old** code (open to anyone, no CORS for apps). Deploy this version instead.
Google Cloud Run example (project `gen-lang-client-0779752437` is already yours):

```bash
gcloud run deploy life-api --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars AI_PROVIDER=cloudflare,CLOUDFLARE_ACCOUNT_ID=YOUR_ID,CLOUDFLARE_API_TOKEN=YOUR_TOKEN
```

`--allow-unauthenticated` is intended: the server itself rejects any call without a valid Life login token.
Prefer Secret Manager for the key once it works. Check `https://YOUR-URL/healthz` returns `ok`.

Then create `.env.mobile` from `.env.mobile.example` and put that URL in `VITE_API_BASE_URL`.

---

## 3. Firebase setup (Google sign-in in the app)

Open the Firebase console for project **gen-lang-client-0779752437** (AI Studio created it; if it doesn't appear under your account, stop and tell me).

1. **Authentication → Sign-in method:** Google must be enabled (it is). For iOS also enable **Apple**.
2. **Project settings → Your apps → Add app → Android.** Package name = your `appId`. Add your **SHA-1 and SHA-256**:
   - debug: in the `android` folder run `.\gradlew signingReport` (Windows) or `./gradlew signingReport` (Mac/Linux), after Part 4 step 2
   - release: add the **Play App Signing** SHA-1/SHA-256 too (Play Console → your app → Setup → App signing). **If you skip this, Google sign-in works in your test builds and fails for everyone who installs from the Play Store.**
   - Download `google-services.json` → put it in `android/app/`.
3. **Add app → iOS.** Bundle ID = your `appId`. Download `GoogleService-Info.plist` (used in Part 5).
4. `firestore.rules` is unchanged, so your existing data and rules keep working. Same login, same data as the web version.

---

## 4. Android

On your PC:

1. `npm run build:web:mobile`
2. `npm run mobile:add:android` (creates `android/`; also turns off Android auto-backup so your documents don't get copied to Google Drive)
3. Put `google-services.json` in `android/app/` (Part 3.2)
4. `npm run mobile:assets` (icons + splash), then `npm run build:mobile`
5. `npm run open:android`, run on a phone/emulator, and **test everything** (checklist at the bottom)
6. Android Studio → **Build → Generate Signed App Bundle** → Android App Bundle → create an upload keystore.
   **Back up the keystore and its passwords somewhere safe.** Losing it makes updates painful.
7. Play Console → Create app → upload the `.aab` to **Internal testing** first.
   Play requires apps to target Android 16 (API 36) for new apps from 31 Aug 2026; Capacitor 8 does this by default.
8. Before production, Google may require a **closed test** with a minimum number of testers for new personal developer accounts. The Console will tell you the current rule.

Raise `versionCode` in `android/app/build.gradle` for every upload.

---

## 5. iOS (on a Mac)

Apple requires uploads to be built with Xcode 26+ (iOS 26 SDK).

1. Copy this folder to the Mac, then `npm install && npm run build:web:mobile && npm run mobile:add:ios`
2. Add `GoogleService-Info.plist` to `ios/App/App/` **inside Xcode** (drag in, tick "Copy items" and the App target), then `npm run mobile:patch`.
   That adds camera/photo permission texts, the export-compliance flag and the Google sign-in URL scheme.
3. `npm run mobile:assets`, `npm run build:mobile`, `npm run open:ios`
4. In Xcode: select the **App** target → Signing & Capabilities → choose your Team → **+ Capability → Sign in with Apple**.
   Apple requires an equivalent sign-in option whenever Google sign-in is offered, which is why the iOS login screen shows both.
5. Test on a real iPhone, then **Product → Archive → Distribute App → App Store Connect → TestFlight**, then submit for review.
6. Follow the Capacitor Firebase Authentication plugin's iOS setup notes if sign-in reports a missing Firebase configuration.

---

## 6. Store listing and compliance

Both stores will ask for these. The app handles sensitive data, so be accurate.

- **Privacy policy URL** (required by both). Start from `PRIVACY_POLICY_TEMPLATE.md`, fill the blanks, host it on any public page.
- **What the app collects** (use for Google's Data safety form and Apple's Privacy Nutrition Label): name, email, Google/Apple account ID;
  photos and PDFs you upload; card / ID / licence / insurance details you scan; vehicle details; meals and nutrition data;
  tasks, goals, transactions, lists. Images you scan are sent to Cloudflare Workers AI through your backend (and to Google AdMob only as the ad SDK's own advertising ID data).
- **Account deletion:** the app has it (⋮ menu → Delete Account). Google Play also asks for a **web page or email** where people can request deletion without installing the app; put one in the Data safety form.
- **Content rating** questionnaire (both stores), **screenshots** (phone sizes), short + long description, support email.
- **Apple review notes:** give the reviewer a way in. Sign in with Google needs a Google account; add a demo Google account in the review notes, or they may reject for "can't log in".

---

### Ads (AdMob) — before you go live

The app ships with Google's **test** ads only; nobody earns anything from them. To go live:

1. Create an AdMob account (admob.google.com), add the Android and iOS apps, create one **Banner** ad unit for each.
2. In `.env.mobile` set `VITE_ADMOB_LIVE=true`, `VITE_ADMOB_BANNER_ANDROID`, `VITE_ADMOB_BANNER_IOS`, `ADMOB_ANDROID_APP_ID`, `ADMOB_IOS_APP_ID`.
3. `npm run mobile:patch` (writes the app IDs into the manifest / Info.plist), then `npm run build:mobile`.
4. **Consent:** the app asks EU/UK users via Google's consent form (UMP) and iPhone users via Apple's tracking prompt. In AdMob → Privacy & messaging, create the GDPR message or the form won't appear.
5. **Store forms:** Google Play Data safety → declare *Advertising ID* and *device or other IDs* as collected for advertising; tick "Contains ads". App Store Privacy Nutrition Label → declare *Identifiers* and *Usage data* used for third-party advertising; ATT is already wired.
6. **Never tap your own live ads** (can get the AdMob account banned). Test with test ads, or register your phone as a test device in AdMob.
7. Be realistic: a small banner in a personal-tools app with a modest audience typically earns very little. Treat it as coffee money until usage grows.

The banner is hidden on Renewals and Vault, where the screens carry sensitive card/ID images. Change that in `src/App.tsx` (`<AdBanner hidden=…>`).

### Auto-delete of old scans

Archived renewal scans (front/back images, PDFs) are deleted **5 × the renewal cycle** after archiving: monthly → 5 months, yearly → 5 years, a 5-year licence → 25 years. If a cycle can't be worked out, 365 days is used. Edit `RETENTION_MULTIPLIER` in `src/utils/archiveRetention.ts` to change it, and consider adding a cap (e.g. 3 years) for long cycles. The cleanup runs on the user's device when the Renewals list loads, so it needs the app to be opened.

---

## 7. Known gaps and risks (please read)

1. **Not built here.** Run `npm run lint` and a real-device test before trusting anything.
2. **Look and layout on a real device.** Safe-area padding (notch, status bar, gesture bar) and status-bar icon colour (`SystemBars.style` in `capacitor.config.ts`) were set from documentation, not seen on a screen. Check the header and bottom navigation on one Android and one iPhone.
3. **Apple "Sign in with Apple" deletion:** Apple wants the Apple login token revoked when an Apple-signed-in user deletes their account. The app deletes the Firebase account and all data, but does **not** yet revoke the Apple token. Add that before the iOS release, or Apple may flag it.
4. **Apple guideline 4.2 (minimum functionality).** Apps that are only a website in a wrapper get rejected. Yours is feature-rich and uses native sign-in and file sharing, which helps. Native **reminder notifications for renewals and expiry dates** would be the most natural next addition and would strengthen the review.
5. **Sensitive data.** Scanned cards/IDs are stored as images inside Firestore documents (protected by your rules and the user's login, not end-to-end encrypted). Say so honestly in the privacy policy, and consider asking users not to store full card numbers/CVV.
6. **AI model names** are read from `CF_VISION_MODEL` / `CF_TEXT_MODEL` (or `GEMINI_MODEL`); if a model is retired, change the env var, no code change. Stronger Cloudflare vision models exist (for example Llama 4 Scout) but use the free allowance faster.
7. **Back button on Android** closes the app because the app is a single screen. Fine for launch; can be improved later.

---

## Pre-release test checklist

Sign in with Google (and Apple on iPhone) → sign out → sign in again → add/edit a task → scan a card with the camera and from the gallery →
scan a vehicle RC → meal nutrition → export CSV/Excel (share sheet opens) → airplane mode (offline banner, data returns when back online) →
rotate/resize → **Delete Account** with a throw-away account (then look in the Firestore console and confirm nothing with that user ID is left, and that signing in again starts empty).
