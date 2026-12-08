import { useEffect, useRef, useState } from "react";
import { View, ScrollView, Pressable, StyleSheet, ActivityIndicator } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { T } from "../src/components/ui";
import { getFaq } from "../src/services/ApiService";
import { COLORS, GRADIENTS } from "../src/lib/theme";

// Layar "chatbot" per materi. Sumber datanya adalah PahamIn (kelompok
// SakitKepala): API Q&A statis per topik, BUKAN chatbot percakapan bebas.
// Supaya tetap terasa seperti chat, setiap pertanyaan yang sering ditanyakan
// ditampilkan sebagai "bubble" yang bisa diketuk pengguna, lalu jawabannya
// muncul sebagai balasan — tanpa kotak input teks bebas, karena tidak ada
// backend percakapan yang benar-benar memprosesnya.
export default function Chat() {
  const { object, subject, topic } = useLocalSearchParams();
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState([]);
  // Riwayat bubble yang sudah "dibuka" pengguna, urut sesuai yang diketuk.
  const [thread, setThread] = useState([]);
  const [askedIds, setAskedIds] = useState(new Set());
  const scrollRef = useRef(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getFaq(topic || object || "")
      .then((items) => {
        if (!alive) return;
        setQuestions(items.map((qa, i) => ({ id: `q${i}`, ...qa })));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [topic, object]);

  const ask = (q) => {
    if (askedIds.has(q.id)) return;
    setAskedIds((prev) => new Set(prev).add(q.id));
    setThread((t) => [...t, { id: `u-${q.id}`, from: "user", text: q.question }, { id: `b-${q.id}`, from: "bot", text: q.answer }]);
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
  };

  const remaining = questions.filter((q) => !askedIds.has(q.id));
  const greeting = topic
    ? `Halo! Ini pertanyaan yang sering ditanyakan soal "${topic}". Ketuk salah satu untuk lihat jawabannya.`
    : "Halo! Ketuk salah satu pertanyaan di bawah untuk lihat jawabannya.";

  return (
    <LinearGradient colors={GRADIENTS.haze} style={{ flex: 1 }}>
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="Kembali" style={styles.backBtn}>
            <Ionicons name="chevron-back" size={22} color={COLORS.text} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <T w="black" size={17}>Tanya soal materi</T>
            {!!(topic || object) && (
              <T size={12} color={COLORS.muted} numberOfLines={1}>
                {topic || object}
              </T>
            )}
          </View>
        </View>

        <View style={styles.banner}>
          <Ionicons name="information-circle-outline" size={14} color="#5B4A9E" />
          <T size={11.5} color="#4A3B82" style={{ flex: 1 }}>
            Jawaban berasal dari daftar pertanyaan umum PahamIn (kelompok SakitKepala), bukan obrolan bebas.
          </T>
        </View>

        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.body}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          <View style={[styles.bubble, styles.bubbleBot]}>
            <T size={14} color={COLORS.text}>{greeting}</T>
          </View>

          {thread.map((m) => (
            <View key={m.id} style={[styles.bubble, m.from === "user" ? styles.bubbleUser : styles.bubbleBot]}>
              <T size={14} color={m.from === "user" ? "#fff" : COLORS.text} style={{ lineHeight: 20 }}>
                {m.text}
              </T>
            </View>
          ))}

          {loading && (
            <View style={{ paddingVertical: 20, alignItems: "center" }}>
              <ActivityIndicator color={COLORS.primary} />
            </View>
          )}

          {!loading && questions.length === 0 && (
            <View style={[styles.bubble, styles.bubbleBot]}>
              <T size={14} color={COLORS.muted}>
                Belum ada pertanyaan umum untuk topik ini. Coba tanyakan langsung ke guru atau orang tuamu, ya!
              </T>
            </View>
          )}
        </ScrollView>

        {remaining.length > 0 && (
          <View style={styles.suggestWrap}>
            <T size={11.5} color={COLORS.muted} style={{ marginBottom: 8, marginLeft: 4 }}>
              Pertanyaan yang sering ditanyakan
            </T>
            <View style={{ gap: 8 }}>
              {remaining.map((q) => (
                <Pressable key={q.id} onPress={() => ask(q)} style={({ pressed }) => [styles.chip, { opacity: pressed ? 0.7 : 1 }]}>
                  <Ionicons name="help-circle-outline" size={16} color={COLORS.primary} />
                  <T size={13} w="semibold" color={COLORS.text} style={{ flex: 1 }} numberOfLines={2}>
                    {q.question}
                  </T>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.muted} />
                </Pressable>
              ))}
            </View>
          </View>
        )}
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  banner: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 8, padding: 10, borderRadius: 12, backgroundColor: "#ECE8FB" },
  body: { padding: 16, paddingBottom: 24, gap: 10 },
  bubble: { maxWidth: "82%", padding: 12, borderRadius: 16 },
  bubbleBot: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#E7E3FA", alignSelf: "flex-start", borderBottomLeftRadius: 4 },
  bubbleUser: { backgroundColor: COLORS.primary, alignSelf: "flex-end", borderBottomRightRadius: 4 },
  suggestWrap: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16, borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.06)" },
  chip: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#fff", borderWidth: 1, borderColor: "#E7E3FA", borderRadius: 14, padding: 12 },
});