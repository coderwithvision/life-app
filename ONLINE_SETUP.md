# Work from anywhere: no PC needed

## Why the app talks to "localhost:3000"

`npm run dev:phone` is **live-reload mode**: the app on your phone loads its screens from the dev server running on your PC.
That is great while we change things, but if the PC is off or on another Wi-Fi, the app has nothing to load.

Two separate things fix this. You can do them in this order, each one is useful on its own.

| Step | What it fixes | Needs PC? |
|---|---|---|
| **1. Standalone app** | The app carries its own screens and works anywhere | once, now |
| **2. Free scan service** | AI scans (RC, renewals, meals) work away from your PC | no |
| **3. Build in the cloud (GitHub)** | New versions are built online; you only download and install | no |

---

## Step 1. Standalone app on your phone (about 5 minutes, on your PC)

In the project folder:

```bat
npm run build:mobile
npm run mobile:patch
npm run open:android
```

In Android Studio press the green **Run** button with your phone connected.
`build:mobile` rewrites the Android project so it no longer points to your PC. After this, the app works with the PC off.
Your login and data are unchanged. (Only the AI scan buttons still need Step 2.)

Whenever you want live reload again, `npm run dev` + `npm run dev:phone` still work; run Step 1 again afterwards to go back to standalone.

---

## Step 2. AI scans without a card (free Cloudflare Worker)

The scan buttons (RC, renewal documents, product labels, meal photos) need a small online service. Google Cloud Run asks for a card,
so the same five scan endpoints now also exist as a **Cloudflare Worker** (folder `worker/`). It is free, needs no card, never sleeps,
and keeps no token in the app. Free AI allowance: about 10,000 "neurons" a day (dozens of scans), resets at 00:00 UTC.

Everything else in the app (tasks, money, renewals, vehicles, lists, reminders) never needs a server.
Until this is set up, scan buttons show a friendly message and you can still type everything in.

**One-time setup (about 10 minutes, all in the browser)**

1. Sign in at **dash.cloudflare.com**. Open **Workers & Pages** once (this creates your free `workers.dev` address if you do not have one).
2. Copy your **Account ID** (Workers & Pages, right-hand side).
3. **My Profile, API Tokens, Create Token**, use the template **"Edit Cloudflare Workers"**, create it, and copy the token (shown once).
   This is a *new* token only for deploying. If you ever pasted an older token anywhere (for example in a chat), delete it under API Tokens.
4. In your GitHub repository, **Settings, Secrets and variables, Actions, New repository secret**:
   - `CLOUDFLARE_API_TOKEN`: the token from step 3
   - `CLOUDFLARE_ACCOUNT_ID`: the Account ID from step 2
5. **Actions** tab, **Deploy scan service**, **Run workflow**. When it finishes, open the run: the summary shows your address, like `https://life-scan.yourname.workers.dev`.
   Open that address plus `/healthz` in a browser. It should say **ok**.
6. Set the repository **variable** `VITE_API_BASE_URL` to that address (no slash at the end), then run the **Android APK** workflow again (Step 3).

**One-time model licence.** The photo-reading model refuses to run until its Meta licence is accepted on your Cloudflare account.
If you already did this for the old server, skip it. Otherwise run this once on any computer (use a token made from the **"Workers AI"** template, then delete that token):

```bash
curl https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/run/@cf/meta/llama-3.2-11b-vision-instruct \
  -H "Authorization: Bearer YOUR_TOKEN" -d '{"prompt":"agree"}'
```
(Windows PowerShell: use `curl.exe`, and write the JSON as `"{\"prompt\":\"agree\"}"`.)
Until it is accepted, scans say "needs a one-time licence acceptance".

What to expect: small printed text is read less accurately than by Gemini, so glance at the scanned fields before saving. A back image makes a scan use two requests.
PDFs work only when they contain real text (for scanned PDFs, upload a photo). When the free allowance runs out the app says so; it never charges you.

The worker checks the same Firebase sign-in as the old server, only lets your phone apps call it, and limits each user to 20 requests a minute.

---

## Step 3. Build the Android app online (GitHub Actions, free)

After this, I can change the code and you get an installable APK from your phone's browser. No PC, no Android Studio.

**One-time setup (about 15 minutes, can be done from the PC once)**

1. Create a **private** repository on GitHub (e.g. `life-app`) and upload this project to it (GitHub Desktop, or `git init`, `git add .`, `git commit`, `git push`). Secrets such as `.env.mobile` and keystores are already ignored by `.gitignore`.
2. In claude.ai → Settings → connect **GitHub**, and give it access to that repository. Then I can push my changes to it directly.
3. Repository → **Settings → Secrets and variables → Actions**:
   - **Secret** `GOOGLE_SERVICES_JSON_B64`: your `android/app/google-services.json`, base64-encoded.
     Windows: `certutil -encode android\app\google-services.json gs.b64` then copy the text between the BEGIN/END lines (or `[Convert]::ToBase64String([IO.File]::ReadAllBytes("android\app\google-services.json"))` in PowerShell).
   - **Secret** `DEBUG_KEYSTORE_B64` (recommended): your existing `C:\Users\<you>\.android\debug.keystore`, base64-encoded the same way.
     This keeps the **same SHA-1** you already added in Firebase, so Google sign-in keeps working on cloud-built apps.
   - **Variable** `VITE_API_BASE_URL`: the address of your scan service from Step 2, for example `https://life-scan.yourname.workers.dev` (leave empty until then).
   - Optional variables for live ads later: `VITE_ADMOB_LIVE`, `VITE_ADMOB_BANNER_ANDROID`, `ADMOB_ANDROID_APP_ID` (see `ADS_GO_LIVE.md`).
4. **Actions** tab → **Android APK** → **Run workflow**. About 8 to 12 minutes later, open the run, download **life-debug-apk**, unzip it on your phone, and install `app-debug.apk`.

From then on every change pushed to `main` builds a new APK automatically.

**Store release later:** this workflow makes a debug build for testing. The signed Play Store bundle (AAB) is a second workflow we add when you are ready to publish (needs your upload keystore as a secret).

---

## Quick reference

- App shows a blank page or "can't connect" → it is still in live-reload mode. Do Step 1.
- AI scan says it can't reach the server → finish Step 2, set `VITE_API_BASE_URL`, then rebuild the app. If it says "needs a one-time licence acceptance", do the licence step in Step 2.
- Google sign-in fails on a cloud-built APK → add `DEBUG_KEYSTORE_B64` (Step 3), or add that build's SHA-1 in Firebase.

## Publish rules automatically (one-time, free)

`firestore.rules` is published to Firebase by the **Publish Firestore rules** workflow every time that file changes, so you never paste rules into the console.

1. Firebase console, **Project settings** (gear), **Service accounts**, **Generate new private key**, **Generate key**. A `.json` file downloads.
2. GitHub, your repo, **Settings**, **Secrets and variables**, **Actions**, **New repository secret**.
   Name: `FIREBASE_SERVICE_ACCOUNT`. Value: open the downloaded file in Notepad, select everything, paste. Save.
3. GitHub, **Actions**, **Publish Firestore rules**, **Run workflow**. Green means the rules are live.
4. Delete the downloaded `.json` file from your PC afterwards. It is a key to your project; never share or commit it.

If the key button is greyed out, an organisation policy blocks key creation. Tell me and I will use the manual paste instead.
