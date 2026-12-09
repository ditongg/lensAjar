// Adapter ke API PahamIn (kelompok SakitKepala, K02).
// Dipanggil dari integration-service SAJA — key TIDAK pernah dikirim ke
// aplikasi HP maupun ke core server LensAjar di STB.
//
// Environment variable (isi di .env di sini, bukan di kode / GitHub):
//   PAHAMIN_API_URL = https://sakitkepala.stei.site/api/public/v1   (default kalau kosong)
//   PAHAMIN_API_KEY = <key yang diberikan kelompok SakitKepala/PahamIn>
//
// --- Bagian A: Q&A konseptual (GET, baca saja) ---
// Topik dicocokkan PERSIS (tidak peka huruf besar/kecil, spasi dirapikan),
// dan topik yang belum punya Q&A bukan error — cukup balas count: 0 / items
// kosong.
//
// --- Bagian B: Sesi belajar dengan pertanyaan bebas (per 9 Desember 2026) ---
// Alur: POST /sessions (mulai, status LOCKED + explanation) -> pengguna
// menulis ringkasan pemahamannya sendiri -> POST /sessions/{id}/checkpoint
// (maks 3 percobaan) -> lolos: status UNLOCKED + final_result terisi.
// external_user_id = ID anonim di sistem KITA (bukan akun PahamIn, bukan
// email/nama) -- lihat mobile/src/services/ApiService.js untuk cara kita
// bikin & simpan ID ini per perangkat.
// Endpoint sesi memanggil AI (lebih lambat + makan kuota): timeout 35-60
// detik, TIDAK di-cache, TIDAK diulang otomatis kalau timeout (sesinya
// mungkin sudah terbuat -- makanya ada fungsi detailSesi/riwayatSesi untuk
// mengecek ulang tanpa membuat sesi baru).
// Kuota: 5 sesi/hari per external_user_id, 100 sesi/hari per kelompok kami
// (reset 00:00 WIB). Checkpoint TIDAK memakai kuota.
//
// Butuh Node 18+ (fetch bawaan).

const BASE = (process.env.PAHAMIN_API_URL || "https://sakitkepala.stei.site/api/public/v1").replace(/\/$/, "");
const KEY = process.env.PAHAMIN_API_KEY || "";

const TIMEOUT_MS = 5000; // Q&A: sesuai saran panduan 4-5 detik
const SESSION_TIMEOUT_MS = 45000; // sesi belajar: 35-60 detik (panggil AI)
const TTL_OK_MS = 10 * 60 * 1000; // hasil Q&A berisi: simpan 10 menit
const TTL_EMPTY_MS = 5 * 60 * 1000; // hasil Q&A kosong: simpan 5 menit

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

// ---------- Bagian B: sesi belajar dengan pertanyaan bebas ----------
// call() TIDAK PERNAH melempar error. Hasil selalu salah satu dari:
//   { ok: true, data: <body JSON PahamIn apa adanya> }
//   { ok: false, code: "TIMEOUT" | "NETWORK" | "HTTP_xxx", detail: <body.detail jika ada> }
// code dicocokkan oleh pemanggil (server.js / mobile), bukan message, sesuai
// saran panduan: "Error bisnis ... cocokkan dengan code, jangan message."
async function sessionCall(method, path, body) {
  if (!isEnabled()) return { ok: false, code: "DISABLED" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SESSION_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: { "X-API-Key": KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Error bisnis: {"detail": {"code": "...", "message": "..."}} atau {"detail": "..."} / [...]
      const detail = data?.detail;
      const businessCode = detail && typeof detail === "object" && !Array.isArray(detail) ? detail.code : null;
      console.warn(`[pahamin] ${method} ${path} -> HTTP ${res.status}${businessCode ? ` (${businessCode})` : ""}`);
      return { ok: false, code: businessCode || `HTTP_${res.status}`, httpStatus: res.status, detail };
    }
    return { ok: true, data };
  } catch (e) {
    const code = e.name === "AbortError" ? "TIMEOUT" : "NETWORK";
    console.warn(`[pahamin] ${method} ${path} gagal: ${e.name}`);
    return { ok: false, code };
  } finally {
    clearTimeout(timer);
  }
}

// Mulai sesi belajar baru. Memotong 1 kuota harian kalau berhasil (201).
// JANGAN dipanggil ulang otomatis kalau timeout -- sesinya mungkin sudah
// terbuat di sisi PahamIn; cek dulu lewat detailSesi/riwayatSesi.
async function mulaiSesi(externalUserId, topic, question) {
  return sessionCall("POST", "/sessions", {
    external_user_id: externalUserId,
    topic: norm(topic),
    question: String(question || "").trim(),
  });
}

// Kirim ringkasan pemahaman pengguna untuk sebuah sesi. TIDAK memotong kuota.
// Boleh dipanggil ulang (sampai attempts_left habis) kalau checkpoint gagal.
async function kirimRingkasan(externalUserId, sessionId, summary) {
  return sessionCall("POST", `/sessions/${encodeURIComponent(sessionId)}/checkpoint`, {
    external_user_id: externalUserId,
    summary: String(summary || "").trim(),
  });
}

// Detail satu sesi (status terbaru + final_result kalau sudah UNLOCKED).
async function detailSesi(externalUserId, sessionId) {
  return sessionCall("GET", `/sessions/${encodeURIComponent(sessionId)}?external_user_id=${encodeURIComponent(externalUserId)}`);
}

// Riwayat 50 sesi terbaru milik satu external_user_id.
async function riwayatSesi(externalUserId) {
  return sessionCall("GET", `/sessions?external_user_id=${encodeURIComponent(externalUserId)}`);
}

module.exports = {
  isEnabled,
  getQaForTopic,
  getQaStatus,
  mulaiSesi,
  kirimRingkasan,
  detailSesi,
  riwayatSesi,
};