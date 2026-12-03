import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  GoogleAuthProvider,
  OAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type UserCredential,
} from 'firebase/auth';
import { auth } from '../firebase';
import { isNativeApp } from './platform';

/**
 * Google sign-in that works in the browser (popup) and inside the Android/iOS app
 * (native Google account picker). In the app the native plugin returns Google's ID token and we
 * hand it to the Firebase JS SDK, so the rest of the app (Firestore, auth state) is unchanged.
 * Requires `skipNativeAuth: true` in capacitor.config.ts.
 */
export async function signInWithGoogleAnywhere(): Promise<UserCredential> {
  if (!isNativeApp()) {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return signInWithPopup(auth, provider);
  }
  const result = await FirebaseAuthentication.signInWithGoogle();
  const credential = GoogleAuthProvider.credential(
    result.credential?.idToken ?? null,
    result.credential?.accessToken ?? null,
  );
  return signInWithCredential(auth, credential);
}

/** Sign in with Apple (native sheet). Needed for the iOS App Store because Google sign-in is offered. */
export async function signInWithAppleNative(): Promise<UserCredential> {
  const result = await FirebaseAuthentication.signInWithApple();
  const provider = new OAuthProvider('apple.com');
  const credential = provider.credential({
    idToken: result.credential?.idToken,
    rawNonce: result.credential?.nonce,
  });
  return signInWithCredential(auth, credential);
}

/** Signs out of both the Firebase JS SDK and (in the app) the native layer. */
export async function appSignOut(): Promise<void> {
  if (isNativeApp()) {
    try {
      await FirebaseAuthentication.signOut();
    } catch (err) {
      console.warn('Native sign-out failed (continuing):', err);
    }
  }
  await signOut(auth);
}

/**
 * Asks the user to sign in again with the provider they used originally.
 * Firebase requires a recent login before deleting an account.
 */
export async function reauthenticateCurrentUser(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No signed-in user');
  const providerId = user.providerData[0]?.providerId ?? 'google.com';

  if (!isNativeApp()) {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
    return;
  }
  if (providerId === 'apple.com') {
    const result = await FirebaseAuthentication.signInWithApple();
    const credential = new OAuthProvider('apple.com').credential({
      idToken: result.credential?.idToken,
      rawNonce: result.credential?.nonce,
    });
    await reauthenticateWithCredential(user, credential);
    return;
  }
  const result = await FirebaseAuthentication.signInWithGoogle();
  const credential = GoogleAuthProvider.credential(
    result.credential?.idToken ?? null,
    result.credential?.accessToken ?? null,
  );
  await reauthenticateWithCredential(user, credential);
}
