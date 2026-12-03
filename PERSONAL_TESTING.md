# Try the app on your own phone first (before publishing)

Current plan: **Android first**. iPhone comes later (see the end).

## A. Your AI Studio data: nothing to move

Your AI Studio app and these mobile apps use the **same Firebase project** (`gen-lang-client-0779752437`) and the **same Firestore
database** (`ai-studio-3e01f7fb-…`). Your tasks, renewals, vehicles, meals, inventory etc. live there, tied to your Google account,
not to a device. So: **sign in with the same Google account you use in the AI Studio app, and everything appears**, in the draft
build, the published build, on Android and on iPhone, and still in the web version.

Things to know:

- **Use the same Google account you signed into the Life app with** (not necessarily the one you use for AI Studio itself).
  A different account is a different, empty profile.
- **iPhone: sign in with *Google*, not *Apple*.** "Sign in with Apple" creates a separate account with its own empty data.
  Apple's button is there only because the App Store requires it.
- **Custom category names that no record uses yet** are saved only in the browser/phone (localStorage). Categories used by existing
  records come back automatically; unused custom ones you'd re-add in a few seconds.
- Offline and AI-scan counters are per device and rebuild themselves.

## B. Android: install a test ("debug") build on your phone

You need: this project on your PC, Node 22+, Android Studio (Otter 2025.2.1 or newer), and your Android phone.
The first test does **not** need the backend: login, your data, tasks, vehicles, etc. all work.
Only the Gemini scanning features (card / RC / label scan, meal nutrition) need the backend from `PUBLISHING.md` Part 2.

### 1. One-time Firebase step (about 10 minutes)

1. Open <https://console.firebase.google.com> → project **gen-lang-client-0779752437** → ⚙ Project settings → *Your apps* → **Add app → Android**.
2. Package name: `com.lifeos.app`. Nickname: Life. Click Register. (You can skip the SHA box for now.)
3. Download **`google-services.json`** and keep it handy.

### 2. Build the project

In a terminal inside the project folder:

```bash
npm install
npm run lint                  # should finish with no errors; send me the output if it doesn't
npm run build:web:mobile
npm run mobile:add:android
```

Copy `google-services.json` into `android/app/`. Then:

```bash
npm run mobile:assets         # icons + splash
npm run build:mobile
```

> **Update (ads + auto-delete):** after unzipping the new version over your old folder run `npm install`, `npm run build:mobile`, `npm run mobile:patch` (adds the test-ad app ID to the Android project; **without it the app crashes at launch**), then Run in Android Studio.

### 3. Add your debug fingerprint (this is what makes Google sign-in work)

In the `android` folder run `.\gradlew signingReport` (Windows). Under **Variant: debug**, copy the **SHA-1** and **SHA-256**.
Firebase console → Project settings → your Android app → **Add fingerprint** (both). Then **download `google-services.json` again**,
replace the one in `android/app/`, and run `npm run build:mobile` once more.

### 4. Put it on your phone

**Phone setup (once):** Settings → About phone → tap *Build number* 7 times → Settings → Developer options → turn on **USB debugging**.

**Option 1: cable (easiest).** `npm run open:android` → in Android Studio pick your phone at the top → press ▶ Run.
The app installs and opens.

**Option 2: an APK file, no cable.** Android Studio → **Build → Build Bundle(s)/APK(s) → Build APK(s)**. The file is
`android/app/build/outputs/apk/debug/app-debug.apk`. Send it to the phone (Google Drive, USB, email to yourself), open it,
and allow "Install unknown apps" when asked. The same debug fingerprint from step 3 covers this.

### 5. What to check

- Sign in with Google → your AI Studio data should be there.
- Header and bottom navigation aren't hidden behind the status bar or gesture bar (tell me with a screenshot if they are).
- Add / edit / delete a task → check it also shows in the AI Studio app or web version.
- Export a CSV / Excel file → the share sheet opens.
- Once the backend is deployed (Cloudflare AI setup is in `PUBLISHING.md` Part 2) and `.env.mobile` filled in: scan a card, scan an RC, meal nutrition. Check every scanned field before saving.
- Tasks → importer (⋮ menu → import) → **+ Import categories only**: paste a few names (one per line), check the preview, add them, and confirm they show up as categories even with no tasks.
- A small "Test Ad" banner appears at the bottom (not on Renewals/Vault) and doesn't cover the bottom navigation or the + button. Tell me if it overlaps.
- Airplane mode on and off.
- **Don't test "Delete Account" with your real account.** It deletes all your data permanently.

Debug builds are for you only. For friends/family or the real store listing, use the signed release build in `PUBLISHING.md` Part 4.

## C. iPhone: later

When you're ready you'll need a Mac (borrowed, rented, or a cloud build service), Xcode 26, and an Apple Developer account
(needed for TestFlight). A free Apple ID can install on your own iPhone from Xcode, but the app stops opening after 7 days.
`PUBLISHING.md` Part 5 has the steps, and I can add a cloud-build setup then.
