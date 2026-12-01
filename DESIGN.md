# DESIGN.md: ChatPad Visual System & Purpose Log

## Design Read
Reading this as: personal cross-platform stream-notes workspace for an individual power user, in a tactile field-notebook messaging language, dial **ENERGY 1 / RHYTHM 2 / MOTION 2**.

## Three Dials
- **ENERGY: 1 (Calm)**: Ruang kerja harian untuk mencatat cepat via keyboard maupun sentuhan; permukaan tenang agar teks, checklist, dan blok kode menjadi fokus utama.
- **RHYTHM: 2 (Balanced)**: Struktur split-pane tetap konsisten dan dapat diprediksi, namun lima tipe kartu pesan (`note`, `todo`, `idea`, `code`, `link`) memiliki komposisi internal yang berbeda sesuai fungsinya.
- **MOTION: 2 (Tactile & Responsive)**: Transisi halaman geser horizontal UI-thread di Android (`Contacts <-> Chat` + swipe-back), kompresi taktil balon pesan (`scale: 0.978`), putaran 360 derajat ikon sinkronisasi saat aktif, serta efek hover/press pada seluruh tombol dan kontak; semuanya menghormati `prefers-reduced-motion: reduce` / `useReducedMotion()`.

## Color System (2 Core Surfaces + 1 Primary Accent + Semantic Status)
Seluruh pasangan warna teks dan latar belakang diuji memenuhi rasio kontras WCAG AA (>= 4.5:1) pada mode Terang maupun Gelap.

### Light Mode ("Ledger Paper")
- **Canvas Primary**: `#F6F5F0` (kertas buku catatan hangat netral yang tidak menyilaukan mata pada pemakaian lama)
- **Surface Elevated / Bubble**: `#FFFFFF` dengan garis batas `#DCD9D0`
- **Sidebar Surface**: `#EFECE4`
- **Ink Primary**: `#171A17` (rasio kontras > 14:1 di atas putih/kertas)
- **Ink Secondary**: `#4A524A` (rasio kontras > 7:1 di atas putih/kertas)
- **Primary Accent (Pine Ink)**: `#14634A` (hover `#0E4D39`, teks putih `#FFFFFF`, rasio kontras 7.1:1)

### Dark Mode ("Graphite Desk")
- **Canvas Primary**: `#121615`
- **Surface Elevated / Bubble**: `#1B211F` dengan garis batas `#2C3532`
- **Sidebar Surface**: `#161B19`
- **Ink Primary**: `#ECF0EE` (rasio kontras > 13:1)
- **Ink Secondary**: `#A3B0AA` (rasio kontras > 6.5:1)
- **Primary Accent ( Jade Signal )**: `#259D78` untuk fokus/aksen, tombol utama `#16795B` dengan teks `#FFFFFF` (rasio kontras 5.2:1)

### Semantic Status Tokens (Fungsional untuk Parser)
- **Urgent `/todo [!]`**: Light `#B42318` / Dark `#F97066` (menandai tugas prioritas tinggi secara instan)
- **Idea `/ide`**: Light `#9A5B00` / Dark `#F5B14C` (membedakan catatan eksplorasi ide dari tugas)
- **Code Block `/code`**: Permukaan selalu gelap `#141918` dengan teks `#E6ECEA` dan border `#2C3634` sesuai spesifikasi brief
- **Multi-Item To-Do Bubble (Poll-Style)**: Light `#E9F4EF` / Dark `#133328` dengan track bar progres per baris tugas (`#CBE4DB` / `#214B3C`) dan indikator isi `#14634A` / `#2DC08F` untuk menampilkan status penyelesaian beberapa tugas dalam satu balon pesan secara visual.

## Typography
- **UI & Note Body**: `'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif`
  - *Alasan*: Menyatu alami dengan Windows 10/11 tanpa bobot unduhan font eksternal, memiliki keterbacaan tinggi pada ukuran 14px-15px, serta merender emoji kontak secara tajam.
- **Monospace (`/code` & Slash Prefix)**: `'Cascadia Mono', 'Consolas', ui-monospace, monospace`
  - *Alasan*: Font monospace native Windows untuk keterbacaan indentasi kode dan penanda sintaks perintah `/todo`, `/ide`, `/code`.

## Identity Motif
- **Command Stream Strip**: Baris chip perintah taktil (`/todo`, `/todo [!]`, `/ide`, `/code`) berbentuk tombol tombol-ketik (`rounded-md`, border tegas) di atas kolom ketik, dipadukan dengan format pesan ber-timestamp ringkas di sudut kanan bawah tiap entri.

## One-Line Decision Log (R-31 & Purpose-Gate)
- **Layout Split-Pane & Contacts-First Mobile**: Memisahkan navigasi ruang/kontak di kiri (320px) dari aliran pesan aktif di kanan pada Desktop, serta membuka daftar semua kontak terlebih dahulu di Android dengan dukungan aksi cepat tekan-lama/klik-kanan (Sematkan, Edit, Kunci, Hapus) tanpa perlu masuk ke ruang.
- **Bubble Dialogue Alignment (Kiri untuk Catatan, Kanan untuk Balasan)**: Catatan utama (`reply_to_id === null`) ditempatkan di sisi kiri dengan sudut ekor kiri-atas tegas, sedangkan pesan balasan/progres (`reply_to_id !== null`) ditempatkan di sisi kanan dengan sudut ekor kanan-atas dan aksen permukaan lembut agar dialog progres dengan diri sendiri terbaca sekilas.
- **Color Palette (Pine Ink di atas Ledger Paper / Graphite Desk)**: Memberi karakter buku catatan kerja pribadi yang hangat dan tenang sekaligus menjaga asosiasi ruang chat ala WhatsApp tanpa meniru palet hijau neon WhatsApp.
- **Border Radius Hierarchy**: `rounded-md` (6px) untuk chip perintah dan blok kode, `rounded-lg` (8px) untuk tombol dan input, `rounded-xl` (12px) untuk balon pesan dan dialog agar hierarki kontainer vs kontrol terlihat jelas (bukan serba kapsul/pill).
- **Shadows (R-12)**: Hanya digunakan pada dialog modal (`shadow-xl`) dan kartu pesan yang sedang disorot untuk menandai elevasi lapisan di atas stream datar.
- **Icons (`lucide-react`, R-04)**: Diminta secara eksplisit oleh spesifikasi teknis user dan dibatasi ketat hanya untuk aksi fungsional pesan/keamanan (Pin, Lock, Search, Copy, Send, Reply, Forward, Edit, Trash, Sun/Moon, Shield) dengan label aksesibel pada setiap kontrol.
- **Badges (R-09)**: Hanya digunakan untuk status data nyata (`Prioritas` pada `/todo [!]`, `Ide` pada `/ide`, penghitung `/todo` aktif pada kontak, indikator `diedit`, dan status koneksi sinkronisasi).
- **Motion (R-19)**: Transisi pegas UI-thread pada perpindahan layar Android (`damping: 32, stiffness: 360, mass: 0.9`), kompresi sentuh balon pesan dan baris kontak ala WhatsApp, indikator putar kontinu pada tombol sinkronisasi dengan penyelesaian putaran 360 derajat, serta umpan balik hover/active pada seluruh tombol; nonaktif otomatis saat `prefers-reduced-motion: reduce` / `useReducedMotion()` aktif.
