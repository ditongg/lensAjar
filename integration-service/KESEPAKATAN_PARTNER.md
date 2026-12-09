# Kesepakatan Integrasi Partner — LensAjar

Dokumen ini merangkum kesepakatan teknis antara **LensAjar** dan dua
kelompok partner yang API-nya dikonsumsi lewat `integration-service`.
Tujuannya: jejak tertulis tentang kontrak apa yang disepakati, siapa yang
bertanggung jawab atas apa, dan sejak kapan berlaku — sesuai ketentuan
rubrik bahwa integrasi lintas kelompok harus didokumentasikan.

> **Catatan jujur**: dokumen ini ditulis berdasarkan kontrak API yang
> sudah berjalan dan terverifikasi (lihat komentar di
> `integration-service/nobar.js` dan `pahamin.js`, yang menyebutkan
> tanggal pembaruan kontrak masing-masing per 9 Desember 2026). Kalau
> ternyata ada kesepakatan tertulis terpisah (chat grup, dokumen bersama)
> dengan masing-masing tim, sebaiknya dilampirkan juga sebagai bukti
> pendukung di sini.

---

## 1. NobarIlmu (Kelompok Farizriko)

| | |
|---|---|
| **Layanan yang dikonsumsi** | Video pembelajaran terkait objek/topik |
| **Base URL** | `https://kelompokfarizriko.stei.site/api` |
| **Endpoint** | `GET /videos/related?q=&topic=&limit=` |
| **Autentikasi** | Header `X-API-Key` |
| **Konsumen di sisi kami** | `integration-service/nobar.js`, dipanggil dari `lensajar-core` via `/api/scan` dan `/api/scan/image` |

**Kontrak data:**
- `q` (wajib, 2-60 karakter): kata kunci utama — kami isi dari nama objek hasil scan.
- `topic` (opsional): judul topik lebih spesifik, mempertajam hasil pencarian.
- `limit` (opsional, 1-8): jumlah maksimal video YouTube fallback.
- Response berisi dua kelompok video:
  - `curated[]` — video yang sudah lolos proses kurasi NobarIlmu.
  - `youtube[]` — video YouTube pendukung yang **belum dikurasi**, dikirim
    NobarIlmu sendiri sebagai fallback ketika topik belum tercakup katalog
    kurasi mereka. Ini perilaku resmi dari sisi NobarIlmu, bukan buatan
    LensAjar.
  - `youtubeStatus`: status subsistem YouTube di sisi mereka
    (`ok`/`cache`/`off`/`unavailable`) — curated tetap dikirim normal
    walau subsistem ini bermasalah.

**Kesepakatan kuota & caching:**
- Hasil YouTube di-cache 24 jam per kata kunci di sisi NobarIlmu.
- Kuota kata kunci baru YouTube: ±99 kata kunci/hari (sisi NobarIlmu).
- Untuk menghormati kuota ini, LensAjar **juga** melakukan caching di
  `integration-service` (10 menit untuk hasil berisi, 2 menit untuk hasil
  kosong, retry cepat 20 detik saat mereka down) — jadi scan ulang objek
  yang sama dalam waktu dekat tidak memanggil API mereka berulang kali.

**Penanganan kegagalan:** kalau NobarIlmu tidak terjangkau, `/api/scan`
TETAP merespons (topik & materi tetap muncul), hanya bagian video yang
menunjukkan `status: "unavailable"`.

---

## 2. PahamIn (Kelompok SakitKepala, K02)

| | |
|---|---|
| **Layanan yang dikonsumsi** | (A) FAQ konseptual statis, (B) sesi belajar AI bebas-tanya |
| **Base URL** | `https://sakitkepala.stei.site/api/public/v1` |
| **Autentikasi** | Header `X-API-Key` |
| **Konsumen di sisi kami** | `integration-service/pahamin.js`, dipanggil dari `lensajar-core` via `/api/faq` dan `/api/tanya*` |

### Bagian A — Q&A konseptual
- `GET /qa?topic=&limit=6` — maks 6 pasangan tanya-jawab per topik.
- Topik dicocokkan persis (tidak peka huruf besar/kecil, spasi dirapikan).
- Topik yang belum punya Q&A **bukan error** — balas `items: []`,
  `status: "ok"`.

### Bagian B — Sesi belajar AI bebas-tanya
Alur yang disepakati:
1. `POST /sessions` — mulai sesi baru dengan `external_user_id`, `topic`,
   `question`. Status awal `LOCKED` + `explanation` dari AI. Memotong 1
   kuota harian jika berhasil (HTTP 201).
2. Siswa menulis ringkasan pemahamannya sendiri.
3. `POST /sessions/{id}/checkpoint` — kirim `summary`, maksimal **3 kali
   percobaan**. Checkpoint **tidak** memotong kuota harian.
4. Lolos checkpoint → status `UNLOCKED` + `final_result` terisi.

**Kuota yang disepakati:**
- 5 sesi/hari per `external_user_id` (perangkat anonim).
- 100 sesi/hari per kelompok (LensAjar).
- Reset kuota: 00:00 WIB.

**Identitas pengguna:** `external_user_id` adalah ID anonim yang dibuat dan
disimpan sendiri oleh aplikasi LensAjar per perangkat (lihat
`mobile/src/services/ApiService.js`) — **bukan** akun PahamIn, dan tidak
pernah berisi email/nama asli pengguna. Ini sudah sesuai arahan privasi
dari tim PahamIn.

**Penanganan error:** error bisnis dari PahamIn dicocokkan lewat `code` di
`{"detail": {"code": "...", "message": "..."}}`, **bukan** lewat teks
`message` (sesuai panduan integrasi resmi mereka — message bisa berubah
sewaktu-waktu, code tidak).

**Timeout & retry:** endpoint sesi memanggil AI sehingga lebih lambat
(35-60 detik). Kami **tidak** melakukan auto-retry saat timeout, karena
sesi mungkin sudah terbentuk di sisi PahamIn — sebagai gantinya kami
sediakan `GET /sessions/{id}` untuk mengecek ulang tanpa membuat sesi baru.

---

## 3. Prinsip umum yang disepakati dengan kedua partner

- **Key tidak pernah bocor ke client**: `NOBAR_API_KEY` dan
  `PAHAMIN_API_KEY` hanya ada di `.env` milik `integration-service`
  (dijalankan di luar STB), tidak pernah dikirim ke aplikasi mobile atau
  disimpan di core server STB.
- **Resiliensi**: kegagalan salah satu partner tidak boleh membuat fitur
  inti LensAjar (`/api/scan`) gagal total. Setiap lapisan meneruskan status
  (`ok`/`disabled`/`unavailable`) apa adanya ke lapisan berikutnya.
- **Caching menghormati kuota partner**: LensAjar tidak memanggil ulang
  API partner untuk request yang identik dalam window waktu singkat.

## 4. Status verifikasi

| Partner | Endpoint diuji | Tanggal | Hasil |
|---|---|---|---|
| NobarIlmu | `/videos/related` | 9 Des 2026 | ✅ Data video asli (curated + youtube fallback) berhasil diterima |
| PahamIn (A) | `/qa` | 9 Des 2026 | ✅ FAQ asli berhasil diterima |
| PahamIn (B) | `/sessions`, `/sessions/{id}/checkpoint` | 9 Des 2026 | ✅ Sesi AI asli berhasil dibuat & di-unlock |

---

*Dokumen ini dikelola bersama kode di `integration-service/` — kalau
kontrak API salah satu partner berubah, perbarui juga bagian terkait di
dokumen ini.*
