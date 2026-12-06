import { findModule } from "./catalog";

// Jenis konten yang tampil sebagai chip di hasil scan.
// "semua" tidak punya ikon/warna karena hanya filter.
export const CONTENT_TYPES = [
  { id: "semua", label: "Semua" },
  { id: "video", label: "Video", icon: "play-circle", color: "#E6506E", soft: "#FDE8EC", ink: "#B01E45" },
  { id: "artikel", label: "Artikel", icon: "document-text", color: "#3D7BEA", soft: "#E3ECFD", ink: "#1F5FBF" },
  { id: "modul", label: "Modul", icon: "layers", color: "#7B6CF6", soft: "#EFEAFF", ink: "#5B3FD6" },
  { id: "kuis", label: "Kuis", icon: "checkmark-circle", color: "#E0A100", soft: "#FFF5D9", ink: "#8A5A00" },
];

export const typeOf = (id) => CONTENT_TYPES.find((t) => t.id === id);

const enc = encodeURIComponent;

// Ubah topik kandidat hasil scan menjadi daftar konten per jenis.
// Tiap topik menghasilkan: modul, kuis (kalau ada), artikel, dan video.
//  - modul & kuis dibuka di halaman materi aplikasi (item.topic dipakai openTopic)
//  - artikel & video dibuka lewat item.url
// Video sementara memakai pencarian YouTube. Kalau server nanti mengirim
// t.video = { url, title, channel, minutes }, data itu otomatis dipakai.
export function buildContentItems(topics = []) {
  const items = [];
  for (const t of topics) {
    const mod = findModule(t.id);
    const title = t.topic;
    const base = { subject: t.subject, topic: t };

    items.push({
      ...base,
      key: `modul:${t.id}`,
      type: "modul",
      title,
      meta: `${t.level || "SD"} · ${t.minutes || 5} menit`,
    });

    if (mod?.quiz?.length || t.ai) {
      items.push({
        ...base,
        key: `kuis:${t.id}`,
        type: "kuis",
        title: `Kuis ${title}`,
        meta: mod?.quiz?.length ? `${mod.quiz.length} soal` : "Latihan soal",
      });
    }

    items.push({
      ...base,
      key: `artikel:${t.id}`,
      type: "artikel",
      title,
      meta: "Bacaan · Wikipedia",
      url: mod?.resources?.[0]?.url || `https://id.wikipedia.org/w/index.php?search=${enc(title)}`,
    });

    const v = t.video;
    items.push({
      ...base,
      key: `video:${t.id}`,
      type: "video",
      title: v?.title || `Video ${title}`,
      meta: v?.channel ? `${v.channel}${v.minutes ? ` · ${v.minutes} mnt` : ""}` : "YouTube",
      url: v?.url || `https://www.youtube.com/results?search_query=${enc(`${title} ${t.subject || ""} pelajaran`.trim())}`,
    });
  }
  return items;
}

export function countByType(items) {
  const counts = { semua: items.length, video: 0, artikel: 0, modul: 0, kuis: 0 };
  for (const it of items) counts[it.type] += 1;
  return counts;
}

export const filterItems = (items, type) => (type === "semua" ? items : items.filter((it) => it.type === type));

// Kelompokkan per mapel, urutan sesuai kemunculan: [[subject, items], ...]
export function groupBySubject(items) {
  const map = new Map();
  for (const it of items) {
    if (!map.has(it.subject)) map.set(it.subject, []);
    map.get(it.subject).push(it);
  }
  return [...map.entries()];
}
