import { useEffect, useRef } from 'react';
import { addLayer } from './backStack';

export { addLayer } from './backStack';

/**
 * Phone back button = back inside the app (the logic is in backStack.ts).
 * While `open` is true, the phone's back button calls `onBack` (which should close it).
 * `base` is for a tab other than Today: it always stays underneath the other layers.
 */
export function useBackLayer(open: boolean, onBack: () => void, base = false) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!open) return;
    return addLayer(() => ref.current(), base);
  }, [open, base]);
}
