import { collection, query, where, type Query } from 'firebase/firestore';
import { db } from '../firebase';
import { onSnapshot } from './firestoreMeter';
import { shareListener } from './sharedListener';
import { handleFirestoreError } from '../lib/error-handler';
import { OperationType } from '../types';

/** Shared live list of one collection filtered by owner (and optionally one more field), mapped to `{id, ...data}`. */
export function watchOwned<T>(
  coll: string,
  userId: string,
  cb: (items: T[]) => void,
  extra?: { field: string; value: string },
): () => void {
  const key = `${coll}:${userId}${extra ? `:${extra.field}=${extra.value}` : ''}`;
  return shareListener<T[]>(
    key,
    (emit) => {
      const q: Query = extra
        ? query(collection(db, coll), where('userId', '==', userId), where(extra.field, '==', extra.value))
        : query(collection(db, coll), where('userId', '==', userId));
      return onSnapshot(
        q,
        (snap) => emit(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T)),
        (e) => handleFirestoreError(e, OperationType.LIST, coll),
      );
    },
    cb,
  );
}
