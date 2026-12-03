#!/usr/bin/env node
/**
 * Post-`cap add` tweaks for the generated native projects. Safe to re-run (idempotent).
 *   node scripts/patch-native.mjs            -> patches whichever of android/ios exist
 *   node scripts/patch-native.mjs android
 *   node scripts/patch-native.mjs ios
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

// AdMob *app* IDs (not the banner unit IDs). Defaults are Google's public TEST app IDs, so ads are test-only
// until you put your own in .env.mobile (ADMOB_ANDROID_APP_ID / ADMOB_IOS_APP_ID) and re-run this script.
function readEnvMobile() {
  const out = {};
  const file = path.join(root, '.env.mobile');
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}
const envMobile = readEnvMobile();
const ADMOB_ANDROID_APP_ID = process.env.ADMOB_ANDROID_APP_ID || envMobile.ADMOB_ANDROID_APP_ID || 'ca-app-pub-3940256099942544~3347511713';
const ADMOB_IOS_APP_ID = process.env.ADMOB_IOS_APP_ID || envMobile.ADMOB_IOS_APP_ID || 'ca-app-pub-3940256099942544~1458002511';
const only = process.argv[2];
const log = (m) => console.log(`[patch-native] ${m}`);
const warn = (m) => console.warn(`[patch-native] ⚠️  ${m}`);

function patchAndroid() {
  const dir = path.join(root, 'android');
  if (!fs.existsSync(dir)) return log('android/ not found, skipping');

  // 1) Don't let Android Auto Backup copy the WebView's storage (documents, session) to Google Drive.
  const manifest = path.join(dir, 'app/src/main/AndroidManifest.xml');
  if (fs.existsSync(manifest)) {
    let xml = fs.readFileSync(manifest, 'utf8');
    if (xml.includes('android:allowBackup="true"')) {
      xml = xml.replace('android:allowBackup="true"', 'android:allowBackup="false"');
      fs.writeFileSync(manifest, xml);
      log('AndroidManifest.xml: allowBackup=false');
    }

    // AdMob needs its app ID in the manifest or the app crashes at start-up.
    xml = fs.readFileSync(manifest, 'utf8');
    const metaRe = /(<meta-data\s+android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"\s+android:value=")[^"]*(")/;
    if (metaRe.test(xml)) {
      xml = xml.replace(metaRe, `$1${ADMOB_ANDROID_APP_ID}$2`);
    } else {
      xml = xml.replace('</application>', `    <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="${ADMOB_ANDROID_APP_ID}"/>\n    </application>`);
    }
    // Reminders: Android 13+ needs the notification permission declared.
    if (!xml.includes('android.permission.POST_NOTIFICATIONS')) {
      xml = xml.replace('<application', '<uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>\n    <application');
    }
    fs.writeFileSync(manifest, xml);
    log(`AndroidManifest.xml: AdMob app ID ${ADMOB_ANDROID_APP_ID.includes('3940256099942544') ? '(Google TEST id)' : '(yours)'}`);
  } else warn('AndroidManifest.xml not found');

  // 2) Native Google sign-in needs google-services.json from the Firebase console.
  if (!fs.existsSync(path.join(dir, 'app/google-services.json'))) {
    warn('android/app/google-services.json is missing. Download it from Firebase console > Project settings > Your apps > Android, and put it in android/app/. Google sign-in will not work without it.');
  }
}

function patchIos() {
  const appDir = path.join(root, 'ios/App/App');
  if (!fs.existsSync(appDir)) return log('ios/ not found, skipping');

  const plistPath = path.join(appDir, 'Info.plist');
  if (!fs.existsSync(plistPath)) return warn('Info.plist not found');
  let plist = fs.readFileSync(plistPath, 'utf8');
  let changed = false;

  const addKey = (key, valueXml) => {
    if (plist.includes(`<key>${key}</key>`)) return;
    plist = plist.replace(/<\/dict>\s*<\/plist>\s*$/, `\t<key>${key}</key>\n\t${valueXml}\n</dict>\n</plist>\n`);
    changed = true;
    log(`Info.plist: added ${key}`);
  };

  // The app lets users attach photos / scan documents with the camera via <input type="file">.
  addKey('NSCameraUsageDescription', '<string>Life uses the camera so you can scan cards, documents and labels.</string>');
  addKey('NSPhotoLibraryUsageDescription', '<string>Life lets you pick photos and files to attach to your documents.</string>');
  // The app only uses standard HTTPS encryption -> exempt, avoids the export-compliance question on every upload.
  addKey('ITSAppUsesNonExemptEncryption', '<false/>');

  // AdMob: app ID + the text of the iOS "allow tracking?" prompt.
  const gadRe = /(<key>GADApplicationIdentifier<\/key>\s*<string>)[^<]*(<\/string>)/;
  if (gadRe.test(plist)) {
    const updated = plist.replace(gadRe, `$1${ADMOB_IOS_APP_ID}$2`);
    if (updated !== plist) { plist = updated; changed = true; }
  } else {
    addKey('GADApplicationIdentifier', `<string>${ADMOB_IOS_APP_ID}</string>`);
  }
  addKey('NSUserTrackingUsageDescription', '<string>Your data stays private. This lets Google show you ads that are more relevant to you.</string>');

  // Google sign-in: register the REVERSED_CLIENT_ID URL scheme from GoogleService-Info.plist.
  const gsi = path.join(appDir, 'GoogleService-Info.plist');
  if (fs.existsSync(gsi)) {
    const m = fs.readFileSync(gsi, 'utf8').match(/<key>REVERSED_CLIENT_ID<\/key>\s*<string>([^<]+)<\/string>/);
    if (m && !plist.includes(m[1])) {
      addKey('CFBundleURLTypes', `<array>\n\t\t<dict>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>${m[1]}</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>`);
    } else if (!m) warn('REVERSED_CLIENT_ID not found in GoogleService-Info.plist');
  } else {
    warn('ios/App/App/GoogleService-Info.plist is missing. Download it from Firebase console > Project settings > Your apps > iOS, add it to the Xcode project, then run: npm run mobile:patch');
  }

  if (changed) fs.writeFileSync(plistPath, plist);
  log('Reminder: in Xcode add the "Sign in with Apple" capability (Signing & Capabilities).');
}

if (!only || only === 'android') patchAndroid();
if (!only || only === 'ios') patchIos();
