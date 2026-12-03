import { useEffect } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import {
  AdMob,
  AdmobConsentStatus,
  BannerAdPluginEvents,
  BannerAdPosition,
  BannerAdSize,
} from '@capacitor-community/admob';
import { getPlatform, isNativeApp } from '../lib/platform';

/**
 * One small adaptive banner at the very bottom of the screen, Android + iOS app only.
 * The app's tab ribbon sits directly above it (App.tsx raises the ribbon by --ad-banner-height) and the page content shrinks to fit.
 *
 * SAFE BY DEFAULT: until you set VITE_ADMOB_LIVE=true (plus your real ad unit IDs) this only ever shows
 * Google's TEST ads. Never tap live ads on your own devices: AdMob can ban the account for invalid clicks.
 *
 * Env (in .env.mobile):
 *   VITE_ADMOB_LIVE=true
 *   VITE_ADMOB_BANNER_ANDROID=ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYYYYYY
 *   VITE_ADMOB_BANNER_IOS=ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZZZZZ
 */
const TEST_BANNER_ID: Record<string, string> = {
  android: 'ca-app-pub-3940256099942544/6300978111', // Google's public test unit
  ios: 'ca-app-pub-3940256099942544/2934735716', // Google's public test unit
};

const LIVE = import.meta.env.VITE_ADMOB_LIVE === 'true';

function bannerUnitId(): string | null {
  const platform = getPlatform();
  if (!LIVE) return TEST_BANNER_ID[platform] ?? null;
  const id =
    platform === 'ios'
      ? (import.meta.env.VITE_ADMOB_BANNER_IOS as string | undefined)
      : (import.meta.env.VITE_ADMOB_BANNER_ANDROID as string | undefined);
  return id || null;
}

let initPromise: Promise<boolean> | null = null;

/** Initialise AdMob once, after asking for the consent/tracking permissions the stores and laws require. */
function initAds(): Promise<boolean> {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        await AdMob.initialize();

        // iOS: App Tracking Transparency prompt (needs NSUserTrackingUsageDescription, added by patch-native).
        if (getPlatform() === 'ios') {
          const tracking = await AdMob.trackingAuthorizationStatus();
          if (tracking.status === 'notDetermined') {
            await (AdMob as any).requestTrackingAuthorization?.();
          }
        }

        // EEA/UK (GDPR) consent form, shown only when required.
        let info: any = await AdMob.requestConsentInfo();
        if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) {
          info = await AdMob.showConsentForm();
        }
        return info.canRequestAds !== false;
      } catch (err) {
        console.warn('Ads disabled (initialisation failed):', err);
        return false;
      }
    })();
  }
  return initPromise;
}

const setBannerHeight = (px: number) => {
  const root = document.documentElement;
  root.style.setProperty('--ad-banner-height', `${px}px`);
  // While a banner is showing it covers the bottom safe area itself, so the ribbon drops its own bottom padding.
  root.classList.toggle('ad-on', px > 0);
};

/**
 * Full-width adaptive banner. Its exact height depends on the screen width (about 50-65 px on phones), so we
 * reserve this much room immediately and refine it when the plugin reports the real size.
 */
const BANNER_HEIGHT = 60;

export const AdBanner = ({ hidden = false }: { hidden?: boolean }) => {
  useEffect(() => {
    if (!isNativeApp() || hidden) return;
    const adId = bannerUnitId();
    if (!adId) return;

    let cancelled = false;
    const listeners: PluginListenerHandle[] = [];

    (async () => {
      if (!(await initAds()) || cancelled) return;

      // If the plugin reports a real size use it (convert if it is in device pixels); otherwise keep 50.
      listeners.push(
        await AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
          let h = Number(size?.height) || 0;
          if (h > 120) h = Math.round(h / (window.devicePixelRatio || 1));
          if (h >= 30 && h <= 120) setBannerHeight(h);
        })
      );
      // No ad available: give the space back instead of leaving a blank strip.
      listeners.push(await AdMob.addListener(BannerAdPluginEvents.FailedToLoad, () => setBannerHeight(0)));

      // Reserve the space first so the tab ribbon is already lifted when the ad appears
      // (the plugin's promise can resolve late or not at all on some phones).
      setBannerHeight(BANNER_HEIGHT);
      await AdMob.showBanner({
        adId,
        adSize: BannerAdSize.ADAPTIVE_BANNER, // full width, at the very bottom of the screen
        position: BannerAdPosition.BOTTOM_CENTER,
        margin: 0,
        isTesting: !LIVE,
      });
    })().catch((err) => {
      console.warn('Could not show banner ad:', err);
      setBannerHeight(0);
    });

    return () => {
      cancelled = true;
      listeners.forEach((l) => l.remove());
      AdMob.removeBanner().catch(() => {});
      setBannerHeight(0);
    };
  }, [hidden]);

  return null;
};
