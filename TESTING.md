# Quick testing (no keys, no installs)

## 1. On your PC (fastest, use this 90% of the time)

```powershell
npm run dev
```

Open http://localhost:3000 and sign in with the same Google account (your real data appears). Press **F12**, then **Ctrl+Shift+M** for a phone-sized view.
Every saved file refreshes the page by itself within a second.

Self-check without opening anything (lint + logic tests, ~10 seconds):

```powershell
npm run check
```

What the PC cannot show: ads, reminders/notifications, the share sheet and native Google sign-in. Test those on the phone (step 2).

## 2. On your Android phone with live reload (install once, then edits appear instantly)

One-time: USB debugging on, phone and PC on the same Wi-Fi, and an `android` folder in this project
(`npm run build:mobile` then `npm run mobile:add:android`, or copy your existing `android` folder in).
Put the new `google-services.json` back into `android\app` if you create a new android folder.

Then, with two terminals in this folder:

```powershell
# Terminal A
npm run dev
# Terminal B
npm run dev:phone
```

The app opens on the phone and shows your PC's dev version. Edit a file, save, and the phone updates.
Ctrl+C in terminal B stops it; the normal (offline) app returns the next time you install a build.

Troubleshooting
- "dev server is not running": start Terminal A first and wait for `Server running`.
- Phone shows a blank/white page: PC firewall. Allow Node.js on private networks when Windows asks, or run PowerShell as admin once: `netsh advfirewall firewall add rule name="Life dev" dir=in action=allow protocol=TCP localport=3000`.
- Wrong Wi-Fi address picked: `$env:DEV_HOST="192.168.x.x"` then run `npm run dev:phone` again.
- Changes not showing on desktop: hard refresh once (Ctrl+Shift+R); old service workers are cleared automatically.
