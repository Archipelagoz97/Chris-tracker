# 💸 Chris Tracker — Deployment Guide

## Quick Start (5 menit)

### Step 1: Buat GitHub Repo

1. Buka https://github.com/new
2. Repo name: `chris-tracker`
3. Public, **jangan** init README
4. Create repository

### Step 2: Push Code

Buka terminal, masuk ke folder project ini:

```bash
cd chris-tracker
git init
git add .
git commit -m "initial commit"
git branch -M main
git remote add origin https://github.com/Archipelagoz97/chris-tracker.git
git push -u origin main
```

### Step 3: Deploy ke Vercel

1. Buka https://vercel.com/new
2. Import Git Repository → pilih `chris-tracker`
3. Framework Preset: **Vite**
4. Build Command: `npm run build`
5. Output Directory: `dist`
6. Deploy!

Done. URL-nya bakal kayak: `chris-tracker.vercel.app`

---

## Firebase Setup (Optional — buat cloud sync)

Tanpa Firebase, app tetap jalan pake localStorage. Firebase buat sync data across devices.

### Step 1: Buat Firebase Project

1. Buka https://console.firebase.google.com
2. Add project → nama: `chris-tracker`
3. Skip Google Analytics → Create Project

### Step 2: Buat Realtime Database

1. Di sidebar: Build → **Realtime Database**
2. Create Database
3. Location: **asia-southeast1** (Singapore, paling deket)
4. Start in **test mode** (bisa dikunci nanti)
5. Catat URL database-nya (format: `https://chris-tracker-xxxxx-default-rtdb.asia-southeast1.firebasedatabase.app`)

### Step 3: Dapet Config

1. Project Settings (gear icon atas kiri)
2. Scroll ke "Your apps" → klik icon Web `</>`
3. App nickname: `tracker-web`
4. **Jangan** centang Firebase Hosting
5. Register app
6. Copy `firebaseConfig` object-nya

### Step 4: Paste Config

Buka `src/firebase.js`, replace placeholder values:

```js
const firebaseConfig = {
  apiKey: "AIzaSy...",                    // dari Firebase
  authDomain: "chris-tracker.firebaseapp.com",
  databaseURL: "https://chris-tracker-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "chris-tracker",
  storageBucket: "chris-tracker.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abc123"
};
```

### Step 5: Push & Auto-deploy

```bash
git add .
git commit -m "add firebase config"
git push
```

Vercel auto-deploy dalam ~30 detik.

---

## Database Security (Kunci setelah testing)

Default test mode expires setelah 30 hari. Buat rule sederhana:

Di Firebase Console → Realtime Database → Rules:

```json
{
  "rules": {
    "tracker": {
      ".read": true,
      ".write": true
    }
  }
}
```

Kalau mau lebih aman (pake auth), bisa ditambahin nanti.

---

## Project Structure

```
chris-tracker/
├── index.html          ← entry HTML
├── package.json        ← dependencies
├── vite.config.js      ← build config
├── vercel.json         ← SPA routing
├── .gitignore
└── src/
    ├── main.jsx        ← React mount
    ├── App.jsx         ← main app (semua UI)
    ├── storage.js      ← localStorage + Firebase sync
    └── firebase.js     ← Firebase config (edit ini)
```

## Update Workflow

Sama kayak AIS — edit langsung di GitHub web editor atau local:

```bash
# edit file
git add .
git commit -m "update xyz"
git push
# vercel auto-deploy ✓
```

---

## Troubleshooting

**App blank putih?**
→ Cek console browser (F12). Biasanya typo di firebase.js.

**Data ilang?**
→ Kalau clear browser cache, localStorage ke-reset. Makanya Firebase penting buat backup.

**Chart ga muncul?**
→ Pastiin `chart.js` ke-install. Jalanin `npm install` ulang.

**Build error di Vercel?**
→ Cek log di Vercel dashboard → Deployments → klik yang failed → baca error.
