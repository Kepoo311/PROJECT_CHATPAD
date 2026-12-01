<p align="center">
  <img src="./desktop/public/logo.png" alt="Logo ChatPad" width="96" height="96" />
</p>

<h1 align="center">ChatPad</h1>

<p align="center">
  Aplikasi catatan pribadi bergaya ruang pesan (<em>Chat-Style Stream Notes</em>) yang tersinkronisasi real-time antara <strong>Windows Desktop (Electron)</strong> dan <strong>Android Mobile (Expo React Native)</strong>.
</p>

---

## Fitur Utama

- **Ruang Topik / Kontak (CRUD):** Pisahkan catatan ke berbagai ruang bertanda emoji, sematkan ruang penting, tampilkan badge sisa tugas aktif, dan kunci ruang sensitif dengan biometrik.
- **Smart Slash Parser & Kartu Multi-Item To-Do:**
  - Teks biasa -> catatan (`note`) atau tautan interaktif (`link`) bila memuat URL.
  - `/todo` atau tombol **Daftar To-Do** -> kartu checklist multi-item bergaya *Poll* lengkap dengan bar progres per tugas dan tombol `Tandai semua selesai`.
  - `/todo [!]` -> daftar tugas berprioritas tinggi dengan penanda urgent.
  - `/ide` -> catatan eksplorasi ide ber-badge khusus.
  - `/code` -> blok kode monospace gelap dengan tombol salin satu ketuk.
- **Alur Pesan Lengkap:** Balas berantai (*Reply / Progress Thread*), Edit dengan *re-parse* otomatis (`diedit`), Sematkan hingga 3 pesan di header, Teruskan antar-ruang, Soft Delete, Filter kategori, dan Pencarian kata kunci.
- **Offline-First & Sinkronisasi Real-Time:** Cache lokal berbasis **Dexie.js (IndexedDB)** di Desktop dan **Expo SQLite (WAL)** di Mobile dengan antrean *outbox* ber-UUID deterministik yang tersinkron otomatis ke **Supabase Realtime**.
- **Keamanan Biometrik & PIN:** Mendukung *App Lock* maupun *Locked Contacts* melalui **Windows Hello + Electron `safeStorage` (DPAPI)** di Desktop serta **`expo-local-authentication` + `expo-secure-store` + proteksi anti-screenshot** di Android.
- **Pembaruan OTA Tanpa Build Ulang:** Mendukung **EAS Update (`expo-updates`)** untuk Android dan **Ed25519-Signed Renderer OTA** untuk Windows Desktop.

---

## Struktur Monorepo

- `/supabase`: Konfigurasi Supabase CLI & migrasi SQL (`contacts`, `messages`, publikasi Realtime, dan bucket `desktop-ota`).
- `/shared`: Paket TypeScript murni lintas platform (`types.ts`, `parser.ts`, `supabase.ts`, `database.types.ts`, dan unit test).
- `/desktop`: Aplikasi Windows (`Electron + Vite + React 19 + Tailwind CSS v4 + Dexie.js + electron-builder`).
- `/mobile`: Aplikasi Android (`Expo SDK 58 + React Native + Expo SQLite + Reanimated 4 + Gesture Handler`).

---

## Cara Menjalankan Proyek

### 1. Prasyarat & Instalasi
```bash
npm install
cp .env.example .env
```
Isi `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, dan `EXPO_PUBLIC_SUPABASE_ANON_KEY` di file `.env` menggunakan kredensial proyek Supabase Anda.

### 2. Terapkan Skema Database Supabase
```bash
npx supabase link --project-ref <project-ref-anda>
npm run db:push
npm run db:types
```

### 3. Mode Pengembangan
```bash
# Jalankan aplikasi Desktop (Windows)
npm run dev:desktop

# Jalankan server Mobile (Expo Go)
npm run dev:mobile
```

### 4. Build Rilis & Pembaruan OTA
```bash
# Build installer NSIS & Portable .exe Windows (ke desktop/release/)
npm run dist:desktop

# Build .apk Android melalui EAS Build
npm run build:mobile:apk

# Kirim update UI/fitur via OTA tanpa build ulang .exe / .apk
npm run ota:desktop -- "Catatan perubahan Desktop"
npm run ota:mobile -- --message "Catatan perubahan Android"
```

---

## Catatan Keamanan untuk Repositori Publik
- Jangan pernah menghapus aturan `.env` dari `.gitignore` atau mengunggah kunci `DESKTOP_OTA_PRIVATE_KEY`.
- Skema bawaan dirancang untuk sinkronisasi catatan pribadi pemilik tunggal (*single-owner*). Apabila Anda mempublikasikan kode sumber ke GitHub publik, jangan mengunggah file binary `.exe` / `.apk` yang tertanam kredensial proyek pribadi Anda ke halaman *Public Releases* kecuali Anda telah menambahkan autentikasi pengguna (*Supabase Auth*) pada kebijakan RLS.
