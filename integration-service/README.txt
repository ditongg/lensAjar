LensAjar — Integration Service
================================

Layanan integrasi LensAjar ke dua partner eksternal: NobarIlmu (video
pembelajaran) dan PahamIn (FAQ konseptual + sesi belajar AI).

KENAPA SERVICE INI TERPISAH DARI STB
-------------------------------------
Sesuai ketentuan rubrik TST-5 ("layanan integrasi harus berada di luar STB"),
service ini SENGAJA tidak dijalankan sebagai container di STB bersama
`lensajar-core`. Service ini dijalankan di laptop (atau mesin lain di luar
STB), biasanya di jaringan yang sama dengan STB saat demo.

Alasan teknis tambahan: API key ke NobarIlmu dan PahamIn hanya pernah
disimpan di `.env` service ini. Key tersebut TIDAK PERNAH dikirim ke
aplikasi mobile maupun ke core server LensAjar di STB — core server hanya
tahu `INTEGRATION_API_KEY` (key internal LensAjar sendiri untuk memanggil
service ini), bukan key asli NobarIlmu/PahamIn.

  Mobile app --> lensajar-core (STB) --> integration-service (laptop) --> NobarIlmu / PahamIn
                 [INTEGRATION_API_KEY]    [NOBAR_API_KEY / PAHAMIN_API_KEY]


CARA MENJALANKAN
-----------------
1. Masuk ke folder ini:
     cd integration-service

2. Install dependency (sekali saja, atau setelah package.json berubah):
     npm install

3. Buat file `.env` di folder ini (JANGAN di-commit ke git — tambahkan ke
   .gitignore kalau belum ada) berisi:

     PORT=4001
     INTEGRATION_API_KEY=<key internal LensAjar, bebas ditentukan sendiri>

     NOBAR_API_URL=https://kelompokfarizriko.stei.site/api
     NOBAR_API_KEY=<key dari kelompok Farizriko (NobarIlmu)>

     PAHAMIN_API_URL=https://sakitkepala.stei.site/api/public/v1
     PAHAMIN_API_KEY=<key dari kelompok SakitKepala/PahamIn, kode kelompok K02>

4. Jalankan:
     npm start

   Kalau berhasil akan muncul:
     integration-service listening on port 4001

5. Di STB, pastikan `.env` lensajar-core menunjuk ke mesin ini:
     INTEGRATION_SERVICE_URL=http://<ip-laptop-ini>:4001
     INTEGRATION_API_KEY=<key internal yang SAMA dengan langkah 3>

   Karena IP laptop bisa berubah tiap pindah jaringan, nilai
   INTEGRATION_SERVICE_URL ini perlu dicek ulang tiap kali setup jaringan
   demo berubah.


ENDPOINT YANG DISEDIAKAN SERVICE INI
--------------------------------------
Semua endpoint di bawah (kecuali /health) butuh header:
  x-api-key: <INTEGRATION_API_KEY>

GET /health
  Tanpa auth. Response: { "status": "ok" }

GET /videos?object=<nama>&topic=<opsional>
  Mengambil video dari NobarIlmu untuk sebuah objek/topik.
  Response:
    {
      "object": "...",
      "curated": [ { id, title, url, thumbnail, durationSec, curated:true,
                     classTitle, category } ],
      "youtube": [ { id, title, url, thumbnail, durationSec, curated:false,
                     channel } ],
      "youtubeStatus": "ok" | "cache" | "off" | "unavailable",
      "status": "ok" | "disabled" | "unavailable"
    }
  Catatan: "youtube" adalah video YANG BELUM DIKURASI, dikembalikan
  NobarIlmu sendiri sebagai fallback kalau katalog kurasi mereka belum
  menjangkau topik tsb — bukan logika buatan LensAjar.

GET /faq?topic=<nama topik>
  Q&A konseptual statis dari PahamIn (Bagian A).
  Response: { "topic": "...", "items": [ { question, answer } ], "status": "ok" }
  Topik tanpa Q&A bukan error — items kosong, status tetap "ok".

POST /sesi
  Body: { "externalUserId": "...", "topic": "...", "question": "..." }
  Memulai sesi belajar AI bebas-tanya (PahamIn Bagian B). Memotong kuota
  harian (5x/hari per externalUserId, 100x/hari per kelompok) kalau berhasil.
  Response: { "ok": true, "data": { session_id, explanation, attempts_left } }
            atau { "ok": false, "code": "..." } kalau gagal.

POST /sesi/:id/checkpoint
  Body: { "externalUserId": "...", "summary": "..." }
  Mengirim ringkasan pemahaman siswa sebagai checkpoint wajib (maks 3
  percobaan). TIDAK memotong kuota — boleh diulang sampai attempts habis.
  Response: { "ok": true, "data": { passed, status, final_result? } }

GET /sesi/:id?externalUserId=...
  Detail satu sesi (status terbaru + final_result kalau sudah UNLOCKED).

GET /sesi?externalUserId=...
  Riwayat maks 50 sesi terbaru milik satu externalUserId.


KONTRAK KE API PARTNER (DIPANGGIL OLEH SERVICE INI)
-----------------------------------------------------

== NobarIlmu (kelompok Farizriko) ==
  GET {NOBAR_API_URL}/videos/related?q=...&topic=...&limit=...
    q     : kata kunci utama, wajib, 2-60 karakter
    topic : judul topik lebih spesifik, opsional
    limit : jumlah maks video YouTube, opsional, 1-8 (default 8)
  Auth: header X-API-Key
  Response: { data: { curated: [...], youtube: [...], youtubeStatus } }
  Catatan kuota: hasil YouTube di-cache 24 jam per kata kunci di sisi
  mereka, kuota ~99 kata kunci baru/hari — makanya service ini JUGA
  menyimpan cache sendiri (10 menit untuk hasil berisi, 2 menit untuk hasil
  kosong, 20 detik kalau NobarIlmu sedang unavailable) supaya tidak boros
  kuota mereka kalau user scan ulang objek yang sama berkali-kali.

== PahamIn (kelompok SakitKepala, K02) ==
  Bagian A (Q&A, baca saja):
    GET {PAHAMIN_API_URL}/qa?topic=...&limit=6
    Auth: header X-API-Key
    Topik dicocokkan persis (tidak peka huruf besar/kecil).

  Bagian B (sesi belajar AI):
    POST {PAHAMIN_API_URL}/sessions
      Body: { external_user_id, topic, question }
      Response awal: status LOCKED + explanation
    POST {PAHAMIN_API_URL}/sessions/{id}/checkpoint
      Body: { external_user_id, summary }
      Maks 3 percobaan; lolos -> status UNLOCKED + final_result
    GET {PAHAMIN_API_URL}/sessions/{id}?external_user_id=...
    GET {PAHAMIN_API_URL}/sessions?external_user_id=...

    external_user_id = ID anonim perangkat yang kita buat & simpan sendiri
    (lihat mobile/src/services/ApiService.js) — BUKAN akun PahamIn, bukan
    email/nama asli pengguna.

    Error bisnis dari PahamIn dicocokkan lewat `code` di body
    `{"detail": {"code": "...", "message": "..."}}`, bukan lewat teks
    message-nya (sesuai panduan integrasi mereka).

    Timeout sesi: 35-60 detik (memanggil AI), TIDAK di-cache, TIDAK diulang
    otomatis kalau timeout (sesi mungkin sudah terbentuk di sisi PahamIn —
    makanya ada GET /sesi/:id untuk cek ulang tanpa bikin sesi baru).

Status propagasi: setiap lapisan (PahamIn/NobarIlmu -> integration-service
-> lensajar-core -> mobile) meneruskan status "ok" | "disabled" |
"unavailable" apa adanya, supaya kegagalan satu partner TIDAK PERNAH
membuat seluruh request /api/scan di core server gagal total — fitur yang
terdampak saja yang menunjukkan status tsb ke pengguna.


KEAMANAN
--------
- `.env` folder ini JANGAN PERNAH di-commit ke git (isi: NOBAR_API_KEY,
  PAHAMIN_API_KEY, INTEGRATION_API_KEY — ketiganya rahasia).
- Key NobarIlmu/PahamIn hanya ada di file ini, tidak pernah diteruskan ke
  mobile app atau ke core server (core server hanya kenal
  INTEGRATION_API_KEY, key internal LensAjar sendiri).
- Kalau perlu share repo publik, pastikan `.gitignore` di root maupun di
  folder ini meng-exclude `.env`.


STATUS SAAT INI
----------------
Terverifikasi end-to-end (9 Desember 2026) langsung ke API asli kedua
partner (bukan mock): /videos, /faq, /sesi (POST), /sesi/:id/checkpoint
semuanya mengembalikan data nyata dari NobarIlmu dan PahamIn.

Lihat KESEPAKATAN_PARTNER.md untuk ringkasan kesepakatan resmi dengan
masing-masing tim partner.
