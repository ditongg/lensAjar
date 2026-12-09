# LensAjar — Core Microservice

Microservice inti untuk LensAjar: menerima hasil pemindaian objek (nama objek
atau foto kamera) lalu mengembalikan kandidat topik belajar lintas mata
pelajaran, video pembelajaran, FAQ konseptual, sesi tanya-jawab AI, dan konten
belajar yang dipersonalisasi per topik.

## Arsitektur singkat

```
Client (mobile app)
      |
      v
Cloudflare Tunnel (imut.stei.site/api/*)
      |
      v
Nginx gateway (rate limiting)  --  container "lensajar-gateway"
      |
      v
Docker container "lensajar-core" (port 80 internal, di STB)
      |
      v
Integration-service (di luar STB, laptop/jaringan yang sama saat demo)
      |              \
      v               v
  NobarIlmu API    PahamIn API
```

Service ini merepresentasikan bounded context **Core Subdomain** dari model
DDD LensAjar: menerima input objek hasil scan, memetakannya ke kandidat topik
lintas pelajaran, menyediakan konten belajar yang dipersonalisasi per topik,
dan menjembatani dua layanan partner eksternal lewat `integration-service`:

- **NobarIlmu** — video pembelajaran per objek/topik (kurasi + fallback
  YouTube milik NobarIlmu sendiri saat topik belum ada di katalog kurasi mereka).
- **PahamIn** — FAQ konseptual statis (Bagian A) dan sesi belajar AI bebas
  tanya dengan kuota harian dan checkpoint pemahaman (Bagian B).

`integration-service` **sengaja dijalankan di luar STB** (mis. di laptop,
tersambung ke jaringan yang sama saat demo), sesuai ketentuan rubrik bahwa
layanan integrasi harus berada di luar STB. Detail lengkap kontraknya ada di
[`integration-service/README.txt`](./integration-service/README.txt).

## Menjalankan

```bash
docker compose up -d --build
```

Ini menjalankan dua container:
- `lensajar-core` — service Node/Express inti (lihat `src/server.js`), hanya
  `expose` secara internal (`PORT=80`), tidak membuka port ke luar langsung.
- `gateway` — Nginx (`nginx/nginx.conf`) yang membuka port `80:80` ke luar,
  melakukan rate limiting (`10r/s` untuk endpoint umum, `2r/s` untuk endpoint
  berat seperti `/api/scan`), dan meneruskan trafik ke `lensajar-core`.

`integration-service` dijalankan terpisah (`npm start` di folder
`integration-service/`), biasanya di laptop pada port `4001`. `src/server.js`
memanggilnya lewat `INTEGRATION_SERVICE_URL`/`INTEGRATION_API_KEY` (lihat
Environment Variables di bawah) — kalau belum dikonfigurasi, fitur video dan
FAQ/sesi AI akan otomatis nonaktif (`status: "disabled"`) tanpa membuat
`/api/scan` gagal.

## Environment Variables

Di-set lewat `docker-compose.yml` (atau `.env` yang dibaca docker compose):

| Variabel | Wajib? | Keterangan |
|---|---|---|
| `PORT` | tidak | Port internal container, default `80`. |
| `API_KEY` | tidak | Key tunggal lama, default `lensajar-demo-key` (lihat catatan keamanan di bawah). |
| `API_KEYS` | tidak | Key per kelompok, format `nama:key,nama2:key2`. Dipakai bersamaan dengan `API_KEY` lama. |
| `GEMINI_API_KEY` | untuk fitur AI | Dipakai untuk pengenalan objek dari foto (`/api/scan/image`), topik untuk objek di luar katalog, dan pembuatan konten belajar AI (`/api/content/:topic`). Tanpa ini, fitur-fitur tsb mengembalikan 404/503, bukan error fatal. |
| `GEMINI_MODEL` | tidak | Default `gemini-3.5-flash-lite`. |
| `GEMINI_FALLBACK_MODEL` | tidak | Model cadangan jika model utama gagal. |
| `INTEGRATION_SERVICE_URL` | untuk fitur integrasi | Base URL `integration-service`, mis. `http://172.20.10.6:4001`. |
| `INTEGRATION_API_KEY` | untuk fitur integrasi | Header `x-api-key` yang dikirim ke `integration-service`. |

> **Catatan keamanan**: saat ini `API_KEY` masih di-hardcode sebagai nilai
> default di `docker-compose.yml` (`API_KEY=lensajar-demo-key`). Untuk
> deployment yang lebih rapi, pindahkan ke file `.env` yang tidak di-commit
> dan referensikan sebagai `${API_KEY}` saja.

## Autentikasi

Semua endpoint di bawah `/api/` selain `/api/health`, `/api/docs`, dan `/api`
membutuhkan header:

```
x-api-key: <API_KEY atau salah satu value di API_KEYS>
```

## Endpoints

### `GET /api/health`
Health check, tanpa autentikasi. Dipakai Cloudflare Tunnel / uptime checks.

**Response**
```json
{ "status": "ok", "service": "lensajar-core", "vision": true, "time": "2026-12-09T09:00:00.000Z" }
```

### `GET /api/docs`
Dokumentasi HTML ringkas yang di-serve langsung oleh server (lihat juga
`GET /api` yang redirect ke sini).

### `POST /api/scan`
Mengirim nama objek hasil deteksi (teks), menerima kandidat topik lintas
pelajaran plus video pembelajaran terkait.

**Headers**: `x-api-key: <key>`

**Body**
```json
{ "object": "apel" }
```

**Response**
```json
{
  "object": "apel",
  "detected": { "id": "apel", "name": "Apel", "emoji": "🍎" },
  "candidate_topics": [
    { "subject": "Biologi", "topic": "Fotosintesis & struktur buah" },
    { "subject": "Matematika", "topic": "Pecahan & pembagian (potong apel)" }
  ],
  "videos": [ { "title": "...", "url": "...", "...": "..." } ],
  "videos_youtube": [ { "title": "...", "url": "...", "...": "..." } ],
  "youtube_status": "ok",
  "videos_status": "ok"
}
```

Objek di luar katalog tetap dijawab (topik dibuatkan oleh Gemini) selama
`GEMINI_API_KEY` tersedia; kalau tidak, responnya `404` berisi daftar
`known_objects`.

`videos` = video yang sudah dikurasi NobarIlmu. `videos_youtube` = video
YouTube yang **belum dikurasi**, dikembalikan NobarIlmu sendiri sebagai
fallback ketika katalog kurasi mereka belum punya video untuk topik
tersebut (bukan logika buatan LensAjar). `videos_status`/`youtube_status`
bernilai `"ok" | "disabled" | "unavailable"` agar UI tetap bisa menampilkan
hasil lain walau integration-service/NobarIlmu sedang bermasalah.

### `POST /api/scan/image`
Mengirim foto kamera (base64), menerima objek utama yang terdeteksi plus
kandidat topik lintas pelajaran dan video terkait — format response sama
seperti `/api/scan` ditambah field `confidence`.

**Headers**: `x-api-key: <key>`

**Body**
```json
{ "image": "<base64 JPEG>", "mimeType": "image/jpeg" }
```

Error khas: `413` (foto > ~3MB), `422` (benda tidak jelas di foto), `503`
(Gemini belum dikonfigurasi di server).

### `GET /api/faq?topic=`
FAQ konseptual statis dari PahamIn (Bagian A), dipanggil server-ke-server
lewat `integration-service`.

**Headers**: `x-api-key: <key>`

**Response**
```json
{ "topic": "fotosintesis", "items": [ { "q": "...", "a": "..." } ], "status": "ok" }
```

Topik yang belum punya Q&A di PahamIn bukan dianggap error — `items` kosong
dengan `status: "ok"`.

### `POST /api/tanya`
Memulai sesi belajar AI bebas-tanya (PahamIn Bagian B). Kuota: 5x/hari per
`externalUserId` (device anonim), 100x/hari per kelompok.

**Headers**: `x-api-key: <key>`

**Body**
```json
{ "externalUserId": "device-abc123", "topic": "rekursi", "question": "Apa itu rekursi?" }
```

**Response**
```json
{ "ok": true, "data": { "session_id": "...", "explanation": "...", "attempts_left": 3 } }
```

### `POST /api/tanya/:id/ringkasan`
Mengirim ringkasan pemahaman siswa sebagai checkpoint wajib (maks 3 kali
percobaan) sebelum sesi dianggap "paham".

**Body**: `{ "externalUserId": "...", "summary": "..." }`

**Response**
```json
{ "ok": true, "data": { "passed": true, "status": "UNLOCKED", "final_result": "..." } }
```

### `GET /api/tanya/:id?externalUserId=`
Mengambil detail/riwayat sebuah sesi tanya-AI.

### `GET /api/content/:topic`
Mengambil konten belajar yang dipersonalisasi untuk sebuah topik. `:topic`
boleh berupa id modul katalog (mis. `fotosintesis`) atau judul topik hasil
AI. Untuk topik hasil AI (id berawalan `ai-...`), materi dibuat on-demand
oleh Gemini saat pertama dibuka lalu disimpan di cache in-memory. Query
opsional: `?title=&subject=&level=&object=` (dipakai saat topik belum pernah
diakses, supaya AI punya konteks).

**Headers**: `x-api-key: <key>`

**Response**
```json
{
  "topic": "Fotosintesis & struktur buah",
  "summary": "Materi tentang bagaimana tumbuhan menghasilkan makanan lewat fotosintesis.",
  "level": "SMP",
  "lesson": [ { "heading": "...", "body": "..." } ],
  "keyPoints": ["..."],
  "activity": "...",
  "quiz": [ { "q": "...", "options": ["A","B","C","D"], "answer": 0 } ],
  "resources": [ { "title": "Wikipedia: ...", "url": "..." } ]
}
```

### Kode status umum

| Status | Arti |
|---|---|
| 400 | Body tidak lengkap (mis. `object`/`image`/`externalUserId` kosong) |
| 401 | Header `x-api-key` salah / tidak ada |
| 404 | Objek / topik tidak ditemukan |
| 413 | Foto terlalu besar |
| 422 | Benda di foto tidak jelas |
| 503 | Pengenalan foto (Gemini) belum aktif di server |

## Integrasi dengan partner (NobarIlmu & PahamIn)

LensAjar tidak memanggil API NobarIlmu/PahamIn secara langsung dari
`src/server.js`. Semua panggilan ke kedua partner itu lewat
`integration-service` (lihat `src/integrationClient.js` sebagai client-nya),
yang dijalankan di luar STB sesuai ketentuan rubrik. Lihat
[`integration-service/README.txt`](./integration-service/README.txt) untuk:

- kontrak endpoint lengkap ke NobarIlmu dan PahamIn,
- cara menjalankan `integration-service` secara terpisah,
- status/kesepakatan dengan masing-masing tim partner.

## Akses publik

Service ini diekspos lewat Cloudflare Tunnel (tanpa open port langsung ke
STB) pada:

```
https://imut.stei.site/api/
```

## Deployment

- Dijalankan sebagai dua container Docker di STB kelompok: `lensajar-core`
  (resource dibatasi `mem_limit: 256m`, `cpus: 0.5`) dan `gateway`/Nginx
  (`mem_limit: 64m`, `cpus: 0.25`).
- `restart: unless-stopped` pada kedua container agar otomatis jalan lagi
  jika STB restart.
- Rate limiting di level gateway (`nginx/nginx.conf`): 10 request/detik untuk
  endpoint umum, 2 request/detik untuk endpoint berat (`/api/scan`,
  `/api/content/`), aware terhadap IP asli client di balik Cloudflare
  (`$http_cf_connecting_ip`).

## Struktur folder

```
.
├── src/                    # Core microservice (Node/Express)
│   ├── server.js           # Semua route /api/*
│   ├── integrationClient.js# Client ke integration-service
│   ├── nobar.js            # (katalog objek & util terkait video)
│   └── pahamin.js
├── integration-service/    # Dijalankan TERPISAH, di luar STB
│   ├── server.js           # Endpoint /videos, /faq, /sesi, ...
│   ├── nobar.js             # Adapter ke API NobarIlmu
│   └── pahamin.js           # Adapter ke API PahamIn
├── nginx/nginx.conf        # Gateway + rate limiting
├── docker-compose.yml      # lensajar-core + gateway
├── mobile/                 # Aplikasi React Native/Expo (lihat mobile/README.md)
└── Dockerfile
```
