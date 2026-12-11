import { shareListener } from './sharedListener';
import { collection, doc, query, where, serverTimestamp } from 'firebase/firestore';
import { addDoc, updateDoc, onSnapshot, deleteDoc } from './firestoreMeter';
import { db, auth } from '../firebase';
import { Renewal, RenewalHistoryInstance, OperationType } from '../types';
import { handleFirestoreError } from '../lib/error-handler';
import { recordAiCall } from '../utils/aiUsageTracker';
import { downscaleForAi } from '../utils/imageScale';
import { checkPreflightAiLimits, recordCloudAiUsage } from './aiUsageCloudService';
import { apiFetch } from '../lib/api';
import { purgeExpiredArchiveMedia } from '../utils/archiveRetention';
import { LINKED_PREFIX } from '../utils/linkedRenewals';

function isPlainObject(obj: any): boolean {
  return (
    obj !== null &&
    typeof obj === 'object' &&
    (Object.getPrototypeOf(obj) === Object.prototype || Object.getPrototypeOf(obj) === null)
  );
}

export function sanitizeData(data: any): any {
  if (data === undefined) {
    return null;
  }
  if (data === null) {
    return null;
  }
  if (Array.isArray(data)) {
    return data
      .filter((item) => item !== undefined)
      .map((item) => sanitizeData(item));
  }
  if (isPlainObject(data)) {
    const sanitized: any = {};
    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined) {
        const cleaned = sanitizeData(value);
        if (cleaned !== undefined) {
          sanitized[key] = cleaned;
        }
      }
    });
    return sanitized;
  }
  return data;
}

export function cleanHistoryRecord(record: RenewalHistoryInstance): RenewalHistoryInstance {
  const cleaned: any = { ...record };
  // Remove obsolete/redundant duplicate base64 fields that balloon document size
  delete cleaned.previousFrontImageUrl;
  delete cleaned.previousBackImageUrl;
  delete cleaned.previousPdfUrl;
  delete cleaned.previousPdfFileName;
  delete cleaned.previousUploadType;

  // Cap large base64 strings in historical log items (>120KB) to prevent document size explosion
  if (cleaned.pdfUrl && cleaned.pdfUrl.length > 120000) {
    cleaned.pdfUrl = '';
  }
  if (cleaned.frontImageUrl && cleaned.frontImageUrl.length > 80000) {
    cleaned.frontImageUrl = '';
  }
  if (cleaned.backImageUrl && cleaned.backImageUrl.length > 80000) {
    cleaned.backImageUrl = '';
  }

  return cleaned;
}

// Ids currently being cleaned, so a snapshot that arrives mid-write doesn't start a second cleanup.
const purgingRenewalIds = new Set<string>();

/**
 * Deletes archived renewal images/PDFs that are older than 5x the renewal cycle (see utils/archiveRetention.ts).
 * Runs on data the app already downloaded, so it costs no extra reads, and only writes when something expired.
 */
async function purgeExpiredArchives(items: Renewal[]): Promise<void> {
  const now = Date.now();
  for (const renewal of items) {
    if (purgingRenewalIds.has(renewal.id)) continue;
    const { history, changed } = purgeExpiredArchiveMedia(renewal, now);
    if (!changed) continue;
    purgingRenewalIds.add(renewal.id);
    try {
      await updateDoc(doc(db, 'renewals', renewal.id), sanitizeData({ renewalHistory: history }));
    } catch (error) {
      console.warn(`Could not purge expired archive images for renewals/${renewal.id}:`, error);
    } finally {
      purgingRenewalIds.delete(renewal.id);
    }
  }
}

export const renewalsService = {
  subscribeRenewals: (userId: string, callback: (renewals: Renewal[]) => void) => shareListener(`renewals:${userId}`, (callback: (renewals: Renewal[]) => void) => {
    const q = query(
      collection(db, 'renewals'),
      where('userId', '==', userId)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data()
        })) as Renewal[];

        // Sort by expiry date ascending (shortest validity on top)
        items.sort((a, b) => {
          const dateA = new Date(a.expiryDate || '9999-12-31').getTime();
          const dateB = new Date(b.expiryDate || '9999-12-31').getTime();
          return dateA - dateB;
        });

        callback(items);
        void purgeExpiredArchives(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'renewals')
    );
  }, callback),

  addRenewal: async (renewal: Omit<Renewal, 'id' | 'createdAt' | 'userId'>) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const sanitizedHistory = Array.isArray(renewal.renewalHistory)
        ? renewal.renewalHistory.map(cleanHistoryRecord)
        : [];
      const data = sanitizeData({
        ...renewal,
        renewalHistory: sanitizedHistory,
        userId,
        createdAt: serverTimestamp()
      });
      const docRef = await addDoc(collection(db, 'renewals'), data);
      return docRef.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'renewals');
      throw error;
    }
  },

  updateRenewal: async (id: string, updates: Partial<Renewal>) => {
    try {
      const docRef = doc(db, 'renewals', id);
      const toSave = { ...updates };
      if (Array.isArray(toSave.renewalHistory)) {
        toSave.renewalHistory = toSave.renewalHistory.map(cleanHistoryRecord);
      }
      await updateDoc(docRef, sanitizeData(toSave));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `renewals/${id}`);
      throw error;
    }
  },

  deleteRenewal: async (id: string, opts?: { force?: boolean }) => {
    // Insurance / PUC / roadside of a vehicle only go away together with the vehicle.
    if (id.startsWith(LINKED_PREFIX) && !opts?.force) {
      throw new Error('This belongs to a vehicle. Delete the vehicle to remove it.');
    }
    try {
      const docRef = doc(db, 'renewals', id);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `renewals/${id}`);
    }
  },

  executeRenewal: async (
    renewalId: string,
    currentRenewal: Renewal,
    newRenewalData: {
      renewalDate: string;
      expiryDate: string;
      issueDate?: string;
      documentNumber?: string;
      frontImageUrl?: string;
      backImageUrl?: string;
      pdfUrl?: string;
      pdfFileName?: string;
      uploadType?: 'images' | 'pdf';
      renewalCost?: number;
      renewalNotes?: string;
      notes?: string;
    }
  ) => {
    try {
      const isPdfMode = newRenewalData.uploadType === 'pdf';
      const isImageMode = newRenewalData.uploadType === 'images';

      const rawArchivedInstance: RenewalHistoryInstance = {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        renewalDate: newRenewalData.renewalDate || new Date().toISOString().split('T')[0],
        previousExpiryDate: currentRenewal.expiryDate,
        newExpiryDate: newRenewalData.expiryDate,
        previousIssueDate: currentRenewal.issueDate || '',
        newIssueDate: newRenewalData.issueDate || '',
        previousDocumentNumber: currentRenewal.documentNumber || '',
        newDocumentNumber: newRenewalData.documentNumber || currentRenewal.documentNumber || '',
        frontImageUrl: isPdfMode ? '' : (newRenewalData.frontImageUrl || currentRenewal.frontImageUrl || ''),
        backImageUrl: isPdfMode ? '' : (newRenewalData.backImageUrl || currentRenewal.backImageUrl || ''),
        pdfUrl: isPdfMode ? (newRenewalData.pdfUrl || currentRenewal.pdfUrl || '') : '',
        pdfFileName: isPdfMode ? (newRenewalData.pdfFileName || currentRenewal.pdfFileName || '') : '',
        uploadType: newRenewalData.uploadType || (newRenewalData.pdfUrl ? 'pdf' : 'images'),
        renewalCost: typeof newRenewalData.renewalCost === 'number' ? newRenewalData.renewalCost : undefined,
        renewalNotes: newRenewalData.renewalNotes || '',
        archivedAt: new Date().toISOString()
      };

      const archivedInstance = cleanHistoryRecord(rawArchivedInstance);

      const existingHistory = Array.isArray(currentRenewal.renewalHistory) 
        ? currentRenewal.renewalHistory.map(cleanHistoryRecord) 
        : [];
      const updatedHistory = [archivedInstance, ...existingHistory];

      const updates: Partial<Renewal> = {
        expiryDate: newRenewalData.expiryDate,
        issueDate: newRenewalData.issueDate !== undefined ? newRenewalData.issueDate : currentRenewal.issueDate,
        documentNumber: newRenewalData.documentNumber !== undefined ? newRenewalData.documentNumber : currentRenewal.documentNumber,
        frontImageUrl: isPdfMode ? '' : (newRenewalData.frontImageUrl !== undefined ? newRenewalData.frontImageUrl : currentRenewal.frontImageUrl),
        backImageUrl: isPdfMode ? '' : (newRenewalData.backImageUrl !== undefined ? newRenewalData.backImageUrl : currentRenewal.backImageUrl),
        pdfUrl: isImageMode ? '' : (newRenewalData.pdfUrl !== undefined ? newRenewalData.pdfUrl : currentRenewal.pdfUrl),
        pdfFileName: isImageMode ? '' : (newRenewalData.pdfFileName !== undefined ? newRenewalData.pdfFileName : currentRenewal.pdfFileName),
        uploadType: newRenewalData.uploadType || (newRenewalData.pdfUrl ? 'pdf' : 'images'),
        notes: newRenewalData.notes !== undefined ? newRenewalData.notes : currentRenewal.notes,
        renewalHistory: updatedHistory,
        lastRenewedAt: newRenewalData.renewalDate || new Date().toISOString().split('T')[0],
        renewalCount: (currentRenewal.renewalCount || 0) + 1
      };

      const docRef = doc(db, 'renewals', renewalId);
      await updateDoc(docRef, sanitizeData(updates));
      return archivedInstance;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `renewals/${renewalId}`);
      throw error;
    }
  },

  deleteRenewalHistoryRecord: async (
    renewalId: string,
    historyRecordId: string,
    currentRenewal: Renewal
  ) => {
    try {
      const existingHistory = Array.isArray(currentRenewal.renewalHistory) ? currentRenewal.renewalHistory : [];
      const updatedHistory = existingHistory.filter(h => h.id !== historyRecordId);
      
      const docRef = doc(db, 'renewals', renewalId);
      await updateDoc(docRef, sanitizeData({
        renewalHistory: updatedHistory,
        renewalCount: updatedHistory.length
      }));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `renewals/${renewalId}`);
      throw error;
    }
  },

  scanCardWithGemini: async (frontImageBase64: string, backImageBase64?: string) => {
    // 1. Pre-flight check against cloud database (15 RPM, 1,500 RPD, 1.5B TPD)
    await checkPreflightAiLimits(auth.currentUser?.uid);

    const res = await apiFetch('/api/scan-card', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        frontImage: await downscaleForAi(frontImageBase64),
        backImage: backImageBase64 ? await downscaleForAi(backImageBase64) : backImageBase64
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Failed to scan card with AI');
    }

    const data = await res.json();
    const tokenCount = data.usage?.totalTokenCount || 850;

    // 2. Update cloud database with the new token and request counts
    if (auth.currentUser?.uid) {
      await recordCloudAiUsage(
        auth.currentUser.uid,
        '/api/scan-card',
        tokenCount,
        data.usage?.promptTokenCount,
        data.usage?.candidatesTokenCount
      ).catch(console.warn);
    }
    recordAiCall('/api/scan-card', tokenCount, data.usage?.promptTokenCount, data.usage?.candidatesTokenCount);

    return data.data;
  }
};
