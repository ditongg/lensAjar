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

async function getVideosForObject(objectName) {
  const object = String(objectName || "").trim();
  if (!object) return [];
  const data = await get(`/videos?object=${encodeURIComponent(object)}`);
  return Array.isArray(data?.videos) ? data.videos : [];
}

async function getQaForTopic(topic) {
  const key = String(topic || "").trim();
  if (!key) return [];
  const data = await get(`/faq?topic=${encodeURIComponent(key)}`);
  return Array.isArray(data?.items) ? data.items : [];
}

// Versi dengan status, supaya aplikasi bisa membedakan "memang tidak ada" dari
// "layanan sedang tidak tersedia".
//   status: "ok" | "unavailable" (layanan integrasi / NobarIlmu / PahamIn mati)
//           | "disabled" (INTEGRATION_SERVICE_URL kosong)
async function getVideosWithStatus(objectName) {
  const object = String(objectName || "").trim();
  if (!object) return { videos: [], status: "ok" };
  if (!BASE) return { videos: [], status: "disabled" };
  const data = await get(`/videos?object=${encodeURIComponent(object)}`);
  if (!data) return { videos: [], status: "unavailable" };
  return { videos: Array.isArray(data.videos) ? data.videos : [], status: data.status || "ok" };
}

async function getQaWithStatus(topic) {
  const key = String(topic || "").trim();
  if (!key) return { items: [], status: "ok" };
  if (!BASE) return { items: [], status: "disabled" };
  const data = await get(`/faq?topic=${encodeURIComponent(key)}`);
  if (!data) return { items: [], status: "unavailable" };
  return { items: Array.isArray(data.items) ? data.items : [], status: data.status || "ok" };
}

module.exports = { isEnabled, getVideosForObject, getQaForTopic, getVideosWithStatus, getQaWithStatus };