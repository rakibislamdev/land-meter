# 🗺️ মৌজা ম্যাপ – দাগ খুঁজুন, এলাকা মাপুন, রিপোর্ট করুন

React + TypeScript + Vite (frontend) · Leaflet + Geoman (deep-zoom map, drawing/editing) · Node.js + Express (accounts + shared dag database, JSON file store). Python শুধু PDF → tiles এর জন্য।

## Run (PowerShell)
```powershell
npm install
npm run dev          # frontend http://localhost:5173  (API: localhost:3001, একসাথে চলে)
# অথবা একটাই server:
npm run build ; npm start     # http://localhost:3001
```
প্রথম রেজিস্টার করা ব্যবহারকারী **admin** হয়। ডাটা থাকে `data\db.json` (backup নিতে এই ফাইল কপি করুন)।

## Features
- **খুঁজুন:** Bangla/English দাগ নম্বর → সব শিটে খোঁজে, highlight + zoom + area
- **পরিমাপ:** polygon / rectangle / দূরত্ব; শতাংশ, কাঠা, বিঘা, একর, sq ft, sq m, perimeter
- **দাগ ডিজিটাইজ:** লগইন করে সীমানা এঁকে নম্বর দিন (সবাই দেখতে পাবে); নিজের দাগ (admin হলে সবার) **আকৃতি এডিট** (কোণা টানা/যোগ করা/পুরোটা সরানো), নম্বর বদল, মোছা
- **আমার জমি:** আঁকা এলাকা নাম দিয়ে নিজের অ্যাকাউন্টে সংরক্ষণ (private)
- **রিপোর্ট PDF:** ম্যাপ crop + scale bar + পরিমাপ table → "প্রিন্ট / PDF সেভ"
- **Scale calibration:** জানা দূরত্ব দিয়ে ft/px ঠিক করুন; admin সেভ করলে সবার জন্য প্রযোজ্য
- Export/Import: শিটের দাগ JSON আকারে backup/bulk import
- Mobile responsive: নিচ থেকে ওঠা panel, touch drawing

## নতুন ম্যাপ যোগ
```powershell
pip install pillow       # + poppler (pdfimages) PATH এ
python preprocess\make_tiles.py --pdf .\new.pdf --id mouja-3 --name "Mouja 3" --scale-in-ft 330
```
`--scale-in-ft`: 16"=1 mile → 330, 8"=1 mile → 660, 32"=1 mile → 165

## নোট
- কাঠা/বিঘা conversion `src/units.ts` এ (কাঠা=720, বিঘা=14400 sq ft) — এলাকাভেদে বদলান।
- ফলাফল আনুমানিক; আইনি কাজে সার্ভেয়ারের মাপ চূড়ান্ত।

## ☁️ Vercel deploy (backend = serverless + MongoDB Atlas)
Vercel-এ `data\db.json` চলে না, তাই MongoDB লাগে।
1. **MongoDB Atlas** (free M0) → Database User বানান → *Network Access → Allow 0.0.0.0/0* → connection string কপি
2. **Vercel → Project → Settings → Environment Variables** এ দিন: `MONGODB_URI`, `MONGODB_DB` (landmap), `JWT_SECRET` (লম্বা random string)
3. Redeploy। চেক: `https://your-app.vercel.app/api/health` → `{"ok":true,"backend":"mongo"}`

Local-এ `.env` না থাকলে `data\db.json` ব্যবহার হয়; Atlas দিয়ে চালাতে `.env.example` কপি করে `.env` বানান।
