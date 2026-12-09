import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { Ionicons } from "@expo/vector-icons";

function formatDuration(sec) {
  if (!sec) return null;
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

async function openUrl(url) {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    Linking.openURL(url).catch(() => {});
  }
}

// Komponen tampilan saja: tidak memanggil API apa pun.
// Server LensAjar yang mengambil video dari NobarIlmu dan mengirimnya lewat respons scan.
//
//   <VideoSection
//     videos={hasilScan.videos} searchQuery={namaBenda} status={hasilScan.videosStatus}
//     youtubeVideos={hasilScan.youtubeVideos} youtubeStatus={hasilScan.youtubeStatus}
//   />
//
// - videos        : video yang SUDAH lolos kurasi NobarIlmu — [{ id, title, url,
//                    thumbnail, durationSec, classTitle? }] (boleh kosong/undefined)
// - searchQuery   : dipakai untuk link pencarian YouTube kalau videos & youtubeVideos kosong
// - status        : "unavailable" kalau NobarIlmu sedang tidak terjangkau -> tampil pesan khusus
// - youtubeVideos : video pendukung dari YouTube, BELUM dikurasi — [{ id, title, url,
//                    thumbnail, durationSec, channel? }] (opsional, boleh kosong/undefined)
// - youtubeStatus : "ok" | "cache" | "off" | "unavailable" (status subsistem YouTube
//                    NobarIlmu sendiri; tidak dipakai untuk pesan khusus, cukup informatif)
export default function VideoSection({ videos, searchQuery, status, youtubeVideos, youtubeStatus }) {
  const list = Array.isArray(videos) ? videos : [];
  const ytList = Array.isArray(youtubeVideos) ? youtubeVideos : [];

  if (list.length === 0 && ytList.length === 0) {
    if (!searchQuery) return null;
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      `${searchQuery} pembelajaran`
    )}`;
    return (
      <View>
        {status === "unavailable" ? (
          <View style={styles.notice} accessibilityRole="alert">
            <Ionicons name="cloud-offline-outline" size={16} color="#B26A00" />
            <Text style={styles.noticeText}>
              Video dari NobarIlmu sedang tidak tersedia. Kamu masih bisa mencari video di YouTube.
            </Text>
          </View>
        ) : null}
      <Pressable
        onPress={() => openUrl(url)}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
        accessibilityRole="link"
        accessibilityLabel={`Cari video tentang ${searchQuery} di YouTube`}
      >
        <View style={styles.playBig}>
          <Ionicons name="logo-youtube" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.videoTitle}>Cari video tentang {searchQuery}</Text>
          <Text style={styles.meta}>Video · YouTube</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#8A86A8" />
      </Pressable>
      </View>
    );
  }

  return (
    <View>
      {list.length > 0 ? (
        <>
          <Text style={styles.credit}>Kelas NobarIlmu ✓ dikurasi</Text>
          {list.map((v, i) => (
            <Pressable
              key={v.id || i}
              onPress={() => openUrl(v.url)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
              accessibilityRole="link"
              accessibilityLabel={`Tonton ${v.title}`}
            >
              <View style={styles.thumbWrap}>
                {v.thumbnail ? <Image source={{ uri: v.thumbnail }} style={styles.thumb} /> : null}
                <View style={styles.play}>
                  <Ionicons name="play" size={14} color="#fff" />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.videoTitle} numberOfLines={2}>
                  {v.title}
                </Text>
                <Text style={styles.meta}>
                  {v.classTitle ? `${v.classTitle} · ` : ""}
                  YouTube{formatDuration(v.durationSec) ? ` · ${formatDuration(v.durationSec)}` : ""}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#8A86A8" />
            </Pressable>
          ))}
        </>
      ) : null}

      {ytList.length > 0 ? (
        <>
          <Text style={[styles.credit, list.length > 0 && { marginTop: 12 }]}>
            Dari YouTube · belum dikurasi
          </Text>
          {ytList.map((v, i) => (
            <Pressable
              key={v.id || i}
              onPress={() => openUrl(v.url)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
              accessibilityRole="link"
              accessibilityLabel={`Tonton ${v.title} di YouTube`}
            >
              <View style={styles.thumbWrap}>
                {v.thumbnail ? <Image source={{ uri: v.thumbnail }} style={styles.thumb} /> : null}
                <View style={styles.play}>
                  <Ionicons name="logo-youtube" size={14} color="#fff" />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.videoTitle} numberOfLines={2}>
                  {v.title}
                </Text>
                <Text style={styles.meta}>
                  {v.channel ? `${v.channel} · ` : ""}
                  YouTube{formatDuration(v.durationSec) ? ` · ${formatDuration(v.durationSec)}` : ""}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#8A86A8" />
            </Pressable>
          ))}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  credit: { fontSize: 12, color: "#8A86A8", marginBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#fff", borderRadius: 16, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: "#E7E3FA" },
  thumbWrap: { width: 96, height: 56, borderRadius: 10, overflow: "hidden", backgroundColor: "#E7E3FA" },
  thumb: { width: "100%", height: "100%" },
  play: { position: "absolute", right: 6, bottom: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(30,27,58,0.8)", alignItems: "center", justifyContent: "center" },
  playBig: { width: 44, height: 44, borderRadius: 14, backgroundColor: "#D9304F", alignItems: "center", justifyContent: "center" },
  videoTitle: { fontSize: 14, fontWeight: "700", color: "#1E1B3A" },
  meta: { fontSize: 12, color: "#8A86A8", marginTop: 2 },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: 8, backgroundColor: "#FFF4E0", borderRadius: 12, padding: 10, marginBottom: 8 },
  noticeText: { flex: 1, fontSize: 12, color: "#8A5A00" },
});