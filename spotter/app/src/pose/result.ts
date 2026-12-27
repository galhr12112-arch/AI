import { create } from 'zustand';
/** Hands a camera count back to the set it was opened from. The person still confirms it. */
export const usePoseResult = create<{ setId: string | null; count: number }>(() => ({ setId: null, count: 0 }));
