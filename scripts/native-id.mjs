/**
 * A short fingerprint of everything that lives in the native part of the app (plugins, native settings, ad ids).
 * A live update (new web code only) may be installed on an app only if the fingerprints match; if they differ,
 * a new APK has to be installed once. Used by vite.config.ts, which writes it into the build and into the app.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function nativeId(root = process.cwd(), env = {}) {
  const h = crypto.createHash('sha1');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const names = Object.keys(deps).filter((n) => n.startsWith('@capacitor') || n.startsWith('@capgo') || n === 'capacitor-assets').sort();
  // Only the plugin names matter: a patch update of a plugin does not change what the shell can do.
  h.update(names.join(','));
  for (const f of ['capacitor.config.ts', 'scripts/patch-native.mjs']) {
    const p = path.join(root, f);
    if (fs.existsSync(p)) h.update(fs.readFileSync(p));
  }
  h.update(String(env.ADMOB_ANDROID_APP_ID || '') + '|' + String(env.ADMOB_IOS_APP_ID || ''));
  return h.digest('hex').slice(0, 10);
}
