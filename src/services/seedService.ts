import { collection, doc, query, where } from 'firebase/firestore';
import { getDocs, setDoc, addDoc } from './firestoreMeter';
import { db, auth } from '../firebase';
import { Tag } from '../types';

const DEFAULT_TAGS = [
  { name: 'Health', color: '#f43f5e', icon: 'Heart' },          // Vibrant Rose
  { name: 'Finance', color: '#059669', icon: 'Wallet' },         // Sharp Emerald
  { name: 'Career', color: '#2563eb', icon: 'Briefcase' },       // True Royal Blue
  { name: 'Work', color: '#4f46e5', icon: 'Laptop' },            // Rich Violet/Indigo
  { name: 'Entropy', color: '#64748b', icon: 'Flame' },          // Slate Gray & Flame
  { name: 'Family', color: '#f59e0b', icon: 'Users' },           // Warm Amber
  { name: 'Personal', color: '#8b5cf6', icon: 'User' },          // Purple Accent
  { name: 'Social', color: '#ec4899', icon: 'GlassWater' },      // Electric Pink
  { name: 'Network', color: '#06b6d4', icon: 'Orbit' },          // Cyber Cyan
  { name: 'Leisure', color: '#f97316', icon: 'Gamepad2' },       // Deep Orange
  { name: 'Knowledge & Skills', color: '#84cc16', icon: 'Book' },// Leaf/Lime Green
  { name: 'Hygiene', color: '#0ea5e9', icon: 'Sparkles' }        // Fresh Sky Blue
];

export async function seedInitialData(userId: string) {
  const tagsCol = collection(db, 'tags');
  const q = query(tagsCol, where('userId', '==', userId));
  const snapshot = await getDocs(q);
  const existingNames = new Set(snapshot.docs.map(doc => (doc.data() as Tag).name));
  
  let seeded = false;
  for (const tag of DEFAULT_TAGS) {
    if (!existingNames.has(tag.name)) {
      console.log('Seeding initial tag:', tag.name);
      await addDoc(tagsCol, { ...tag, userId });
      seeded = true;
    }
  }
  
  if (seeded) {
    console.log('Initial tags seeded for user:', userId);
  }
}

const seeded = new Set<string>();
/** Checks the default tags once per account per app start (the start-up effect can run more than once). */
export function seedOnce(userId: string): void {
  if (seeded.has(userId)) return;
  seeded.add(userId);
  seedInitialData(userId).catch(() => seeded.delete(userId));
}
