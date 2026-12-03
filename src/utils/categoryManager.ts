/**
 * Category Manager Utility
 * 
 * Provides dynamic and expandable category management for Inventory, Renewals, and other modules.
 * Ensures user-entered custom categories are remembered across sessions in localStorage
 * and merged with default categories and existing database records.
 */

const STORAGE_PREFIX = 'life_custom_categories_';

export function getStoredCategories(moduleKey: string, defaults: string[] = []): string[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${moduleKey}`);
    const stored: string[] = raw ? JSON.parse(raw) : [];
    const merged = Array.from(new Set([...defaults, ...stored]));
    return merged.filter(c => Boolean(c && c.trim()));
  } catch (err) {
    console.warn(`Failed to read stored categories for ${moduleKey}`, err);
    return defaults;
  }
}

export function saveCustomCategory(moduleKey: string, newCategory: string): string[] {
  const trimmed = newCategory.trim();
  if (!trimmed) return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${moduleKey}`);
    const stored: string[] = raw ? JSON.parse(raw) : [];
    if (!stored.some(c => c.toLowerCase() === trimmed.toLowerCase())) {
      const updated = [...stored, trimmed];
      localStorage.setItem(`${STORAGE_PREFIX}${moduleKey}`, JSON.stringify(updated));
      return updated;
    }
    return stored;
  } catch (err) {
    console.warn(`Failed to save custom category for ${moduleKey}`, err);
    return [];
  }
}

export function getAllCategories(moduleKey: string, defaults: string[], itemsCategories: (string | undefined)[]): string[] {
  const stored = getStoredCategories(moduleKey, defaults);
  const existingValid = itemsCategories.filter((c): c is string => Boolean(c && c.trim()));
  
  // Combine defaults, stored, and any existing items
  const combined = Array.from(new Set([...defaults, ...existingValid, ...stored]));
  return combined.sort((a, b) => a.localeCompare(b));
}

export const STANDARD_RENEWAL_CATEGORIES: { id: string; label: string }[] = [
  { id: 'credit_card', label: 'Credit Card' },
  { id: 'debit_card', label: 'Debit Card' },
  { id: 'id_card', label: 'Identity Card' },
  { id: 'insurance', label: 'Insurance Policy' },
  { id: 'license', label: 'Driving License' },
  { id: 'passport', label: 'Passport' },
  { id: 'other', label: 'Other Document' }
];

export function getRenewalCategoryLabel(category: string): string {
  if (!category) return 'Other Document';
  const match = STANDARD_RENEWAL_CATEGORIES.find(c => c.id === category);
  if (match) return match.label;
  return category;
}

export function getAllRenewalCategories(itemsCategories: (string | undefined)[]): { id: string; label: string }[] {
  const defaultIds = STANDARD_RENEWAL_CATEGORIES.map(c => c.id);
  const allCategoryKeys = getAllCategories('renewals', defaultIds, itemsCategories);
  
  return allCategoryKeys.map(catKey => {
    const standard = STANDARD_RENEWAL_CATEGORIES.find(c => c.id === catKey);
    return standard || { id: catKey, label: catKey };
  });
}
