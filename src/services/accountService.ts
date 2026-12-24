import { collection, doc, limit, query, where } from 'firebase/firestore';
import { deleteDoc, getDocs, writeBatch } from './firestoreMeter';
import { deleteUser } from 'firebase/auth';
import { auth, db } from '../firebase';
import { reauthenticateCurrentUser } from '../lib/nativeAuth';
import { clearUserSession } from '../utils/authSession';

/** Top-level collections whose documents carry a `userId` field. */
const COLLECTIONS_BY_USER_ID_FIELD = [
  'goals', 'projects', 'routines', 'tasks', 'transactions', 'tags', 'lists', 'renewals', 'meals',
  'inventoryItems', 'inventoryUsers', 'batteryDevices', 'batteryReplacements', 'vehicles',
  'vehicleServiceLogs', 'vehicleFuelLogs',
  'vehicle_tyre_logs', 'vehicle_pollution_logs', 'vehicle_accessory_logs', 'vehicle_parking_logs',
  'vehicle_insurance_logs', 'vehicle_roadside_logs', 'vehicle_service_logs', 'vehicle_bodyshop_logs',
  'vehicle_fuel_logs', 'vehicle_records', 'mindmaps', 'med_people', 'med_meds', 'med_logs',
];

/** Collections where the document ID is the user's uid. */
const COLLECTIONS_BY_DOC_ID = ['settings', 'user_ai_limits', 'user_sessions'];

const BATCH_SIZE = 400;

async function deleteCollectionForUser(name: string, uid: string): Promise<void> {
  // Loop in pages so large collections (e.g. fuel logs) never exceed Firestore batch limits.
  for (;;) {
    const snap = await getDocs(query(collection(db, name), where('userId', '==', uid), limit(BATCH_SIZE)));
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (snap.size < BATCH_SIZE) return;
  }
}

/** Deletes all of the signed-in user's cloud data. */
export async function deleteAllUserData(uid: string): Promise<void> {
  for (const name of COLLECTIONS_BY_USER_ID_FIELD) {
    await deleteCollectionForUser(name, uid);
  }
  for (const name of COLLECTIONS_BY_DOC_ID) {
    try {
      await deleteDoc(doc(db, name, uid));
    } catch (err) {
      console.warn(`Could not delete ${name}/${uid}:`, err);
    }
  }
}

/**
 * Permanently deletes the account: re-authenticates, wipes all Firestore data, then removes the
 * Firebase Auth user. Required by Apple App Store and Google Play for apps with account sign-in.
 */
export async function deleteAccountAndData(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('You are not signed in.');
  const uid = user.uid;

  await reauthenticateCurrentUser();
  await deleteAllUserData(uid);
  await deleteUser(auth.currentUser ?? user);
  clearUserSession();
}
