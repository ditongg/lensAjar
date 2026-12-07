// Layanan chatbot (teman B). Video TIDAK dipanggil dari sini lagi:
// video diambil oleh server LensAjar (src/nobar.js) dan dikirim ke aplikasi
// lewat respons scan. Semua fungsi mengembalikan { ok, data, error } dan tidak melempar error.

const CHAT_URL = (process.env.EXPO_PUBLIC_CHAT_API_URL || "").replace(/\/$/, "");
// Catatan: nilai EXPO_PUBLIC_* ikut ter-bundle ke aplikasi, jadi jangan taruh key berbayar di sini.
const CHAT_KEY = process.env.EXPO_PUBLIC_CHAT_API_KEY || process.env.EXPO_PUBLIC_API_KEY || "";

// EXPO_PUBLIC_INTEGRATION_MOCK=1 -> jawaban tiruan selama server chatbot belum siap.
const USE_MOCK = process.env.EXPO_PUBLIC_INTEGRATION_MOCK === "1";

const TIMEOUT_MS = 8000;

export function toTopicKey(text = "") {
  return String(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function request(baseUrl, path, { method = "GET", body, headers = {} } = {}) {
  if (!baseUrl) return { ok: false, error: "not_configured" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    return { ok: true, data: await res.json() };
  } catch (e) {
    return { ok: false, error: e?.name === "AbortError" ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- CHATBOT ----------
// MASIH SEMENTARA: disesuaikan setelah dokumentasi
// API chatbot (sakitkepala.stei.site/api/docs) tersedia.
export async function sendChat({ message, sessionId, context }) {
  if (USE_MOCK) {
    await new Promise((r) => setTimeout(r, 600));
    return {
      ok: true,
      data: {
        sessionId: sessionId || "mock-session",
        reply: `(Mock) Kamu bertanya tentang "${context?.topic || "topik ini"}": ${message}`,
      },
    };
  }
  const res = await request(CHAT_URL, "/chat", {
    method: "POST",
    headers: { "x-api-key": CHAT_KEY },
    body: {
      session_id: sessionId,
      message,
      context: {
        object: context?.object,
        subject: context?.subject,
        topic: context?.topic,
        topic_key: toTopicKey(context?.topic),
        level: context?.level || "SMP",
      },
    },
  });
  if (!res.ok) return res;
  return {
    ok: true,
    data: { sessionId: res.data?.session_id || sessionId, reply: res.data?.reply || "" },
  };
}

export const integrationStatus = {
  chatConfigured: USE_MOCK || !!CHAT_URL,
  mock: USE_MOCK,
};