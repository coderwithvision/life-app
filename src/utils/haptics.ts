/** Small taps on the phone for key actions. Silent no-op on the web / if the plugin is unavailable. */
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

const native = () => Capacitor.isNativePlatform();

export const tap = () => { if (native()) Haptics.impact({ style: ImpactStyle.Light }).catch(() => {}); };
export const thud = () => { if (native()) Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {}); };
export const success = () => { if (native()) Haptics.notification({ type: NotificationType.Success }).catch(() => {}); };
export const warn = () => { if (native()) Haptics.notification({ type: NotificationType.Warning }).catch(() => {}); };
