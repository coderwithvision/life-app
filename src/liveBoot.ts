// Imported first in main.tsx: lets the phone return to the newest saved live-update version right away (see bootIntoActive).
import { bootIntoActive } from './services/liveUpdate';

void bootIntoActive();
