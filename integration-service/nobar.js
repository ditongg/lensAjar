// Klien server-ke-server untuk API NobarIlmu (video kurasi).
// Dipanggil dari server LensAjar. Key TIDAK pernah dikirim ke aplikasi HP.
//
// Environment variable (isi di .env di STB, bukan di kode / GitHub):
//   NOBAR_API_URL = https://kelompokfarizriko.stei.site/api   (pastikan ke Riko)
//   NOBAR_API_KEY = <key dari kurator NobarIlmu>
//
// Butuh Node 18+ (fetch dan AbortController bawaan).
// File ini CommonJS. Kalau server.js memakai `import`, ganti baris terakhir
// jadi: export { isEnabled, getVideosForObject };
//
// Pemakaian di server.js (contoh):
//   const nobar = require("./nobar");
//   ...
//   const videos = await nobar.getVideosForObject(namaBenda); // tidak pernah melempar error
//   res.json({ ...hasilScan, videos });                       // videos = [] kalau gagal

const BASE = (process.env.NOBAR_API_URL || "").replace(/\/$/, "");
const KEY = process.env.NOBAR_API_KEY || "";

const TIMEOUT_MS = 6000;
const TTL_OK_MS = 10 * 60 * 1000; // hasil berisi: simpan 10 menit
const TTL_EMPTY_MS = 2 * 60 * 1000; // hasil kosong: simpan 2 menit
const TTL_DOWN_MS = 20 * 1000; // NobarIlmu tidak terjangkau: coba lagi cepat
const MAX_CLASSES = 3;
const MAX_VIDEOS = 6;

const cache = new Map(); // kunci benda -> { exp, value }

const isEnabled = () => Boolean(BASE && KEY);

async function nobarGet(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { "X-API-Key": KEY },
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[nobar] ${path} -> HTTP ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn(`[nobar] ${path} gagal: ${e.name}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const norm = (s) => String(s || "").trim().toLowerCase();

function toVideo(v, cls) {
  return {
    id: v.id,
    title: v.title,
    url: `https://www.youtube.com/watch?v=${v.youtubeId}`,
    thumbnail: v.thumbnailUrl || `https://img.youtube.com/vi/${v.youtubeId}/hqdefault.jpg`,
    durationSec: v.durationSec,
    classTitle: cls.title,
    category: cls.category,
  };
}

// Petakan benda hasil scan -> tag NobarIlmu. Isi sesudah Riko mengirim daftar tag.
// Contoh: { "ponsel": ["gawai", "teknologi"], "bola": ["olahraga"] }
const TAG_MAP = {
  "roda sepeda": ["roda", "lingkaran"],
  bola: ["geometri"],
  jendela: ["geometri"],
};

// Hasil: { videos, status }. status "unavailable" kalau SEMUA panggilan ke
// NobarIlmu gagal (mati / timeout / key ditolak); "ok" kalau tidak.
async function lookup(object) {
  const tags = [...new Set([object, ...(TAG_MAP[object] || [])])];
  const found = new Map();

  let calls = 0;
  let failed = 0;
  const get = async (path) => {
    calls += 1;
    const r = await nobarGet(path);
    if (r === null) failed += 1;
    return r;
  };
  const statusNow = () => (calls > 0 && failed === calls ? "unavailable" : "ok");

  const results = await Promise.all(tags.map((t) => get(`/classes?tag=${encodeURIComponent(t)}`)));
  results.forEach((r) => (r?.data || []).forEach((c) => found.set(c.id, c)));

  // Cadangan: cari di judul kelas.
  if (found.size === 0) {
    const r = await get(`/classes?q=${encodeURIComponent(object)}`);
    (r?.data || []).forEach((c) => found.set(c.id, c));
  }
  if (found.size === 0) return { videos: [], status: statusNow() };

  const classes = [...found.values()].slice(0, MAX_CLASSES);
  const details = await Promise.all(classes.map((c) => get(`/classes/${c.slug || c.id}`)));

  const videos = [];
  details.forEach((d, i) => {
    const cls = d?.data;
    if (!cls) return;
    (cls.videos || [])
      .filter((v) => !v.status || v.status === "disetujui")
      .forEach((v) => videos.push(toVideo(v, classes[i])));
  });
  return { videos: videos.slice(0, MAX_VIDEOS), status: statusNow() };
}

// Hasil: { videos, status }.
//   status "ok"          -> NobarIlmu menjawab (videos boleh kosong = benda tidak punya kelas)
//   status "unavailable" -> NobarIlmu tidak terjangkau; aplikasi menampilkan pesan khusus
//   status "disabled"    -> key belum diisi
async function getVideosStatus(objectName) {
  const object = norm(objectName);
  if (!object) return { videos: [], status: "ok" };
  if (!isEnabled()) return { videos: [], status: "disabled" };

  const hit = cache.get(object);
  if (hit && hit.exp > Date.now()) return hit.value;

  let value = { videos: [], status: "unavailable" };
  try {
    value = await lookup(object);
  } catch (e) {
    console.warn("[nobar] error tak terduga:", e.message);
  }
  const ttl = value.status === "unavailable" ? TTL_DOWN_MS : value.videos.length ? TTL_OK_MS : TTL_EMPTY_MS;
  cache.set(object, { exp: Date.now() + ttl, value });
  return value;
}

// Versi lama (hanya array video), tetap ada supaya pemanggil lama tidak rusak.
async function getVideosForObject(objectName) {
  return (await getVideosStatus(objectName)).videos;
}

module.exports = { isEnabled, getVideosForObject, getVideosStatus };