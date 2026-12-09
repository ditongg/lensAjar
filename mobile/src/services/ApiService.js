// Semua pemanggilan API microservice LensAjar ada di file ini.
// Alamat & API key diisi lewat .env:
//   EXPO_PUBLIC_API_URL=https://imut.stei.site/api
//   EXPO_PUBLIC_API_KEY=lensajar-demo-key
//
// Kalau server tidak terjangkau (offline / 5xx / timeout), fungsi data
// memakai katalog cadangan lokal dan menandai hasil dengan source:"offline"
// supaya aplikasi tidak crash dan tetap bisa didemokan.
import { recognizeLocal, findModule } from "../lib/catalog";

const BASE_URL = process.env.EXPO_PUBLIC_API_URL;
const API_KEY = process.env.EXPO_PUBLIC_API_KEY;
const TIMEOUT_MS = 8000;

let authToken = null;
export const setAuthToken = (t) => {
  authToken = t;
};

export class ApiError extends Error {
  constructor(message, status = 0, data = null) {
    super(message);
    this.name = "ApiError";
    this.status = status; // 0 = jaringan / timeout
    this.data = data;
  }
  get isNetwork() {
    return this.status === 0 || this.status >= 500;
  }
  // 404 dari server LensAjar sering berarti "objek/topik itu belum ada
  // di katalog microservice" (server masih versi demo yang minim), bukan
  // error jaringan beneran. Supaya fitur scan & materi tetap jalan mulus,
  // kasus ini juga dianggap layak fallback ke katalog offline di HP.
  get isFallbackWorthy() {
    return this.isNetwork || this.status === 404;
  }
}

export async function request(path, { method = "GET", body, timeout = TIMEOUT_MS } = {}) {
  if (!BASE_URL) throw new ApiError("EXPO_PUBLIC_API_URL belum diisi di .env");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(API_KEY ? { "x-api-key": API_KEY } : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    const msg = e?.name === "AbortError" ? "Server terlalu lama merespons" : "Tidak bisa terhubung ke server";
    throw new ApiError(msg, 0);
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error || `Server error (${res.status})`, res.status, data);
  return data;
}

// ---------- Health ----------
export const checkHealth = () => request("/health", { timeout: 5000 });

// ---------- Auth (subdomain generic) ----------
export const login = (email, password) => request("/auth/login", { method: "POST", body: { email, password } });
export const register = (payload) => request("/auth/register", { method: "POST", body: payload });

// ---------- Pengenalan Objek: nama objek -> Topik Kandidat ----------
export async function scanObject(objectName) {
  try {
    const data = await request("/scan", { method: "POST", body: { object: objectName } });
    return { ...normalizeScan(data, objectName), source: "server" };
  } catch (e) {
    if (!(e instanceof ApiError) || !e.isFallbackWorthy) throw e;
    const local = recognizeLocal(objectName);
    if (!local) throw new ApiError(`Objek '${objectName}' belum dikenali (mode offline)`, 404);
    return { ...local, source: "offline", notice: e.message };
  }
}

// ---------- Pengenalan Objek dari FOTO kamera ----------
// base64 = foto JPEG yang sudah diperkecil (lihat app/(tabs)/scan.js).
// Tidak ada fallback offline untuk foto: kalau gagal, layar scan meminta
// pengguna memilih / mengetik nama benda secara manual.
export async function scanImage(base64, mimeType = "image/jpeg") {
  const data = await request("/scan/image", { method: "POST", body: { image: base64, mimeType }, timeout: 35000 });
  return { ...normalizeScan(data, data?.object || "foto"), confidence: data?.confidence ?? null, source: "server" };
}

// ---------- Kurikulum & Konten: materi satu topik ----------
// meta (opsional) dipakai untuk topik hasil AI: { title, subject, level, object, reason }
export async function getContent(topic, meta = {}) {
  const query = Object.entries(meta)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join("&");
  try {
    const data = await request(`/content/${encodeURIComponent(topic)}${query ? `?${query}` : ""}`, { timeout: 60000 });
    // Server boleh belum punya kuis -> lengkapi dari katalog bila ada
    const local = findModule(data?.id || data?.topic || topic);
    const serverQuizUsable = data?.quiz?.length && data.quiz.every((q) => q.answer !== undefined);
    return {
      ...(local || {}),
      ...data,
      title: data.title || data.topic,
      quiz: serverQuizUsable ? data.quiz : local?.quiz || [],
      source: "server",
    };
  } catch (e) {
    if (!(e instanceof ApiError) || !e.isFallbackWorthy) throw e;
    const local = findModule(topic);
    if (local) return { ...local, topic: local.title, source: "offline", notice: e.message };
    // Topik AI saat server mati: tampilkan ringkasan dasar tanpa kuis
    if (meta.title) {
      return {
        id: topic,
        title: meta.title,
        topic: meta.title,
        subject: meta.subject,
        level: meta.level || "SD",
        minutes: Number(meta.minutes) || 5,
        summary: meta.reason || `Materi tentang ${meta.title} belum bisa dimuat lengkap karena server tidak terjangkau.`,
        keyPoints: [],
        activity: meta.object ? `Amati ${meta.object} di sekitarmu dan catat hal yang berhubungan dengan ${meta.title.toLowerCase()}.` : "",
        quiz: [],
        resources: [{ title: `Wikipedia: ${meta.title}`, url: `https://id.wikipedia.org/w/index.php?search=${encodeURIComponent(meta.title)}` }],
        source: "offline",
        notice: e.message,
      };
    }
    // Tidak ada katalog offline maupun data AI buat topik ini -> teruskan
    // pesan error ASLI dari server (jangan ditimpa pesan generik), supaya
    // informasinya tetap akurat buat debugging maupun ditampilkan ke user.
    throw e;
  }
}

// ---------- Q&A konseptual dari PahamIn (lewat server LensAjar) ----------
// Dipakai di layar chat. Tidak pernah melempar error -- kalau gagal/kosong
// cukup balas items kosong, supaya chat tetap bisa dipakai (fallback jawaban).
// status: "ok" (berhasil, mungkin memang kosong) | "disabled" (integrasi belum
// diaktifkan di server) | "unavailable" (PahamIn/integration-service sedang
// tidak bisa dihubungi) -- dipakai UI buat kasih pesan yang pas, bukan
// menyamakan semua kemungkinan jadi "belum ada data".
export async function getFaq(topic) {
  const q = String(topic || "").trim();
  if (!q) return { items: [], status: "ok" };
  try {
    const data = await request(`/faq?topic=${encodeURIComponent(q)}`, { timeout: 6000 });
    return {
      items: Array.isArray(data?.items) ? data.items : [],
      status: data?.status || "ok",
    };
  } catch {
    return { items: [], status: "unavailable" };
  }
}

// Kontrak server lama: candidate_topics berisi { subject, topic }
function normalizeScan(data, query) {
  const topics = (data?.candidate_topics || []).map((t) => {
    const m = findModule(t.id || t.topic);
    return {
      id: t.id || m?.id || t.topic,
      topic: t.topic,
      subject: t.subject,
      level: t.level || m?.level,
      minutes: t.minutes || m?.minutes,
      reason: t.reason,
      ai: !!t.ai,
    };
  });
  const detected = data?.detected || { id: String(data?.object || query).toLowerCase(), name: data?.object || query, emoji: "🔎" };
  return { object: data?.object || query, detected, candidate_topics: topics, videos: Array.isArray(data?.videos) ? data.videos : [], videosStatus: data?.videos_status || "ok" };
}