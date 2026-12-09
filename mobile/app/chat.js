import { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  ScrollView,
  Pressable,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { T } from "../src/components/ui";
import { getFaq } from "../src/services/ApiService";
import { COLORS, FONTS, GRADIENTS } from "../src/lib/theme";

// Layar "chatbot" per materi. Sumber datanya adalah PahamIn (kelompok
// SakitKepala): API Q&A statis per topik, BUKAN chatbot percakapan bebas
// dengan AI generatif. Supaya tetap terasa seperti ngobrol sama chatbot,
// pengguna bisa KETIK pertanyaan bebas (tidak cuma pilih dari daftar) --
// jawabannya dicari dengan mencocokkan kata kunci ke pertanyaan yang
// sudah ada di PahamIn, lalu "diketik" dengan jeda singkat biar berasa
// seperti direspons asisten, bukan sekadar membuka data statis.
// Kalau tidak ada yang cukup mirip, chatbot jujur bilang tidak tahu --
// tidak pernah mengarang jawaban.

// Kata umum yang diabaikan saat mencocokkan kata kunci, supaya pertanyaan
// seperti "apa itu rekursi" dan "kenapa pakai rekursi" sama-sama nyambung
// ke kata kunci "rekursi".
const STOPWORDS = new Set([
  "apa", "apakah", "adalah", "yang", "itu", "ini", "bagaimana", "kenapa", "mengapa",
  "dan", "di", "ke", "dari", "untuk", "dengan", "atau", "pada", "dalam", "akan",
  "bisa", "saya", "kamu", "aku", "kok", "sih", "dong", "ya", "gimana", "tolong",
  "jelaskan", "tentang", "contoh", "fungsi", "cara",
]);

const normalize = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const keywords = (s) => normalize(s).split(" ").filter((w) => w.length > 2 && !STOPWORDS.has(w));

// Cari pertanyaan PahamIn yang kata kuncinya paling mirip dengan yang
// diketik pengguna. null kalau tidak ada yang cukup mirip (di bawah ambang).
function bestMatch(query, pool) {
  const qWords = new Set(keywords(query));
  if (!qWords.size || !pool.length) return null;
  let best = null;
  let bestScore = 0;
  for (const item of pool) {
    const qq = keywords(item.question);
    if (!qq.length) continue;
    const overlap = qq.filter((w) => qWords.has(w)).length;
    const score = overlap / qq.length;
    if (overlap > 0 && score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore >= 0.34 ? best : null;
}

const FALLBACKS = [
  "Hmm, aku belum punya jawaban pasti untuk itu. Coba lihat pertanyaan di bawah, atau tanyakan ke gurumu ya.",
  "Pertanyaan itu belum ada di data PahamIn untuk topik ini. Coba ketik dengan kata kunci lain, atau pilih dari daftar di bawah.",
  "Aku belum bisa jawab yang itu dengan yakin. Yuk coba salah satu pertanyaan yang sudah disiapkan di bawah ini.",
];

export default function Chat() {
  const { object, subject, topic } = useLocalSearchParams();
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState([]);
  const [faqStatus, setFaqStatus] = useState("ok");
  // Riwayat percakapan: pertanyaan dari chip ATAU ketikan bebas, dan balasannya.
  const [thread, setThread] = useState([]);
  const [askedIds, setAskedIds] = useState(new Set());
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getFaq(topic || object || "")
      .then(({ items, status }) => {
        if (!alive) return;
        setQuestions(items.map((qa, i) => ({ id: `q${i}`, ...qa })));
        setFaqStatus(status);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [topic, object]);

  const scrollDown = () => requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));

  // Balas dengan jeda singkat + "sedang mengetik", biar berasa direspons
  // chatbot beneran walau sumbernya data statis.
  const reply = (botText, matchedId) => {
    setTyping(true);
    scrollDown();
    const delay = 500 + Math.random() * 500;
    setTimeout(() => {
      if (matchedId) setAskedIds((prev) => new Set(prev).add(matchedId));
      setThread((t) => [...t, { id: `b-${Date.now()}`, from: "bot", text: botText }]);
      setTyping(false);
      scrollDown();
    }, delay);
  };

  // Ketuk salah satu chip pertanyaan yang disarankan.
  const ask = (q) => {
    if (typing) return;
    setThread((t) => [...t, { id: `u-${q.id}-${Date.now()}`, from: "user", text: q.question }]);
    scrollDown();
    reply(q.answer, q.id);
  };

  // Ketik pertanyaan sendiri -> dicocokkan ke data PahamIn.
  const send = () => {
    const value = text.trim();
    if (!value || typing) return;
    setText("");
    setThread((t) => [...t, { id: `u-${Date.now()}`, from: "user", text: value }]);
    scrollDown();

    const match = bestMatch(value, questions);
    if (match) {
      reply(match.answer, match.id);
    } else {
      reply(FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)]);
    }
  };

  const remaining = useMemo(() => questions.filter((q) => !askedIds.has(q.id)), [questions, askedIds]);
  const greeting = topic
    ? `Halo! Aku bisa bantu jawab soal "${topic}". Ketik pertanyaanmu, atau ketuk salah satu contoh di bawah.`
    : "Halo! Ketik pertanyaanmu, atau ketuk salah satu contoh di bawah.";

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
            Jawaban berdasarkan data PahamIn (kelompok SakitKepala) untuk topik ini, bukan AI generatif bebas.
          </T>
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={8}>
          <ScrollView
            ref={scrollRef}
            style={{ flex: 1 }}
            contentContainerStyle={styles.body}
            onContentSizeChange={scrollDown}
            keyboardShouldPersistTaps="handled"
          >
            <View style={[styles.bubble, styles.bubbleBot]}>
              <T size={14} color={COLORS.text} style={{ lineHeight: 20 }}>{greeting}</T>
            </View>

            {thread.map((m) => (
              <View key={m.id} style={[styles.bubble, m.from === "user" ? styles.bubbleUser : styles.bubbleBot]}>
                <T size={14} color={m.from === "user" ? "#fff" : COLORS.text} style={{ lineHeight: 20 }}>
                  {m.text}
                </T>
              </View>
            ))}

            {typing && (
              <View style={[styles.bubble, styles.bubbleBot, { flexDirection: "row", gap: 4, paddingVertical: 14 }]}>
                <View style={styles.dot} />
                <View style={[styles.dot, { opacity: 0.6 }]} />
                <View style={[styles.dot, { opacity: 0.35 }]} />
              </View>
            )}

            {loading && (
              <View style={{ paddingVertical: 20, alignItems: "center" }}>
                <ActivityIndicator color={COLORS.primary} />
              </View>
            )}

            {!loading && questions.length === 0 && thread.length === 0 && (
              <View style={[styles.bubble, styles.bubbleBot]}>
                <T size={14} color={COLORS.muted} style={{ lineHeight: 20 }}>
                  {faqStatus === "unavailable"
                    ? "Layanan Q&A PahamIn sedang tidak bisa dihubungi (bukan berarti topik ini tidak ada datanya). Coba lagi beberapa saat, atau tanyakan ke guru/orang tuamu dulu ya."
                    : faqStatus === "disabled"
                      ? "Fitur tanya-jawab PahamIn belum diaktifkan di server. Coba tanyakan ke guru atau orang tuamu ya!"
                      : "Belum ada data pertanyaan dari PahamIn untuk topik ini. Kamu tetap bisa coba tanya, tapi aku mungkin belum bisa jawab -- coba juga tanyakan ke guru atau orang tuamu ya!"}
                </T>
              </View>
            )}
          </ScrollView>

          {remaining.length > 0 && (
            <View style={styles.suggestWrap}>
              <T size={11.5} color={COLORS.muted} style={{ marginBottom: 8, marginLeft: 4 }}>
                Contoh pertanyaan
              </T>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
                {remaining.map((q) => (
                  <Pressable key={q.id} onPress={() => ask(q)} disabled={typing} style={({ pressed }) => [styles.chip, { opacity: pressed || typing ? 0.6 : 1 }]}>
                    <Ionicons name="help-circle-outline" size={15} color={COLORS.primary} />
                    <T size={12.5} w="semibold" color={COLORS.text} numberOfLines={2} style={{ maxWidth: 220 }}>
                      {q.question}
                    </T>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Ketik pertanyaanmu..."
              placeholderTextColor="#B5B2C9"
              style={styles.input}
              returnKeyType="send"
              onSubmitEditing={send}
              editable={!typing}
              multiline
            />
            <Pressable
              onPress={send}
              disabled={typing || !text.trim()}
              style={[styles.sendBtn, (typing || !text.trim()) && { opacity: 0.5 }]}
              accessibilityLabel="Kirim pertanyaan"
            >
              <Ionicons name="send" size={18} color="#fff" />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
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
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.primary },
  suggestWrap: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.06)" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#fff", borderWidth: 1, borderColor: "#E7E3FA", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 10, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 14 },
  input: { flex: 1, fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.text, backgroundColor: "#fff", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1.5, borderColor: "#DCD4FF", maxHeight: 100 },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center", marginBottom: 2 },
});