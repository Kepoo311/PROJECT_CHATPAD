# PROJECT_STATE.md: ChatPad ("Chat-Style Stream Notes")

Dokumen ini menjadi sumber kebenaran (*persistent memory*) untuk status pengembangan monorepo **ChatPad** lintas platform (Windows Desktop & Android Mobile). Seluruh **Fase 1 hingga Fase 4**, revisi UI/UX & animasi, serta sistem **OTA Update Android & Desktop Updater** telah selesai dikerjakan dan diverifikasi.

---

## 1. Struktur Folder & File Terkini

```text
ChatPad/
├── .env                                                      # Kredensial Supabase & kunci Ed25519 OTA (diabaikan git & arsip EAS)
├── .env.example                                              # Template variabel environment Desktop, Mobile, & kunci OTA
├── .gitignore                                                # Abaikan node_modules, .env, supabase/.temp, artefak build, & kunci signing
├── DESIGN.md                                                 # Sistem desain, token warna/tipografi, dial (1/2/2), & alasan UI
├── PROJECT_STATE.md                                          # Persistent memory status proyek (dokumen ini)
├── README.md                                                 # Dokumentasi publik repositori GitHub
├── package.json                                              # Konfigurasi npm workspaces & skrip root (db, dev, build, dist, ota)
├── package-lock.json
├── tsconfig.base.json                                        # Konfigurasi dasar TypeScript (strict, ES2022, Bundler)
├── supabase/
│   ├── config.jsonc                                          # Konfigurasi lokal Supabase CLI v3 (folder .temp diabaikan git)
│   └── migrations/
│       ├── 20261130154000_init_chatpad_schema.sql            # Skema contacts & messages, trigger, RLS, Realtime, seed Quick Inbox
│       └── 20261201133000_desktop_ota_storage.sql            # Bucket Supabase Storage 'desktop-ota' untuk paket OTA Desktop
├── shared/
│   ├── package.json                                          # Workspace package @chatpad/shared
│   ├── tsconfig.json                                         # Typecheck config untuk /shared
│   ├── index.ts                                              # Barrel export seluruh modul /shared
│   ├── database.types.ts                                     # Tipe TypeScript hasil generate otomatis dari Supabase remote
│   ├── types.ts                                              # Tipe domain, TodoItem, ParsedTodoList, filter, konstanta (MAX_PINNED_MESSAGES = 3)
│   ├── parser.ts                                             # Smart Parser, Multi-Item To-Do Poll serializer/parser, filter, contact summary
│   ├── parser.test.ts                                        # Unit test Node test runner (8 pengujian parser, multi-todo, & filter)
│   └── supabase.ts                                           # Factory client Supabase lintas platform, CRUD, soft delete, pin limit, Realtime
├── desktop/
│   ├── package.json                                          # Workspace package @chatpad/desktop (+ electron-updater & skrip ota:publish)
│   ├── tsconfig.json                                         # TypeScript config renderer React
│   ├── tsconfig.electron.json                                # TypeScript config proses utama Electron
│   ├── vite.config.ts                                        # Konfigurasi Vite + Tailwind CSS v4 (membaca .env dari root monorepo)
│   ├── electron-builder.yml                                  # Konfigurasi build rilis Windows NSIS & Portable (.exe, Electron 34.5.8)
│   ├── index.html                                            # Dokumen HTML utama aplikasi Desktop (lang="id" + favicon logo)
│   ├── public/                                               # Aset publik Vite (logo.png & favicon.png resmi ChatPad)
│   ├── resources/                                            # Aset ikon rilis Windows (icon.ico multi-ukuran & icon.png)
│   ├── release/                                              # Output artefak rilis Windows (.exe berikon resmi via rcedit, diabaikan git)
│   │   ├── ChatPad Setup 0.1.1.exe                           # Installer NSIS Windows x64 (79.67 MB)
│   │   └── ChatPad 0.1.1.exe                                 # Aplikasi Portable Windows x64 tanpa instalasi (79.27 MB)
│   ├── scripts/
│   │   ├── build-electron.mjs                                # Bundler esbuild (menanamkan public key Ed25519, logo, runtime v1, & fingerprint)
│   │   ├── launch-electron.mjs                               # Launcher dev Electron (menghapus penuh env ELECTRON_RUN_AS_NODE di Windows)
│   │   ├── prepare-wincodesign.mjs                           # Ekstraktor cache rcedit Windows bebas kendala symlink macOS
│   │   └── publish-ota.mjs                                   # Publisher OTA Desktop (gzipped, bertanda tangan Ed25519 ke Supabase)
│   ├── electron/
│   │   ├── main.ts                                           # Electron Main: Dual-Engine Updater (Signed OTA + electron-updater), Tray, Hello, PIN
│   │   └── preload.ts                                        # ContextBridge IPC aman (security, window, clipboard, & updater API)
│   └── src/
│       ├── main.tsx                                          # Entry point React 19
│       ├── index.css                                         # Token tema Ledger Paper & Graphite Desk, efek hover/active taktil, fokus aksesibilitas
│       ├── App.tsx                                           # Layout split-pane, stream pesan, banner siap-pasang OTA, App Lock & Room Lock
│       ├── components/
│       │   ├── MessageCard.tsx                               # Kartu pesan per tipe (note, bubble multi-todo ala Poll WA, urgent [!], idea, code, link)
│       │   └── Modals.tsx                                    # Dialog CRUD kontak, TodoListComposerModal, hapus 2-langkah, keamanan & kartu Updater
│       ├── lib/
│       │   ├── db.ts                                         # Skema Dexie.js IndexedDB (contacts, messages, outbox)
│       │   ├── sync.ts                                       # Engine offline-first, rekonsiliasi cache atomik, flush outbox, & Realtime listener
│       │   └── security.ts                                   # Adapter keamanan & kontrol pembaruan aplikasi Desktop
│       └── types/
│           └── electron.d.ts                                 # Deklarasi tipe global window.electronAPI & DesktopUpdaterStatus
└── mobile/
    ├── package.json                                          # Workspace package @chatpad/mobile (+ expo-updates, build:apk, ota:apk, ota:production)
    ├── app.json                                              # Metadata Expo, EAS projectId, runtimeVersion (appVersion), & updates.url
    ├── app.config.js                                         # Konfigurasi dinamis Expo (memuat ../.env root, owner kepoxx, plugin native)
    ├── eas.json                                              # Profil EAS Build & Channel EAS Update (apk, preview, production, development, play-store)
    ├── metro.config.js                                       # Konfigurasi Metro bundler monorepo (@chatpad/shared + dukungan WASM SQLite)
    ├── tsconfig.json                                         # TypeScript strict config dengan alias @chatpad/shared
    ├── index.ts                                              # Entry point registerRootComponent Expo
    ├── App.tsx                                               # Stage dua-lapis UI-thread (Contacts <-> Chat + swipe-back), banner OTA siap-pasang
    └── src/
        ├── theme/
        │   └── tokens.ts                                     # Palet Ledger Paper (Light) & Graphite Desk (Dark) + hook tema via SQLite localStorage
        ├── lib/
        │   ├── sqlite-db.ts                                  # Cache offline Expo SQLite (WAL mode: contacts, messages, outbox)
        │   ├── sync-engine.ts                                # Sinkronisasi dua arah Supabase Realtime & antrean mutasi offline
        │   ├── security-vault.ts                             # Biometrik (expo-local-authentication), PIN (expo-secure-store), & anti-screenshot
        │   └── ota-updater.ts                                # Adapter EAS Update (checkForUpdateAsync, fetchUpdateAsync, reloadAsync)
        └── components/
            ├── interactive-pressable.tsx                     # InteractiveButton, InteractiveContactRow, & SpinningSyncButton (UI-thread)
            ├── message-card.tsx                              # Swipe-to-Reply, animasi tekan bubble ala WA (scale 0.962 + overlay), Long-Press, & Poll To-Do
            └── modals.tsx                                    # SmoothPageModal, SmoothBottomSheetModal, SmoothCenterDialogModal (enter + exit), & kartu OTA
```

---

## 2. Checklist Progres Pengembangan

### Fase 1 hingga Fase 4 (Inti Aplikasi & Rilis)
- [x] **Fase 1:** Monorepo, Supabase CLI, migrasi SQL & Realtime, tipe otomatis, dan paket `@chatpad/shared` (`8/8` unit test lulus)
- [x] **Fase 2:** Aplikasi Desktop Windows (`Electron + Vite + React + Tailwind + Dexie`), Splash Screen pemuatan IndexedDB, ikon PE `.exe` resmi (`rcedit` + `AppUserModelId`), Windows Hello + Master PIN (`safeStorage`), `Ctrl+Shift+N`, System Tray, serta kartu Multi-Item To-Do ala Poll WhatsApp
- [x] **Fase 3:** Aplikasi Mobile Android (`Expo SDK 58 + SQLite + Biometrik + Anti-Screenshot`), Splash Screen pemuatan SQLite (`expo-splash-screen` + `ChatPadSplashLoader`), penghindaran keyboard native UI-thread tunggal (`KeyboardProvider` + `useResizeMode` root di `App.tsx`, tanpa nested provider atau `automaticOffset` di dalam `<Modal>`), beserta polesan animasi UI-thread (transisi halaman mulus + *swipe-back*, kompresi balon pesan, putaran panah Sync, efek hover/press tombol & kontak, serta animasi masuk & keluar modal)
- [x] **Fase 4:** Pengujian sinkronisasi Realtime & antrean offline E2E otomatis (`8/8` lulus), paket rilis Windows `.exe` (`ChatPad Setup 0.1.1.exe` **79.67 MB** & `ChatPad 0.1.1.exe` **79.27 MB**), serta paket rilis EAS Build Android `.apk` (`@kepoxx/chatpad-mobile`, Build ID `a4faac67-b3b8-48eb-bac9-b1406111cb1d`, ukuran **96.43 MB**)

### Fase Tambahan: Sistem OTA Update Android & Desktop Updater (Tanpa Build Ulang Tiap Update)
- [x] **Android OTA (`expo-updates` + EAS Update):**
  - Terkonfigurasi ke `https://u.expo.dev/2817c780-986c-4a30-8f31-e3627e963029` dengan kebijakan `runtimeVersion: { "policy": "appVersion" }` dan channel per profil (`apk`, `preview`, `production`).
  - Dilengkapi pengecekan latar belakang otomatis (saat buka aplikasi, kembali ke *foreground*, dan tekan tombol Sync), banner 1-ketuk **`Muat Ulang`**, serta panel pemeriksaan manual di modal Keamanan.
- [x] **Desktop Dual-Engine Updater (`Signed Renderer OTA` + `electron-updater`):**
  - **Engine 1 (Signed Renderer OTA via Supabase Storage `desktop-ota`):** Mengemas hasil `vite build` (~292 KB gzipped), menandatangani manifest dengan kunci privat kriptografi **Ed25519**, dan mengunggahnya lewat `npm run ota:desktop` dalam ~8 detik tanpa perlu membangun ulang file `.exe` 82 MB. Mendukung versi Installer NSIS maupun Portable `.exe`.
  - **Proteksi Keamanan & Anti-Brick Desktop OTA:** Proses utama Electron memverifikasi tanda tangan Ed25519 (`VITE_DESKTOP_OTA_PUBLIC_KEY` tertanam), hash SHA-256 arsip dan per-file, mencegah *downgrade* bila `.exe` baru dipasang, serta otomatis kembali (*rollback*) ke bundle bawaan bila gagal dimuat.
  - **Engine 2 (`electron-updater`):** Siap menangani pembaruan installer `.exe` penuh secara otomatis apabila feed rilis binary (`resources/app-update.yml`, misal GitHub Releases) digunakan di masa depan.

---

## 3. Panduan Pembaruan Aplikasi: Kapan Cukup Lewat OTA vs Kapan Wajib Build Ulang

Bagian ini menjadi acuan utama setiap kali Anda mengembangkan fitur baru atau memperbaiki bug agar tidak perlu melakukan *build* ulang `.apk` atau `.exe` bila tidak diperlukan.

### A. Perubahan yang CUKUP Dikirim Lewat OTA (TIDAK Perlu Build Ulang `.apk` / `.exe`)
Cukup jalankan perintah OTA (~8-15 detik) untuk semua perubahan di lapisan JavaScript, TypeScript, tampilan, dan skema data berikut:
1. **Tampilan UI, Styling, & Animasi:**
   - Mengubah komponen React/React Native (`App.tsx`, `MessageCard`, `Modals`, `interactive-pressable.tsx`), warna tema Terang/Gelap, CSS/Tailwind, ukuran font, ikon Lucide, maupun kurva animasi Reanimated.
2. **Fitur & Logika Bisnis Aplikasi:**
   - Menambah fitur baru di layar chat/kontak, memperbaiki bug interaksi, menambah filter kategori, mengubah perilaku pencarian, atau menambah validasi form.
3. **Modul Bersama (`/shared`):**
   - Mengubah atau menambah aturan *Smart Parser* (`shared/parser.ts`, misal perintah slash baru selain `/todo`, `/ide`, `/code`), mengubah format pratinjau pesan, atau memperbarui query Supabase di `shared/supabase.ts`.
4. **Database Lokal & Cloud:**
   - Menambah kolom/tabel baru di Supabase (`npm run db:push` lalu `npm run db:types`) serta menyesuaikan skema Dexie.js (`desktop/src/lib/db.ts`) atau tabel SQLite (`mobile/src/lib/sqlite-db.ts`), selama tidak mengganti paket native SQLite-nya.
5. **Library JavaScript Murni (Pure JS/TS):**
   - Menambah library npm murni JavaScript/TypeScript (contoh: utilitas tanggal, formatter markdown, state management) yang tidak memiliki folder kode native `android/`, `ios/`, atau addon C++ Node.

**Perintah Kirim OTA (Tanpa Build Ulang):**
```powershell
# Kirim OTA ke aplikasi Desktop (.exe Installer maupun Portable yang sudah terpasang)
npm run ota:desktop -- "Deskripsi perubahan Desktop"

# Kirim OTA ke HP Android (untuk .apk yang dibangun dari profil 'apk')
npm run ota:mobile -- --message "Deskripsi perubahan Android"

# Kirim OTA ke HP Android (untuk build profil 'production')
npm run ota:mobile:prod -- --message "Deskripsi perubahan produksi"
```

---

### B. Perubahan yang WAJIB Build Ulang Penuh (`.apk` Baru atau `.exe` Baru)
Paket OTA hanya memperbarui bundle kode JS/UI di atas mesin native yang sudah terpasang. Anda **wajib** membangun ulang binary (`.apk` atau `.exe`) apabila menyentuh lapisan native berikut:

#### 1. Kapan Android WAJIB Build `.apk` Ulang (`npm run build:mobile:apk`):
- Menambah, menghapus, atau meng-upgrade package yang memiliki **kode native Android** (Kotlin/Java/C++, misalnya menambah kamera native baru, notifikasi push native, Bluetooth, dsb.). *Cek cepat: jalankan `npx --yes @expo/agent-cli@latest status` di folder `mobile/` untuk melihat apakah permukaan native berubah.*
- Meng-upgrade versi **Expo SDK** atau **React Native**.
- Mengubah konfigurasi native di `mobile/app.json` atau `mobile/app.config.js`: nama aplikasi di launcher (`name`), ikon aplikasi (`icon` / `adaptiveIcon`), nama paket (`android.package`), izin sistem Android (`permissions`), atau daftar `plugins`.
- Menaikkan angka `"version"` utama di `mobile/app.json` (misal dari `"1.0.0"` ke `"1.1.0"`), karena `runtimeVersion` memakai kebijakan `"appVersion"` sehingga versi `"1.1.0"` dianggap sebagai runtime baru yang terpisah dari `"1.0.0"`.

#### 2. Kapan Windows Desktop WAJIB Build `.exe` Ulang (`npm run dist:desktop`):
- Mengubah kode **Proses Utama Electron atau Preload** (`desktop/electron/main.ts` atau `desktop/electron/preload.ts`), misalnya menambah handler `ipcMain` baru, mengubah menu System Tray, mengubah Global Shortcut `Ctrl+Shift+N`, atau mengubah skrip PowerShell Windows Hello.
- Meng-upgrade versi **Electron** di `package.json` atau menambah modul Node C++ native baru.
- Mengubah konfigurasi installer/metadata Windows di `desktop/electron-builder.yml` (seperti ikon `.exe`, `appId`, atau `productName`).
- Mengganti pasangan kunci kriptografi `VITE_DESKTOP_OTA_PUBLIC_KEY` / `DESKTOP_OTA_PRIVATE_KEY` atau menaikkan `DESKTOP_RUNTIME_VERSION` di `desktop/scripts/build-electron.mjs` & `publish-ota.mjs`.

---

### C. Bagaimana Pengguna Menerima Pembaruan
- **Di Desktop (`.exe`):** Aplikasi memeriksa paket baru secara otomatis **3 detik setelah dibuka**, setiap **30 menit**, saat tombol **Sinkronkan Ulang** ditekan, lewat klik kanan ikon **System Tray -> Periksa Pembaruan Aplikasi**, atau dari tombol di dalam modal **Keamanan**. Begitu paket terunduh & lolos verifikasi tanda tangan Ed25519, muncul pita hijau **`Pembaruan Desktop tersedia -> Muat Ulang Sekarang`** yang langsung memuat versi baru dalam `< 1 detik` tanpa perlu menutup jendela.
- **Di Android (`.apk`):** Aplikasi memeriksa server EAS Update secara otomatis saat dibuka, saat kembali aktif dari latar belakang, saat tombol **Sinkronkan** ditekan, atau lewat tombol **`Periksa Pembaruan OTA`** di modal **Keamanan**. Jika tersedia, pita **`Pembaruan OTA tersedia -> Muat Ulang`** muncul di bagian atas layar (atau otomatis aktif pada pembukaan aplikasi berikutnya).

---

## 4. Daftar Perintah Utama (Dari Root Folder `ChatPad/`)

| Kebutuhan | Perintah Terminal |
| --- | --- |
| Jalankan Desktop (Mode Dev) | `npm run dev:desktop` |
| Jalankan Mobile (Expo Go) | `npm run dev:mobile` (atau `npm run dev:mobile:clean` untuk bersihkan cache) |
| **Kirim Update OTA Desktop (Tanpa Build `.exe`)** | `npm run ota:desktop -- "Catatan perubahan"` |
| **Kirim Update OTA Android (Tanpa Build `.apk`)** | `npm run ota:mobile -- --message "Catatan perubahan"` |
| Build Ulang Installer & Portable `.exe` Desktop | `npm run dist:desktop` |
| Build Ulang File `.apk` Android di Cloud EAS | `npm run build:mobile:apk` |
| Cek Tipe & Unit Test `/shared` | `npm run typecheck:shared` / `npm run test:shared` |
| Push Migrasi SQL & Perbarui Tipe Supabase | `npm run db:push` / `npm run db:types` |

---

## 5. Ringkasan Sesi Terakhir & Status Akhir Proyek

- **File yang Diperbarui pada Sesi Terakhir:**
  - `mobile/src/components/message-card.tsx` & `desktop/src/components/MessageCard.tsx`: Memisahkan posisi balon pesan menjadi rata kiri untuk catatan utama (`!reply_to_id`) dan rata kanan untuk balasan/progres (`reply_to_id`).
  - `mobile/src/components/modals.tsx`, `mobile/App.tsx`, `desktop/src/components/Modals.tsx`, & `desktop/src/App.tsx`: Menambahkan menu aksi cepat kontak ala WhatsApp lewat tekan-lama di Android (`ContactContextMenuSheet`) serta klik-kanan / tombol `⋮` di Desktop (`ContactQuickActionsModal`) untuk Sematkan, Edit, Kunci/Buka Kunci (dengan verifikasi Biometrik/PIN), dan Hapus tanpa perlu masuk ke ruang kontak; mengubah layar awal Android ke daftar semua kontak; serta memperbaiki *lifecycle* keyboard native Android.
  - `DESIGN.md` & `PROJECT_STATE.md`: Mencatat aturan tata letak balon kiri/kanan, menu aksi cepat kontak, serta ukuran final artefak `.apk` (`96.43 MB`) dan `.exe` (`79.67 MB` / `79.27 MB`).
- **Migrasi Database / Variabel `.env`:** Tidak ada perubahan migrasi SQL atau kunci `.env` pada sesi ini.
- **Langkah Selanjutnya (Jika Ada Pengembangan Baru):**
  - Gunakan `npm run ota:mobile -- --message "..."` untuk pembaruan JS/UI Android tanpa build ulang `.apk`, dan `npm run ota:desktop -- "..."` untuk pembaruan UI Desktop tanpa build ulang `.exe`.

Seluruh spesifikasi Fase 1 hingga Fase 4, revisi kartu Multi-Item To-Do ala Poll WhatsApp, revisi animasi & perbaikan penuh keyboard Android, serta sistem pembaruan jarak jauh **OTA Android (EAS Update)** dan **Desktop Signed OTA + Updater** telah **100% tuntas**.
