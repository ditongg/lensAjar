import { router } from "expo-router";

// Buka halaman materi untuk satu topik rekomendasi.
// Topik katalog (mis. "bangun-ruang") cukup pakai id.
// Topik hasil AI (id diawali "ai-") ikut membawa judul, mapel, dan nama
// benda, supaya server bisa membuat materinya saat pertama dibuka.
export function openTopic(topic, objectName) {
  const id = String(topic.id);
  if (!id.startsWith("ai-")) {
    router.push(`/materi/${id}`);
    return;
  }
  router.push({
    pathname: "/materi/[id]",
    params: {
      id,
      title: topic.topic || topic.title || "",
      subject: topic.subject || "",
      level: topic.level || "SD",
      minutes: String(topic.minutes || 5),
      reason: topic.reason || "",
      object: objectName || "",
    },
  });
}
