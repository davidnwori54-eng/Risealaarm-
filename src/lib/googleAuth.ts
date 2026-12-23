import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { isNativePlatform } from './runtimeConfig';

/**
 * Signs in with Google on both web and native Capacitor Android.
 * - Web: uses Firebase signInWithPopup (unchanged).
 * - Native Android: uses @capacitor-firebase/authentication to get a native Google ID token,
 *   then exchanges it with Firebase JS Auth so Firestore and /api/* Bearer tokens share one session.
 */
export async function signInWithGoogle(): Promise<void> {
  if (!isNativePlatform()) {
    await signInWithPopup(auth, googleProvider);
    return;
  }

  const result = await FirebaseAuthentication.signInWithGoogle({
    skipNativeAuth: true,
    scopes: ['email', 'profile'],
  });

  const idToken = result.credential?.idToken;
  if (!idToken) {
    throw new Error(
      'Google Sign-In did not return an ID token. Check that google-services.json and your Android SHA-1 fingerprint are added in Firebase Console.'
    );
  }

  const credential = GoogleAuthProvider.credential(idToken);
  await signInWithCredential(auth, credential);
}

export async function signOutEverywhere(): Promise<void> {
  if (isNativePlatform()) {
    try {
      await FirebaseAuthentication.signOut();
    } catch {
      // Ignore native sign-out errors and always clear Firebase JS session
    }
  }
  await signOut(auth);
}

export function formatAuthErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Sign-in could not be completed.';
  const lower = raw.toLowerCase();
  if (
    lower.includes('popup-closed-by-user') ||
    lower.includes('canceled') ||
    lower.includes('cancelled') ||
    lower.includes('12501')
  ) {
    return 'Sign-in was cancelled. Tap Continue with Google to try again.';
  }
  if (
    isNativePlatform() &&
    (lower.includes('developer_error') ||
      lower.includes('10:') ||
      lower.includes('status code: 10') ||
      lower.includes('no credential'))
  ) {
    return 'Google Sign-In is not linked to this Android build yet. Add your SHA-1 fingerprint and google-services.json in Firebase Console, then rebuild.';
  }
  return raw;
}
