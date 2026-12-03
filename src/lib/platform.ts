import { Capacitor } from '@capacitor/core';

/** True when running inside the Android/iOS app (not in a normal browser or PWA). */
export const isNativeApp = (): boolean => Capacitor.isNativePlatform();

/** 'ios' | 'android' | 'web' */
export const getPlatform = (): string => Capacitor.getPlatform();

export const isIOSApp = (): boolean => getPlatform() === 'ios';
