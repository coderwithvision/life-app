import { shareListener } from './sharedListener';
import { collection, doc, query, where, serverTimestamp, Timestamp } from 'firebase/firestore';
import { addDoc, updateDoc, onSnapshot, deleteDoc } from './firestoreMeter';
import { db, auth } from '../firebase';
import { Meal, OperationType } from '../types';
import { handleFirestoreError } from '../lib/error-handler';
import { recordAiCall } from '../utils/aiUsageTracker';
import { checkPreflightAiLimits, recordCloudAiUsage } from './aiUsageCloudService';
import { apiFetch } from '../lib/api';

function isPlainObject(obj: any): boolean {
  return (
    obj !== null &&
    typeof obj === 'object' &&
    (Object.getPrototypeOf(obj) === Object.prototype || Object.getPrototypeOf(obj) === null)
  );
}

function sanitizeData(data: any): any {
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

export const caloriesService = {
  subscribeMeals: (userId: string, callback: (meals: Meal[]) => void) => shareListener(`meals:${userId}`, (callback: (meals: Meal[]) => void) => {
    const q = query(
      collection(db, 'meals'),
      where('userId', '==', userId)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            ...data
          } as Meal;
        });

        // Sort from recent to old
        items.sort((a, b) => {
          const timeA = a.dateTime?.seconds ? a.dateTime.seconds * 1000 : new Date(a.dateTime || 0).getTime();
          const timeB = b.dateTime?.seconds ? b.dateTime.seconds * 1000 : new Date(b.dateTime || 0).getTime();
          return timeB - timeA;
        });

        callback(items);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'meals')
    );
  }, callback),

  addMeal: async (meal: Omit<Meal, 'id' | 'createdAt' | 'userId'>) => {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Not authenticated');
    try {
      const parsedDateTime = meal.dateTime instanceof Date 
        ? Timestamp.fromDate(meal.dateTime) 
        : (typeof meal.dateTime === 'string' ? Timestamp.fromDate(new Date(meal.dateTime)) : meal.dateTime);

      const data = sanitizeData({
        ...meal,
        dateTime: parsedDateTime || serverTimestamp(),
        userId,
        createdAt: serverTimestamp()
      });
      const docRef = await addDoc(collection(db, 'meals'), data);
      return docRef.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'meals');
      throw error;
    }
  },

  updateMeal: async (id: string, updates: Partial<Meal>) => {
    try {
      const docRef = doc(db, 'meals', id);
      const sanitizedUpdates = { ...updates };
      if (sanitizedUpdates.dateTime && sanitizedUpdates.dateTime instanceof Date) {
        sanitizedUpdates.dateTime = Timestamp.fromDate(sanitizedUpdates.dateTime);
      }
      await updateDoc(docRef, sanitizeData(sanitizedUpdates));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `meals/${id}`);
    }
  },

  deleteMeal: async (id: string) => {
    try {
      const docRef = doc(db, 'meals', id);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `meals/${id}`);
    }
  },

  analyzeNutritionWithAI: async (description: string) => {
    // 1. Pre-flight check against cloud database (15 RPM, 1,500 RPD, 1.5B TPD)
    await checkPreflightAiLimits(auth.currentUser?.uid);

    const res = await apiFetch('/api/analyze-nutrition', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ description })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Failed to analyze meal nutrition');
    }

    const data = await res.json();
    const tokenCount = data.usage?.totalTokenCount || 650;

    // 2. Update cloud database with the new token and request counts
    if (auth.currentUser?.uid) {
      await recordCloudAiUsage(
        auth.currentUser.uid,
        '/api/analyze-nutrition',
        tokenCount,
        data.usage?.promptTokenCount,
        data.usage?.candidatesTokenCount
      ).catch(console.warn);
    }
    recordAiCall('/api/analyze-nutrition', tokenCount, data.usage?.promptTokenCount, data.usage?.candidatesTokenCount);

    return data.data as {
      mealTitle: string;
      calories: number;
      protein?: number;
      carbs?: number;
      fat?: number;
      saturatedFat?: number;
      transFat?: number;
      fiber?: number;
      sugar?: number;
      cholesterol?: number;
      vitaminA?: number;
      vitaminB1?: number;
      vitaminB2?: number;
      vitaminB3?: number;
      vitaminB5?: number;
      vitaminB6?: number;
      vitaminB7?: number;
      vitaminB9?: number;
      vitaminB12?: number;
      vitaminC?: number;
      vitaminD?: number;
      vitaminE?: number;
      vitaminK?: number;
      calcium?: number;
      iron?: number;
      magnesium?: number;
      potassium?: number;
      sodium?: number;
      zinc?: number;
      phosphorus?: number;
      copper?: number;
      manganese?: number;
      selenium?: number;
      summary: string;
    };
  },

  estimateCaloriesWithAI: async (payload: {
    mealName: string;
    quantity?: number;
    quantityUnit?: string;
    ingredients?: Array<{ name: string; quantity?: number; unit?: string }>;
    notes?: string;
  }) => {
    const res = await apiFetch('/api/estimate-calories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Failed to estimate calories with AI');
    }

    const data = await res.json();
    return data.data as { calories: number; breakdown: string; confidence: string };
  }
};
