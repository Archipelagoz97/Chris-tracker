// ─── Firebase Config ───
// 1. Go to https://console.firebase.google.com
// 2. Create project → "chris-tracker"
// 3. Build → Realtime Database → Create Database → Start in test mode
// 4. Project Settings → Add Web App → Copy config below
// 5. Replace the placeholder values

import { initializeApp } from 'firebase/app';
import { getDatabase, ref, set, get } from 'firebase/database';

const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "YOUR_PROJECT",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

let db = null;

export function initFirebase() {
  try {
    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    console.log("🔥 Firebase connected");
    return true;
  } catch (e) {
    console.warn("Firebase init failed, using localStorage only:", e);
    return false;
  }
}

export async function saveToFirebase(key, data) {
  if (!db) return;
  try {
    await set(ref(db, `tracker/${key}`), data);
  } catch (e) {
    console.warn("Firebase save failed:", e);
  }
}

export async function loadFromFirebase(key) {
  if (!db) return null;
  try {
    const snapshot = await get(ref(db, `tracker/${key}`));
    return snapshot.exists() ? snapshot.val() : null;
  } catch (e) {
    console.warn("Firebase load failed:", e);
    return null;
  }
}

export function isFirebaseReady() {
  return db !== null && !firebaseConfig.apiKey.startsWith("YOUR_");
}
