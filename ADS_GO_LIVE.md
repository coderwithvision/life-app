# Switching from test ads to real ads

Test ads are on until you do every step below. Do them in order.

1. **AdMob account**: sign in at https://admob.google.com with your Google account, accept the terms, add payment/tax details when asked.
2. **Add the app** (Apps > Add app > Android). Choose "No" if the app is not on Google Play yet; you can link it after publishing. AdMob shows an **App ID** like `ca-app-pub-1234567890123456~1234567890`.
3. **Create a Banner ad unit** for the app (Ad units > Add ad unit > Banner). AdMob shows an **Ad unit ID** like `ca-app-pub-1234567890123456/1234567890`.
4. Put both in `.env.mobile` in the project folder:
   ```
   ADMOB_ANDROID_APP_ID=ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY
   VITE_ADMOB_LIVE=true
   VITE_ADMOB_BANNER_ANDROID=ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZZZZZ
   ```
5. Apply and rebuild: `npm run mobile:patch`, then `npm run build:web:mobile`, `npx cap sync android`, and build the release app bundle (see PUBLISHING.md).
6. **Never tap live ads on your own phone.** Google can ban the account for it. To test your own device while live, add your phone as a test device in AdMob (Settings > Test devices).
7. Ads usually start filling a few hours to a couple of days after the app is on Google Play and linked in AdMob; before that you may see blank space. This is normal.
8. Because the app shows ads, in Play Console > App content declare "Contains ads" and complete the Data safety form (advertising ID). Keep the privacy policy link current.

Note: keep `VITE_ADMOB_LIVE` out of `.env.local` (used by `npm run dev:phone`) so your own testing stays on test ads. Put the live values only in `.env.mobile`, which is read when you build the release app.
