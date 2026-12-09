// Klien HTTP ke integration-service (layanan integrasi yang jalan DI LUAR
// STB, sesuai rubrik TST-5). Ini menggantikan require("./nobar") dan
// require("./pahamin") langsung di server.js.
//
// Env var (isi di .env STB):
//   INTEGRATION_SERVICE_URL = http://<ip-laptop>:4001
//   INTEGRATION_API_KEY     = sama dengan integration-service/.env
//
// Kalau INTEGRATION_SERVICE_URL kosong, isEnabled() balik false dan semua
// fungsi balik array kosong (tidak pernah melempar error) — supaya server
// inti tetap jalan normal walau layanan integrasi belum/tidak dinyalakan.

const BASE = (process.env.INTEGRATION_SERVICE_URL || "").replace(/\/$/, "");
const KEY = process.env.INTEGRATION_API_KEY || "";
const TIMEOUT_MS = 5000;
const SESSION_TIMEOUT_MS = 50000;

const isEnabled = () => Boolean(BASE);

async function get(path) {
  if (!BASE) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers: { "x-api-key": KEY, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[integration] ${path} -> HTTP ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn(`[integration] ${path} gagal: ${e.name}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Helper generik buat endpoint sesi belajar PahamIn (POST/GET, dengan timeout
// lebih panjang karena di baliknya ada panggilan AI yang bisa 35-60 detik).
async function request(method, path, body, timeoutMs = SESSION_TIMEOUT_MS) {
  if (!BASE) return { ok: false, code: "SERVICE_DISABLED" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        "x-api-key": KEY,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      console.warn(`[integration] ${method} ${path} -> HTTP ${res.status}`);
      return { ok: false, code: data?.code || `HTTP_${res.status}` };
    }
    return data || { ok: false, code: "SERVICE_UNAVAILABLE" };
  } catch (e) {
    console.warn(`[integration] ${method} ${path} gagal: ${e.name}`);
    return { ok: false, code: "SERVICE_UNAVAILABLE" };
  } finally {
    clearTimeout(timer);
  }
}

async function getVideosForObject(objectName) {
  const object = String(objectName || "").trim();
  if (!object) return [];
  const data = await get(`/videos?object=${encodeURIComponent(object)}`);
  return Array.isArray(data?.curated) ? data.curated : (Array.isArray(data?.videos) ? data.videos : []);
}

async function getQaForTopic(topic) {
  const key = String(topic || "").trim();
  if (!key) return [];
  const data = await get(`/faq?topic=${encodeURIComponent(key)}`);
  return Array.isArray(data?.items) ? data.items : [];
}

// Versi dengan status, supaya aplikasi bisa membedakan "memang tidak ada" dari
// "layanan sedang tidak tersedia". Sekarang juga membawa video YouTube
// (fallback, belum dikurasi) dan status subsistem YouTube milik NobarIlmu
// sendiri, terpisah dari status resilience kita.
//   status: "ok" | "unavailable" (layanan integrasi / NobarIlmu / PahamIn mati)
//           | "disabled" (INTEGRATION_SERVICE_URL kosong)
async function getVideosWithStatus(objectName, topicHint) {
  const object = String(objectName || "").trim();
  if (!object) return { curated: [], youtube: [], youtubeStatus: "ok", status: "ok" };
  if (!BASE) return { curated: [], youtube: [], youtubeStatus: "off", status: "disabled" };
  const topic = String(topicHint || "").trim();
  const path = `/videos?object=${encodeURIComponent(object)}${topic ? `&topic=${encodeURIComponent(topic)}` : ""}`;
  const data = await get(path);
  if (!data) return { curated: [], youtube: [], youtubeStatus: "unavailable", status: "unavailable" };
  return {
    curated: Array.isArray(data.curated) ? data.curated : [],
    youtube: Array.isArray(data.youtube) ? data.youtube : [],
    youtubeStatus: data.youtubeStatus || "ok",
    status: data.status || "ok",
  };
}

async function getQaWithStatus(topic) {
  const key = String(topic || "").trim();
  if (!key) return { items: [], status: "ok" };
  if (!BASE) return { items: [], status: "disabled" };
  const data = await get(`/faq?topic=${encodeURIComponent(key)}`);
  if (!data) return { items: [], status: "unavailable" };
  return { items: Array.isArray(data.items) ? data.items : [], status: data.status || "ok" };
}

// ---- PahamIn Bagian B: sesi belajar dengan pertanyaan bebas ----

async function mulaiSesi(externalUserId, topic, question) {
  if (!BASE) return { ok: false, code: "SERVICE_DISABLED" };
  return request("POST", "/sesi", { externalUserId, topic, question });
}

async function kirimRingkasan(externalUserId, sessionId, summary) {
  if (!BASE) return { ok: false, code: "SERVICE_DISABLED" };
  return request("POST", `/sesi/${encodeURIComponent(sessionId)}/checkpoint`, { externalUserId, summary });
}

async function detailSesi(externalUserId, sessionId) {
  if (!BASE) return { ok: false, code: "SERVICE_DISABLED" };
  return request("GET", `/sesi/${encodeURIComponent(sessionId)}?externalUserId=${encodeURIComponent(externalUserId)}`);
}

async function riwayatSesi(externalUserId) {
  if (!BASE) return { ok: false, code: "SERVICE_DISABLED" };
  return request("GET", `/sesi?externalUserId=${encodeURIComponent(externalUserId)}`);
}

module.exports = {
  isEnabled,
  getVideosForObject,
  getQaForTopic,
  getVideosWithStatus,
  getQaWithStatus,
  mulaiSesi,
  kirimRingkasan,
  detailSesi,
  riwayatSesi,
};