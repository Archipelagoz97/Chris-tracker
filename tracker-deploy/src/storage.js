import { saveToFirebase, loadFromFirebase, isFirebaseReady } from './firebase.js';

// localStorage wrapper with optional Firebase sync
export async function loadData(key, fallback) {
  // Try localStorage first (instant)
  try {
    const local = localStorage.getItem(key);
    if (local) return JSON.parse(local);
  } catch (e) {
    console.warn("localStorage read failed:", e);
  }

  // Try Firebase if available
  if (isFirebaseReady()) {
    try {
      const remote = await loadFromFirebase(key);
      if (remote !== null) {
        // Sync to localStorage
        localStorage.setItem(key, JSON.stringify(remote));
        return remote;
      }
    } catch (e) {
      console.warn("Firebase read failed:", e);
    }
  }

  return fallback;
}

export async function saveData(key, data) {
  // Always save to localStorage (instant)
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.warn("localStorage write failed:", e);
  }

  // Also sync to Firebase if available
  if (isFirebaseReady()) {
    saveToFirebase(key, data);
  }
}
