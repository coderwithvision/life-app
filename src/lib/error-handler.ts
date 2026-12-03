import { OperationType, FirestoreErrorInfo } from '../types';
import { auth } from '../firebase';

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errorMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));

  // If it's a permission denied error, it's likely an auth issue
  if (errorMessage.toLowerCase().includes('permission-denied') || 
      errorMessage.toLowerCase().includes('unauthenticated') ||
      errorMessage.toLowerCase().includes('insufficient permissions')) {
    window.dispatchEvent(new CustomEvent('app-auth-error', { detail: errInfo }));
  }

  throw new Error(JSON.stringify(errInfo));
}
