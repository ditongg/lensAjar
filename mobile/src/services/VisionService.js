// Pengenalan objek dari foto (kamera/galeri) memakai Imagga Tagging API.
// Alur: foto -> Imagga (dapat daftar tag kata benda + confidence) -> tag
// yang cocok dengan katalog kita (lihat src/lib/catalog.js) dipakai sebagai
// hasil "nama objek", lalu diproses lewat alur scan teks yang sudah ada
// (ApiService.scanObject -> server / fallback offline).
//
// Kunci diisi lewat .env:
//   EXPO_PUBLIC_IMAGGA_API_KEY=...
//   EXPO_PUBLIC_IMAGGA_API_SECRET=...

const API_KEY = process.env.EXPO_PUBLIC_IMAGGA_API_KEY;
const API_SECRET = process.env.EXPO_PUBLIC_IMAGGA_API_SECRET;

// btoa tidak selalu tersedia di runtime RN -> encode base64 manual (data auth
// cuma berisi karakter ASCII, jadi aman tanpa library tambahan).
function base64EncodeAscii(str) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < str.length; i += 3) {
    const a = str.charCodeAt(i);
    const b = i + 1 < str.length ? str.charCodeAt(i + 1) : NaN;
    const c = i + 2 < str.length ? str.charCodeAt(i + 2) : NaN;
    const triple = (a << 16) | ((isNaN(b) ? 0 : b) << 8) | (isNaN(c) ? 0 : c);
    out += chars[(triple >> 18) & 63];
    out += chars[(triple >> 12) & 63];
    out += isNaN(b) ? "=" : chars[(triple >> 6) & 63];
    out += isNaN(c) ? "=" : chars[triple & 63];
  }
  return out;
}

export class VisionError extends Error {}

// Mengirim 1 foto (local uri dari expo-image-picker) ke Imagga, mengembalikan
// daftar tag terurut dari paling yakin: [{ tag: "apple", confidence: 93.4 }, ...]
export async function recognizeImage(uri) {
  if (!API_KEY || !API_SECRET) {
    throw new VisionError("EXPO_PUBLIC_IMAGGA_API_KEY / SECRET belum diisi di .env");
  }

  // RN versi baru (arsitektur baru) tidak lagi menerima objek literal
  // {uri, name, type} langsung di FormData ("Unsupported FormDataPart
  // implementation") -> ambil dulu file lokalnya sebagai Blob asli.
  let blob;
  try {
    const fileRes = await fetch(uri);
    blob = await fileRes.blob();
  } catch (e) {
    throw new VisionError(`Gagal membaca file foto — detail: ${e?.message || e}`);
  }

  const form = new FormData();
  form.append("image", blob, "scan.jpg");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let res;
  try {
    res = await fetch("https://api.imagga.com/v2/tags", {
      method: "POST",
      headers: {
        Authorization: `Basic ${base64EncodeAscii(`${API_KEY}:${API_SECRET}`)}`,
      },
      body: form,
      signal: controller.signal,
    });
  } catch (e) {
    if (e?.name === "AbortError") throw new VisionError("Imagga terlalu lama merespons");
    // DEBUG sementara: tampilkan pesan error asli dari fetch/RN supaya
    // ketahuan akar masalahnya (mis. "Network request failed", dll).
    throw new VisionError(`Tidak bisa terhubung ke Imagga — detail: ${e?.message || e}`);
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new VisionError(data?.status?.text || `Imagga error (${res.status})`);
  }

  const tags = (data?.result?.tags || [])
    .map((t) => ({ tag: String(t?.tag?.en || "").toLowerCase(), confidence: t?.confidence || 0 }))
    .filter((t) => t.tag);

  return tags;
}
