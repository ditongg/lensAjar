const express = require("express");
const integration = require("./integrationClient");
const app = express();
app.use(express.json({ limit: "6mb" }));

const PORT = process.env.PORT || 80;
const API_KEY = process.env.API_KEY || "lensajar-demo-key";

// Key per kelompok: API_KEYS="nama:key,nama2:key2" (key disimpan sebagai hash).
// API_KEY lama tetap berlaku dengan nama "default".
const crypto = require("crypto");
const hashKey = (k) => crypto.createHash("sha256").update(String(k)).digest("hex");
const CLIENTS = new Map();
CLIENTS.set(hashKey(API_KEY), "default");
for (const pair of (process.env.API_KEYS || "").split(",")) {
  const i = pair.indexOf(":");
  const name = pair.slice(0, i).trim();
  const key = pair.slice(i + 1).trim();
  if (i > 0 && name && key) CLIENTS.set(hashKey(key), name);
}

// --- "Domain data" untuk Tugas 2/3 (LensAjar core service) ---
// Disinkronkan dengan katalog cadangan offline yang dipakai mobile app
// (mobile/src/lib/catalog.js) supaya hasil dari server sama persis
// dengan yang dilihat user walau server sedang mati (mode offline).
// Di DDD ini mewakili subdomain Object Recognition (OBJECTS) dan
// Curriculum/Content (MODULES).
//
// MIGRASI KE DATABASE (SQLite): OBJECTS & MODULES sekarang disimpan di
// data/lensajar.db, bukan lagi hardcoded di sini. Saat server start,
// db.js akan mengisi database ini dari src/seedData.js HANYA kalau
// tabelnya masih kosong (seed sekali di awal), lalu kita load isinya
// ke memori di bawah ini. Seluruh kode di bawah (findObject, findModule,
// mergeTopics, dan semua route) TIDAK berubah sama sekali — mereka tetap
// bekerja di atas array in-memory OBJECTS/MODULES seperti sebelumnya.
const { seedIfEmpty, loadObjects, loadModules } = require("./db");
const seed = require("./seedData");
seedIfEmpty(seed.OBJECTS, seed.MODULES);

const OBJECTS = loadObjects();
const MODULES = loadModules();

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/\s+/g, " ").trim();

function findModule(key) {
  const k = norm(key);
  return MODULES.find((m) => m.id === k || norm(m.title) === k) || null;
}

function findObject(label, { exactOnly = false } = {}) {
  const q = norm(label);
  if (!q) return null;
  const exact = (o) => o.id === q.replace(/ /g, "-") || norm(o.name) === q || o.aliases.includes(q);
  const loose = (o) => q.includes(norm(o.name)) || o.aliases.some((a) => q.includes(a));
  return OBJECTS.find(exact) || (exactOnly ? null : OBJECTS.find(loose)) || null;
}

// ===================================================================
// Pengenalan objek dari FOTO (vision AI) + rekomendasi lintas mapel
// -------------------------------------------------------------------
// Memakai Gemini API (REST, tanpa library tambahan; Node 18 sudah punya
// fetch). Isi GEMINI_API_KEY di docker-compose.yml / environment.
// Kalau key kosong, endpoint foto membalas 503 dan aplikasi mobile
// otomatis beralih ke "pilih/ketik nama benda" secara manual.
// ===================================================================
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

// Mapel yang dikenali aplikasi (warna & ikon ada di mobile/src/lib/theme.js)
const SUBJECTS = ["Matematika", "Fisika", "Biologi", "Kimia", "PJOK", "IPS", "Bahasa Indonesia", "Bahasa Inggris", "Seni Budaya"];

const slug = (s) => norm(s).replace(/ /g, "-").replace(/-+/g, "-").slice(0, 60);

// Cache sederhana di memori supaya topik AI yang sama tidak dibuat ulang
const AI_CONTENT = new Map(); // id -> konten modul
const AI_TOPIC_META = new Map(); // id -> { title, subject, level, minutes, reason, object }
const remember = (map, key, value, max = 500) => {
  if (map.size >= max) map.delete(map.keys().next().value);
  map.set(key, value);
};

// Materi lengkap (bacaan panjang per bagian) dibuat AI, ditampilkan SEBELUM ringkasan.
const LESSON_RULES = `"lesson" berisi 5 sampai 6 bagian materi yang BENAR-BENAR rinci, urut dari dasar ke lanjut, seperti buku pelajaran:
pengertian, bagian atau unsur penting, cara kerja atau prosesnya langkah demi langkah, contoh nyata di sekitar siswa, rumus atau aturan (kalau ada), dan kesalahpahaman yang sering terjadi.
Tiap bagian: {"heading":"judul bagian","body":"3 sampai 5 kalimat penjelasan, sekitar 60 sampai 120 kata, teks biasa tanpa markdown"}.`;

const cleanLesson = (raw) =>
  (Array.isArray(raw) ? raw : [])
    .map((x) => ({ heading: String(x?.heading || "").trim().slice(0, 80), body: String(x?.body || "").trim().slice(0, 900) }))
    .filter((x) => x.heading && x.body)
    .slice(0, 7);

const LESSON_CACHE = new Map(); // id modul katalog -> lesson[]
async function lessonFor(mod) {
  if (LESSON_CACHE.has(mod.id)) return LESSON_CACHE.get(mod.id);
  if (!GEMINI_API_KEY) return [];
  try {
    const ai = await askGemini(
      [{ text: `Tulis materi belajar lengkap untuk siswa ${mod.level} di Indonesia.
Topik: "${mod.title}" (mapel ${mod.subject}).
Bahasa sederhana, fakta harus benar, pakai standar resmi yang umum. Ringkasan singkat yang sudah ada (jangan diulang mentah): ${mod.summary}
Balas HANYA JSON: {"lesson":[...]}
${LESSON_RULES}` }],
      { timeoutMs: 40000 }
    );
    const lesson = cleanLesson(ai.lesson);
    if (lesson.length >= 3) remember(LESSON_CACHE, mod.id, lesson);
    return lesson;
  } catch (e) {
    console.warn("[lesson]", mod.id, e.message);
    return [];
  }
}

// Panggil Gemini. Kalau Gemini sedang ramai (429/500/503) coba ulang otomatis
// beberapa kali, lalu (opsional) pindah ke model cadangan GEMINI_FALLBACK_MODEL.
// timeoutMs = batas TOTAL semua percobaan.
const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "";
const geminiUrl = (model) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([429, 500, 503]);

async function geminiOnce(url, parts, signal) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
    }),
    signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Gemini error (${res.status})`);
    err.status = 502;
    err.upstream = res.status;
    throw err;
  }
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  return parseJson(text);
}

async function askGemini(parts, { timeoutMs = 25000 } = {}) {
  if (!GEMINI_API_KEY) {
    const err = new Error("Pengenalan foto belum aktif: GEMINI_API_KEY belum diisi di server");
    err.status = 503;
    throw err;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const models = [GEMINI_MODEL, ...(GEMINI_FALLBACK_MODEL && GEMINI_FALLBACK_MODEL !== GEMINI_MODEL ? [GEMINI_FALLBACK_MODEL] : [])];
  const plan = [];
  models.forEach((m, mi) => {
    const tries = mi === 0 ? 3 : 2;
    for (let i = 0; i < tries; i++) plan.push(m);
  });
  let lastErr;
  try {
    for (let i = 0; i < plan.length; i++) {
      try {
        return await geminiOnce(geminiUrl(plan[i]), parts, controller.signal);
      } catch (e) {
        if (e.name === "AbortError") throw e;
        lastErr = e;
        if (!RETRYABLE.has(e.upstream)) throw e;
        console.warn(`[gemini] ${plan[i]} sibuk (${e.upstream}), percobaan ${i + 1}/${plan.length}`);
        if (i < plan.length - 1) await sleep(1500 * (i + 1));
      }
    }
    throw lastErr;
  } catch (e) {
    if (e.name === "AbortError") {
      const err = new Error("AI terlalu lama merespons, coba lagi");
      err.status = 504;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(text) {
  const clean = String(text || "").replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(clean);
  } catch {
    const m = clean.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    const err = new Error("Jawaban AI tidak bisa dibaca");
    err.status = 502;
    throw err;
  }
}

const TOPICS_RULES = `
Buat 4 sampai 6 rekomendasi topik belajar dari benda itu, untuk siswa SD/SMP di Indonesia.
Aturan:
- Topik harus berasal dari minimal 3 mata pelajaran berbeda.
- Satu mapel boleh punya lebih dari satu topik bila memang relevan
  (contoh bola: Matematika "Bangun ruang bola", PJOK "Aturan permainan sepak bola",
  PJOK "Standar ukuran dan berat bola resmi", Fisika "Gaya dan pantulan bola").
- "subject" WAJIB salah satu dari: ${SUBJECTS.join(", ")}.
- "title" singkat (maks 6 kata), bahasa Indonesia.
- "reason" satu kalimat sederhana: kenapa benda ini nyambung dengan topik itu.
- "level" "SD" atau "SMP". "minutes" angka 4 sampai 8.`;

function sanitizeTopics(list, objectName) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .map((t) => {
      const title = String(t?.title || t?.topic || "").trim().slice(0, 60);
      if (!title) return null;
      const subject = SUBJECTS.includes(t.subject) ? t.subject : "IPS";
      const id = `ai-${slug(objectName)}-${slug(title)}`;
      if (seen.has(id)) return null;
      seen.add(id);
      const topic = {
        id,
        topic: title,
        subject,
        level: t.level === "SMP" ? "SMP" : "SD",
        minutes: Math.min(8, Math.max(4, Number(t.minutes) || 5)),
        reason: String(t.reason || "").trim().slice(0, 160),
        ai: true,
      };
      remember(AI_TOPIC_META, id, { ...topic, object: objectName });
      return topic;
    })
    .filter(Boolean)
    .slice(0, 6);
}

// Gabungkan modul katalog (punya kuis lengkap) dengan topik AI.
// Topik katalog didahulukan; topik AI yang judulnya mirip dibuang.
function mergeTopics(catalogObj, aiTopics) {
  const fromCatalog = catalogObj
    ? catalogObj.topics.map(findModule).filter(Boolean).map((m) => ({
        id: m.id, topic: m.title, subject: m.subject, level: m.level, minutes: m.minutes,
        reason: `Materi inti LensAjar tentang ${m.title.toLowerCase()}`,
      }))
    : [];
  const titles = new Set(fromCatalog.map((t) => norm(t.topic)));
  const extra = aiTopics.filter((t) => !titles.has(norm(t.topic)));
  return [...fromCatalog, ...extra].slice(0, 8);
}

// Objek teks yang belum ada di katalog -> minta AI membuat topik
async function topicsFromText(objectName) {
  const out = await askGemini([
    { text: `Benda: "${objectName}".${TOPICS_RULES}
Balas HANYA JSON: {"name":"nama benda bahasa Indonesia","emoji":"satu emoji","topics":[{"title":"","subject":"","level":"","minutes":5,"reason":""}]}` },
  ]);
  return out;
}

// --- simple API key check (per Tugas 2/3 registry: auth method = API key) ---
function requireApiKey(req, res, next) {
  const key = req.header("x-api-key");
  const client = key ? CLIENTS.get(hashKey(key)) : null;
  if (!client) {
    return res.status(401).json({ error: "Unauthorized: missing or invalid x-api-key header" });
  }
  req.client = client;
  console.log(`[api] ${client} ${req.method} ${req.path}`);
  next();
}

// Dokumentasi API (HTML) — tanpa auth, supaya bisa dibuka langsung dari
// daftar integrasi. /api dialihkan ke sini.
const DOCS_HTML = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LensAjar Core API</title>
<style>
body{font-family:system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;line-height:1.55;color:#24223a}
h1{margin-bottom:4px}code,pre{background:#f1eefc;border-radius:6px}code{padding:1px 5px}pre{padding:12px;overflow:auto}
.m{display:inline-block;min-width:48px;text-align:center;border-radius:6px;padding:1px 8px;color:#fff;font-weight:700;font-size:13px}
.get{background:#2ebd85}.post{background:#7b6cf6}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 10px;text-align:left}
</style></head><body>
<h1>LensAjar Core API</h1>
<p>Mengenali benda (dari foto atau nama) lalu mengembalikan topik belajar lintas mata pelajaran.<br>
Base URL: <code>https://imut.stei.site/api</code></p>
<h2>Autentikasi</h2>
<p>Semua rute kecuali <code>/api/health</code> dan <code>/api/docs</code> memakai header <code>x-api-key: lensajar-demo-key</code>.</p>

<h2><span class="m get">GET</span> /api/health</h2>
<p>Cek server hidup. Tanpa autentikasi.</p>
<pre>{"status":"ok","service":"lensajar-core","vision":true,"time":"..."}</pre>

<h2><span class="m post">POST</span> /api/scan/image</h2>
<p>Scan dari <b>foto</b>. Server mengenali satu benda utama lalu memberi topik belajar.</p>
<pre>curl -X POST https://imut.stei.site/api/scan/image \\
  -H "x-api-key: lensajar-demo-key" -H "Content-Type: application/json" \\
  -d '{"image":"&lt;JPEG base64&gt;","mimeType":"image/jpeg"}'</pre>
<p>Foto sebaiknya lebar ~768 px (maks ~3 MB), base64 tanpa awalan <code>data:</code>. Proses bisa beberapa detik.</p>

<h2><span class="m post">POST</span> /api/scan</h2>
<p>Scan dari <b>nama benda</b> (tanpa foto).</p>
<pre>curl -X POST https://imut.stei.site/api/scan \\
  -H "x-api-key: lensajar-demo-key" -H "Content-Type: application/json" \\
  -d '{"object":"apel"}'</pre>

<h3>Respons scan</h3>
<pre>{
  "object": "Daun",
  "detected": { "id": "daun", "name": "Daun", "emoji": "🍃" },
  "confidence": 0.9,
  "candidate_topics": [
    { "id": "fotosintesis", "topic": "Fotosintesis", "subject": "Biologi",
      "level": "SD", "minutes": 6, "reason": "Materi inti LensAjar tentang fotosintesis" }
  ]
}</pre>

<h2><span class="m get">GET</span> /api/content/:topic</h2>
<p>Materi satu topik (ringkasan, poin penting, kuis). Contoh: <code>/api/content/fotosintesis</code>.</p>

<h2>Kode error</h2>
<table><tr><th>Kode</th><th>Arti</th></tr>
<tr><td>400</td><td>Body tidak lengkap (mis. <code>object</code>/<code>image</code> kosong)</td></tr>
<tr><td>401</td><td>Header <code>x-api-key</code> salah / tidak ada</td></tr>
<tr><td>404</td><td>Objek / topik tidak ditemukan</td></tr>
<tr><td>413</td><td>Foto terlalu besar</td></tr>
<tr><td>422</td><td>Benda di foto tidak jelas</td></tr>
<tr><td>503</td><td>Pengenalan foto (Gemini) belum aktif di server</td></tr></table>
</body></html>`;

app.get("/api/docs", (req, res) => res.type("html").send(DOCS_HTML));
app.get("/api", (req, res) => res.redirect(302, "/api/docs"));

// Health check — used by Cloudflare Tunnel / uptime checks, no auth needed
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "lensajar-core", vision: !!GEMINI_API_KEY, time: new Date().toISOString() });
});

// Ambil video (kurasi NobarIlmu + fallback YouTube) untuk sebuah benda, tanpa
// pernah membuat /api/scan atau /api/scan/image gagal kalau NobarIlmu sedang
// bermasalah.
// Hasilnya { videos, videos_youtube, youtube_status, videos_status }.
//   videos          = video yang sudah dikurasi NobarIlmu (backward compat)
//   videos_youtube  = video YouTube belum dikurasi (fallback)
//   youtube_status  = status subsistem YouTube milik NobarIlmu sendiri
//   videos_status: "ok" | "unavailable" (NobarIlmu / layanan integrasi mati)
//                | "disabled" (belum dikonfigurasi)
async function videoFields(objectName, topicHint) {
  if (!integration.isEnabled()) {
    return { videos: [], videos_youtube: [], youtube_status: "off", videos_status: "disabled" };
  }
  try {
    const r = await integration.getVideosWithStatus(objectName, topicHint);
    return {
      videos: r.curated,
      videos_youtube: r.youtube,
      youtube_status: r.youtubeStatus,
      videos_status: r.status,
    };
  } catch (e) {
    console.warn("[integration] getVideosWithStatus gagal:", e.message);
    return { videos: [], videos_youtube: [], youtube_status: "unavailable", videos_status: "unavailable" };
  }
}

// POST /api/scan
// Body: { "object": "daun" }  (atau alias seperti "leaf")
// Konteks: Pengenalan & Interaksi Objek (Object Recognition).
// Objek katalog dijawab langsung. Objek di luar katalog dibuatkan topik
// oleh AI bila GEMINI_API_KEY tersedia.
app.post("/api/scan", requireApiKey, async (req, res) => {
  const objectName = String(req.body.object || "").trim().slice(0, 60);

  if (!objectName) {
    return res.status(400).json({ error: "Field 'object' is required" });
  }

  const obj = findObject(objectName);
  if (obj) {
    const candidate_topics = mergeTopics(obj, []);
    return res.json({
      object: objectName,
      detected: { id: obj.id, name: obj.name, emoji: obj.emoji },
      candidate_topics,
      ...(await videoFields(obj.name, candidate_topics[0]?.topic)),
    });
  }

  if (!GEMINI_API_KEY) {
    return res.status(404).json({
      error: `Objek '${objectName}' belum dikenali`,
      known_objects: OBJECTS.map((o) => o.id),
    });
  }

  try {
    const ai = await topicsFromText(objectName);
    const name = String(ai.name || objectName).trim();
    const candidate_topics = sanitizeTopics(ai.topics, name);
    if (!candidate_topics.length) return res.status(404).json({ error: `Belum ada topik untuk '${objectName}'` });
    res.json({
      object: objectName,
      detected: { id: `ai-${slug(name)}`, name, emoji: String(ai.emoji || "🔎").slice(0, 4) },
      candidate_topics,
      ...(await videoFields(name, candidate_topics[0]?.topic)),
    });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// POST /api/scan/image
// Body: { "image": "<base64 JPEG>", "mimeType": "image/jpeg" }
// Foto dari kamera -> objek utama -> beberapa rekomendasi topik lintas mapel.
app.post("/api/scan/image", requireApiKey, async (req, res) => {
  const image = String(req.body.image || "").replace(/^data:image\/\w+;base64,/, "");
  const mimeType = /^image\/(jpeg|png|webp)$/.test(req.body.mimeType) ? req.body.mimeType : "image/jpeg";

  if (!image) return res.status(400).json({ error: "Field 'image' (base64) is required" });
  if (image.length > 4_000_000) return res.status(413).json({ error: "Foto terlalu besar, perkecil dulu (maks ~3 MB)" });

  try {
    const ai = await askGemini([
      { inlineData: { mimeType, data: image } },
      { text: `Kenali SATU benda utama yang paling menonjol di foto ini.
Jika tidak ada benda yang jelas (foto gelap, buram, atau kosong), isi "found": false.${TOPICS_RULES}
Balas HANYA JSON:
{"found":true,"name":"nama benda bahasa Indonesia","name_en":"nama benda bahasa Inggris","emoji":"satu emoji","confidence":0.0,
 "topics":[{"title":"","subject":"","level":"SD","minutes":5,"reason":""}]}` },
    ]);

    if (ai.found === false || !ai.name) {
      return res.status(422).json({ error: "Benda di foto belum terlihat jelas. Coba foto lebih dekat dan terang." });
    }

    const name = String(ai.name).trim().slice(0, 40);
    // Kalau bendanya ada di katalog, pakai modul lengkap katalog juga
    // (hanya cocok persis, supaya "jam tangan" tidak dianggap "jam dinding")
    const catalogObj = findObject(name, { exactOnly: true }) || findObject(ai.name_en, { exactOnly: true });
    const aiTopics = sanitizeTopics(ai.topics, name);
    const candidate_topics = mergeTopics(catalogObj, aiTopics);

    res.json({
      object: name,
      detected: catalogObj
        ? { id: catalogObj.id, name: catalogObj.name, emoji: catalogObj.emoji }
        : { id: `ai-${slug(name)}`, name, emoji: String(ai.emoji || "🔎").slice(0, 4) },
      confidence: Number(ai.confidence) || null,
      candidate_topics,
      ...(await videoFields(catalogObj ? catalogObj.name : name, candidate_topics[0]?.topic)),
    });
  } catch (e) {
    console.error("[scan/image]", e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

// GET /api/faq?topic=
// Konteks: Q&A konseptual dari kelompok PahamIn (SakitKepala, K02), dipanggil
// server-ke-server (mengikuti panduan integrasi mereka sendiri). Topik yang
// belum punya Q&A di PahamIn bukan error, cuma balas items kosong.
app.get("/api/faq", requireApiKey, async (req, res) => {
  const topic = String(req.query.topic || "").trim().slice(0, 80);
  if (!topic) return res.status(400).json({ error: "Query 'topic' is required" });
  const r = integration.isEnabled() ? await integration.getQaWithStatus(topic) : { items: [], status: "disabled" };
  res.json({ topic, items: r.items, status: r.status });
});

// POST /api/tanya
// Konteks: PahamIn Bagian B — sesi belajar dengan pertanyaan bebas.
// Body: { externalUserId, topic, question }
app.post("/api/tanya", requireApiKey, async (req, res) => {
  const externalUserId = String(req.body.externalUserId || "").trim().slice(0, 64);
  const topic = String(req.body.topic || "").trim().slice(0, 80);
  const question = String(req.body.question || "").trim().slice(0, 1000);
  if (!externalUserId || !topic || !question) {
    return res.status(400).json({ error: "externalUserId, topic, dan question wajib diisi" });
  }
  if (!integration.isEnabled()) return res.json({ ok: false, code: "SERVICE_DISABLED" });
  const r = await integration.mulaiSesi(externalUserId, topic, question);
  res.json(r);
});

// POST /api/tanya/:id/ringkasan
// Body: { externalUserId, summary }
app.post("/api/tanya/:id/ringkasan", requireApiKey, async (req, res) => {
  const externalUserId = String(req.body.externalUserId || "").trim().slice(0, 64);
  const summary = String(req.body.summary || "").trim().slice(0, 2000);
  if (!externalUserId || !summary) {
    return res.status(400).json({ error: "externalUserId dan summary wajib diisi" });
  }
  if (!integration.isEnabled()) return res.json({ ok: false, code: "SERVICE_DISABLED" });
  const r = await integration.kirimRingkasan(externalUserId, req.params.id, summary);
  res.json(r);
});

// GET /api/tanya/:id?externalUserId=
app.get("/api/tanya/:id", requireApiKey, async (req, res) => {
  const externalUserId = String(req.query.externalUserId || "").trim().slice(0, 64);
  if (!externalUserId) return res.status(400).json({ error: "Query 'externalUserId' wajib diisi" });
  if (!integration.isEnabled()) return res.json({ ok: false, code: "SERVICE_DISABLED" });
  const r = await integration.detailSesi(externalUserId, req.params.id);
  res.json(r);
});

// GET /api/content/:topic
// Konteks: Kurikulum & Konten Pembelajaran (Content Personalization).
// :topic boleh berupa id modul (mis. "fotosintesis") atau judulnya.
// Untuk topik hasil AI (id "ai-..."), materi dibuat AI saat pertama dibuka
// lalu disimpan di cache. Query opsional: ?title=&subject=&level=&object=
app.get("/api/content/:topic", requireApiKey, async (req, res) => {
  const topic = decodeURIComponent(req.params.topic);
  const content = findModule(topic);
  if (content) {
    const lesson = await lessonFor(content);
    return res.json({ ...content, topic: content.title, lesson });
  }

  if (AI_CONTENT.has(topic)) return res.json(AI_CONTENT.get(topic));

  const meta = AI_TOPIC_META.get(topic) || {
    title: req.query.title, subject: req.query.subject, level: req.query.level, object: req.query.object,
  };
  const title = String(meta.title || meta.topic || "").trim();
  if (!title || !GEMINI_API_KEY) {
    return res.status(404).json({ error: `Konten belum tersedia untuk topik '${topic}'` });
  }

  try {
    const subject = SUBJECTS.includes(meta.subject) ? meta.subject : "IPS";
    const level = meta.level === "SMP" ? "SMP" : "SD";
    const ai = await askGemini([
      { text: `Buat materi belajar untuk siswa ${level} di Indonesia.
Topik: "${title}" (mapel ${subject}), dikaitkan dengan benda "${meta.object || "di sekitar"}".
Gunakan bahasa sederhana. Fakta harus benar; kalau ada angka standar (ukuran, aturan), pakai standar resmi yang umum dipakai.
Balas HANYA JSON:
{"lesson":[{"heading":"...","body":"..."}],"summary":"2-3 kalimat","keyPoints":["3-4 poin pendek"],"activity":"1 kegiatan praktik aman di rumah/sekolah",
 "quiz":[{"q":"pertanyaan","options":["A","B","C","D"],"answer":0}]}
${LESSON_RULES}
Buat tepat 3 soal kuis, "answer" adalah indeks jawaban benar (0-3).` },
    ], { timeoutMs: 45000 });
    const quiz = (Array.isArray(ai.quiz) ? ai.quiz : [])
      .filter((q) => q?.q && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.answer) && q.answer < q.options.length)
      .slice(0, 3);
    const out = {
      id: topic,
      title,
      topic: title,
      subject,
      level,
      minutes: Number(meta.minutes) || 5,
      lesson: cleanLesson(ai.lesson),
      summary: String(ai.summary || ""),
      keyPoints: (Array.isArray(ai.keyPoints) ? ai.keyPoints : []).map(String).slice(0, 5),
      activity: String(ai.activity || ""),
      quiz,
      ai: true,
      resources: [{ title: `Wikipedia: ${title}`, url: `https://id.wikipedia.org/w/index.php?search=${encodeURIComponent(title)}` }],
    };
    remember(AI_CONTENT, topic, out);
    res.json(out);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`LensAjar core service listening on port ${PORT}`);
});
