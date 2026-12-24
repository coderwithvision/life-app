import { isNativeApp } from '../lib/platform';
import { handleNativeBack, setNativeBack } from './backStack';

/**
 * In the phone app, take the Back button over from the web view: the first press closes the open sheet / screen (see backStack.ts),
 * and with nothing open, Back leaves the app. If the plugin is missing for any reason, the history-based Back is used as before.
 */
export async function installNativeBack(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const { App } = await import('@capacitor/app');
    await App.addListener('backButton', () => {
      if (!handleNativeBack()) void App.exitApp();
    });
    setNativeBack(true);
  } catch (e) {
    console.warn('Back button plugin not available, using the web view history instead:', e);
    setNativeBack(false);
  }
}
