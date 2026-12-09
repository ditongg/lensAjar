// Adapter ke API Video Terkait NobarIlmu (kelompok Farizriko).
// Dipanggil dari integration-service SAJA (di luar STB) — key TIDAK pernah
// dikirim ke aplikasi HP maupun ke core server LensAjar di STB.
//
// Env var (isi di .env di sini, bukan di kode / GitHub):
//   NOBAR_API_URL = https://kelompokfarizriko.stei.site/api   (base, tanpa trailing slash)
//   NOBAR_API_KEY = <key yang dikirim kelompok Farizriko>
//
// --- Kontrak terbaru NobarIlmu (per 9 Desember 2026) ---
// GET {NOBAR_API_URL}/videos/related?q=...&topic=...&limit=...
//   q     : kata kunci utama, wajib, 2-60 karakter (kita isi dari nama benda hasil scan)
//   topic : judul topik yang lebih spesifik, opsional, bikin hasil lebih relevan
//   limit : jumlah maksimal video YouTube, opsional, 1-8 (default 8 di sisi mereka)
//
// Respons: { data: { curated: [...], youtube: [...], youtubeStatus } }
//   curated[] -> video yang SUDAH lolos kurasi NobarIlmu, bisa dipakai nobar/
//                kuis live/catatan detik/progres. Field: title, durationSec,
//                thumbnailUrl, url, curated:true, class:{ title, category }.
//   youtube[] -> video pendukung dari YouTube, BELUM dikurasi, hanya bisa
//                ditonton biasa lewat url. Field: title, channel, durationSec,
//                thumbnailUrl, url, curated:false.
//   youtubeStatus -> "ok" | "cache" | "off" | "unavailable" (status subsistem
//                YouTube di sisi NobarIlmu; curated tetap dikirim walau ini gagal).
//
// Catatan dari panduan mereka: hasil YouTube di-cache 24 jam per kata kunci di
// sisi mereka, dan kuota YouTube mereka terbatas (~99 kata kunci baru/hari) —
// jadi kita JUGA cache di sini (lihat TTL di bawah) supaya tidak boros kuota
// mereka kalau user scan ulang benda yang sama berkali-kali dalam waktu dekat.
//
// Setiap topik/benda SELALU bisa punya video sekarang (curated atau youtube),
// jadi "video tidak muncul random" yang dulu terjadi (karena API lama cuma
// mencocokkan ke katalog kelas NobarIlmu yang masih sedikit) seharusnya sudah
// tidak terjadi lagi dengan kontrak baru ini.

const BASE = (process.env.NOBAR_API_URL || "https://kelompokfarizriko.stei.site/api").replace(/\/$/, "");
const KEY = process.env.NOBAR_API_KEY || "";

const TIMEOUT_MS = 6000;
const TTL_OK_MS = 10 * 60 * 1000; // hasil berisi: simpan 10 menit
const TTL_EMPTY_MS = 2 * 60 * 1000; // hasil kosong: simpan 2 menit
const TTL_DOWN_MS = 20 * 1000; // NobarIlmu tidak terjangkau: coba lagi cepat

const cache = new Map(); // "q|topic" -> { exp, value }

const isEnabled = () => Boolean(BASE && KEY);

const norm = (s) => String(s || "").trim().replace(/\s+/g, " ");

// Bentuk video yang dipakai mobile (lihat VideoSection.js): id, title, url,
// thumbnail, durationSec, curated, classTitle?/category? (curated) atau
// channel? (youtube).
function toCuratedVideo(v, i) {
  return {
    id: v.id || v.url || `curated-${i}`,
    title: v.title,
    url: v.url,
    thumbnail: v.thumbnailUrl,
    durationSec: v.durationSec,
    curated: true,
    classTitle: v.class?.title,
    category: v.class?.category,
  };
}

function toYoutubeVideo(v, i) {
  return {
    id: v.url || `youtube-${i}`,
    title: v.title,
    url: v.url,
    thumbnail: v.thumbnailUrl,
    durationSec: v.durationSec,
    curated: false,
    channel: v.channel,
  };
}

async function nobarGet(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { "X-API-Key": KEY, Accept: "application/json" },
      signal: controller.signal,
    });
    if (res.status === 429) {
      console.warn(`[nobar] ${path} -> 429, batas pemanggilan tercapai`);
      return null;
    }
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

// Hasil: { curated, youtube, youtubeStatus, status }.
//   status "ok"          -> NobarIlmu menjawab (curated/youtube boleh kosong)
//   status "unavailable" -> NobarIlmu tidak terjangkau sama sekali; aplikasi
//                           menampilkan pesan khusus (lihat VideoSection.js)
//   status "disabled"    -> key belum diisi
// youtubeStatus diteruskan apa adanya dari NobarIlmu (subsistem YouTube mereka
// bisa gagal sendiri walau curated tetap terkirim normal).
async function getVideosStatus(objectName, topicHint) {
  const q = norm(objectName).slice(0, 60);
  const topic = norm(topicHint).slice(0, 120);
  if (!q || q.length < 2) return { curated: [], youtube: [], youtubeStatus: "off", status: "ok" };
  if (!isEnabled()) return { curated: [], youtube: [], youtubeStatus: "off", status: "disabled" };

  const cacheKey = `${q.toLowerCase()}|${topic.toLowerCase()}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.value;

  const qs = new URLSearchParams({ q });
  if (topic) qs.set("topic", topic);
  const data = await nobarGet(`/videos/related?${qs.toString()}`);

  let value;
  if (!data) {
    // Gagal total (mati/timeout/key ditolak) -> pakai cache lama kalau ada,
    // walau sudah kedaluwarsa, supaya aplikasi tetap bisa nampilin sesuatu.
    value = hit ? hit.value : { curated: [], youtube: [], youtubeStatus: "unavailable", status: "unavailable" };
  } else {
    const body = data.data || data; // jaga-jaga kalau tidak dibungkus { data: ... }
    const curated = Array.isArray(body.curated) ? body.curated.map(toCuratedVideo) : [];
    const youtube = Array.isArray(body.youtube) ? body.youtube.map(toYoutubeVideo) : [];
    value = { curated, youtube, youtubeStatus: body.youtubeStatus || "ok", status: "ok" };
  }

  const ttl = value.status === "unavailable" ? TTL_DOWN_MS : curatedOrYoutubeEmpty(value) ? TTL_EMPTY_MS : TTL_OK_MS;
  cache.set(cacheKey, { exp: Date.now() + ttl, value });
  return value;
}

function curatedOrYoutubeEmpty(value) {
  return value.curated.length === 0 && value.youtube.length === 0;
}

// Versi lama (hanya array video kurasi), tetap ada supaya pemanggil lama tidak
// rusak. Hanya mengembalikan video yang SUDAH dikurasi (curated: true).
async function getVideosForObject(objectName) {
  return (await getVideosStatus(objectName)).curated;
}

module.exports = { isEnabled, getVideosForObject, getVideosStatus };