// Adapter ke API Q&A Konseptual PahamIn (kelompok SakitKepala, K02).
// Dipanggil dari server LensAjar SAJA — key TIDAK pernah dikirim ke aplikasi HP.
//
// Environment variable (isi di .env di STB, bukan di kode / GitHub):
//   PAHAMIN_API_URL = https://sakitkepala.stei.site/api/public/v1   (default kalau kosong)
//   PAHAMIN_API_KEY = <key yang diberikan kelompok SakitKepala/PahamIn>
//
// Sesuai panduan mereka: API ini hanya GET (baca saja), topik dicocokkan
// PERSIS (tidak peka huruf besar/kecil, spasi dirapikan), dan topik yang
// belum punya Q&A bukan error — cukup balas count: 0 / items kosong.
// Butuh Node 18+ (fetch bawaan).
//
// Pemakaian di server.js:
//   const pahamin = require("./pahamin");
//   const items = await pahamin.getQaForTopic(judulTopik); // tidak pernah melempar error

const BASE = (process.env.PAHAMIN_API_URL || "https://sakitkepala.stei.site/api/public/v1").replace(/\/$/, "");
const KEY = process.env.PAHAMIN_API_KEY || "";

const TIMEOUT_MS = 5000; // sesuai saran panduan: 4-5 detik
const TTL_OK_MS = 10 * 60 * 1000; // hasil berisi: simpan 10 menit
const TTL_EMPTY_MS = 5 * 60 * 1000; // hasil kosong: simpan 5 menit

const cache = new Map(); // topik (dirapikan) -> { exp, items }

const isEnabled = () => Boolean(KEY);

const norm = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();

async function get(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { "X-API-Key": KEY, Accept: "application/json" },
      signal: controller.signal,
    });
    if (res.status === 429) {
      console.warn(`[pahamin] ${path} -> 429, batas pemanggilan tercapai`);
      return null;
    }
    if (!res.ok) {
      console.warn(`[pahamin] ${path} -> HTTP ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn(`[pahamin] ${path} gagal: ${e.name}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Ambil pasangan tanya-jawab untuk satu topik (maks 6, cukup untuk 1 layar materi).
// Tidak pernah melempar error — kegagalan apa pun balik array kosong, atau
// cache lama kalau sempat berhasil sebelumnya.
// Hasil: { items, status } -- status "ok" | "unavailable" (PahamIn gagal dan
// tidak ada cache) | "disabled" (key belum diisi).
async function getQaStatus(topic) {
  const key = norm(topic);
  if (!isEnabled()) return { items: [], status: "disabled" };
  if (!key || key.length < 2) return { items: [], status: "ok" };

  const hit = cache.get(key);
  const now = Date.now();
  if (hit && hit.exp > now) return { items: hit.items, status: "ok" };

  const data = await get(`/qa?topic=${encodeURIComponent(key)}&limit=6`);
  const items = Array.isArray(data?.items)
    ? data.items
        .slice(0, 6)
        .map((it) => ({ question: String(it.question || "").trim(), answer: String(it.answer || "").trim() }))
        .filter((it) => it.question && it.answer)
    : null;

  if (items) {
    cache.set(key, { exp: now + (items.length ? TTL_OK_MS : TTL_EMPTY_MS), items });
    return { items, status: "ok" };
  }
  // gagal/timeout -> pakai cache lama kalau ada walau sudah kedaluwarsa, else kosong
  return hit ? { items: hit.items, status: "ok" } : { items: [], status: "unavailable" };
}

// Versi lama (hanya array), tetap ada supaya pemanggil lama tidak rusak.
async function getQaForTopic(topic) {
  return (await getQaStatus(topic)).items;
}

module.exports = { isEnabled, getQaForTopic, getQaStatus };