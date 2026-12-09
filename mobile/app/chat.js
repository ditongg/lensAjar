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
import { getFaq, mulaiSesiTanya, kirimRingkasanTanya, explainTanyaError } from "../src/services/ApiService";
import { COLORS, FONTS, GRADIENTS } from "../src/lib/theme";

// Layar "chatbot" per materi.
// - Chip "contoh pertanyaan" (bawah layar) -> jawaban instan dari data FAQ
//   statis PahamIn (Bagian A), gratis, tidak makan kuota.
// - Pertanyaan yang DIKETIK bebas -> langsung ditanyakan ke PahamIn lewat
//   sesi belajar AI (Bagian B), tanpa perlu klik tombol konfirmasi dulu.
//   Ini makan kuota harian (5x/hari per user) dan user diminta menulis
//   ringkasan pemahaman dulu sebelum jawaban lengkapnya dibuka.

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
  // Sesi belajar PahamIn yang sedang berlangsung (status LOCKED, menunggu
  // user menulis ringkasan pemahaman sebelum final_result dibuka).
  // null kalau tidak ada sesi aktif.
  const [session, setSession] = useState(null);
  const [sessionBusy, setSessionBusy] = useState(false);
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

  // Balas dengan jeda singkat + "sedang mengetik", dipakai buat jawaban
  // instan dari chip (data statis, tidak ada jeda jaringan sama sekali).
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

  // Tambahkan balasan bot langsung ke thread, tanpa jeda buatan -- dipakai
  // setelah menunggu jawaban asli dari PahamIn (yang sudah ada jeda
  // jaringannya sendiri, bisa sampai puluhan detik).
  const replyNow = (botText) => {
    setThread((t) => [...t, { id: `b-${Date.now()}`, from: "bot", text: botText }]);
    scrollDown();
  };

  // Ketuk salah satu chip pertanyaan yang disarankan -> jawaban instan dari
  // data FAQ statis PahamIn (Bagian A), tidak makan kuota AI.
  const ask = (q) => {
    if (typing || sessionBusy) return;
    setThread((t) => [...t, { id: `u-${q.id}-${Date.now()}`, from: "user", text: q.question }]);
    scrollDown();
    reply(q.answer, q.id);
  };

  // Mulai sesi belajar PahamIn (Bagian B, motong 1 kuota harian). Dipanggil
  // langsung setiap kali user mengetik & mengirim pertanyaan bebas, tanpa
  // tombol konfirmasi dulu. Bisa menunggu sampai ~1 menit (endpoint ini
  // memanggil AI di balik layar).
  const startTanyaSesi = async (question) => {
    setSessionBusy(true);
    setTyping(true);
    scrollDown();
    const r = await mulaiSesiTanya(topic || object || "", question);
    setTyping(false);
    setSessionBusy(false);
    if (!r.ok) {
      replyNow(explainTanyaError(r.code));
      return;
    }
    setSession({ id: r.data.session_id, attemptsLeft: r.data.attempts_left });
    replyNow(r.data.explanation);
  };

  // Ketik pertanyaan sendiri -> langsung ditanyakan ke PahamIn (AI).
  const send = () => {
    const value = text.trim();
    if (!value || typing || sessionBusy) return;
    setText("");
    setThread((t) => [...t, { id: `u-${Date.now()}`, from: "user", text: value }]);
    scrollDown();
    startTanyaSesi(value);
  };

  // Kirim ringkasan pemahaman (checkpoint). Lolos -> final_result dibuka.
  // Gagal -> feedback + sisa percobaan; percobaan habis -> sesi ditutup,
  // user diajak mulai pertanyaan baru (tidak akan pernah dapat final_result
  // untuk sesi ini lagi, sesuai aturan PahamIn).
  const submitRingkasan = async () => {
    const value = text.trim();
    if (!value || sessionBusy || typing || !session) return;
    if (value.length < 30) {
      replyNow("Ringkasannya masih kependekan (minimal 30 karakter) -- coba jelaskan lagi dengan kata-katamu sendiri ya.");
      return;
    }
    setText("");
    setThread((t) => [...t, { id: `u-sum-${Date.now()}`, from: "user", text: value }]);
    scrollDown();
    setSessionBusy(true);
    const r = await kirimRingkasanTanya(session.id, value);
    setSessionBusy(false);
    if (!r.ok) {
      replyNow(explainTanyaError(r.code));
      setSession(null);
      return;
    }
    const d = r.data;
    if (d.passed) {
      replyNow(`${d.feedback}\n\n${d.final_result}`);
      setSession(null);
    } else if (d.locked_final || d.attempts_left <= 0) {
      replyNow(`${d.feedback}\n\nPercobaanmu untuk pertanyaan ini sudah habis. Coba tanyakan pertanyaan baru ya.`);
      setSession(null);
    } else {
      replyNow(`${d.feedback}\n\nCoba tulis ringkasan yang lebih lengkap lagi ya (sisa percobaan: ${d.attempts_left}).`);
      setSession((s) => ({ ...s, attemptsLeft: d.attempts_left }));
    }
  };

  const handleSubmit = () => (session ? submitRingkasan() : send());
  const cancelSession = () => {
    setSession(null);
    setText("");
  };

  const remaining = useMemo(() => questions.filter((q) => !askedIds.has(q.id)), [questions, askedIds]);
  const greeting = topic
    ? `Halo! Ketik pertanyaanmu soal "${topic}" dan aku tanyakan langsung ke PahamIn (AI), atau ketuk salah satu contoh di bawah buat jawaban instan.`
    : "Halo! Ketik pertanyaanmu dan aku tanyakan langsung ke PahamIn (AI), atau ketuk salah satu contoh di bawah buat jawaban instan.";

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
          <Ionicons name="sparkles-outline" size={14} color="#5B4A9E" />
          <T size={11.5} color="#4A3B82" style={{ flex: 1 }}>
            Pertanyaan yang kamu ketik dijawab langsung oleh AI PahamIn (kelompok SakitKepala). Jatah tanya-AI terbatas 5x/hari, dan kamu akan diminta menulis ringkasan pemahaman dulu sebelum lihat jawaban lengkap.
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
                    ? "Contoh pertanyaan siap-pakai sedang tidak bisa dimuat, tapi kamu tetap bisa ketik pertanyaan bebas -- akan ditanyakan langsung ke PahamIn (AI)."
                    : faqStatus === "disabled"
                      ? "Fitur contoh pertanyaan belum diaktifkan di server, tapi kamu tetap bisa ketik pertanyaan bebas -- akan ditanyakan langsung ke PahamIn (AI)."
                      : "Belum ada contoh pertanyaan siap-pakai untuk topik ini. Coba ketik pertanyaanmu sendiri -- akan ditanyakan langsung ke PahamIn (AI)."}
                </T>
              </View>
            )}
          </ScrollView>

          {sessionBusy && (
            <View style={styles.sessionBanner}>
              <ActivityIndicator color="#5B4A9E" size="small" />
              <T size={11.5} color="#4A3B82" style={{ flex: 1 }}>
                Menghubungi PahamIn (AI)... bisa sampai 1 menit.
              </T>
            </View>
          )}

          {session && !sessionBusy && (
            <View style={styles.sessionBanner}>
              <Ionicons name="lock-closed-outline" size={15} color="#5B4A9E" style={{ marginTop: 1 }} />
              <T size={11.5} color="#4A3B82" style={{ flex: 1 }}>
                Tulis ringkasan pemahamanmu pakai kata-kata sendiri (jangan menyalin penjelasan) buat buka jawaban lengkapnya. Sisa percobaan: {session.attemptsLeft}.
              </T>
              <Pressable onPress={cancelSession} hitSlop={8} disabled={sessionBusy}>
                <T size={11.5} w="bold" color="#5B4A9E">Batal</T>
              </Pressable>
            </View>
          )}

          {!session && !sessionBusy && remaining.length > 0 && (
            <View style={styles.suggestWrap}>
              <T size={11.5} color={COLORS.muted} style={{ marginBottom: 8, marginLeft: 4 }}>
                Contoh pertanyaan (jawaban instan)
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
              placeholder={session ? "Tulis ringkasan pemahamanmu..." : "Ketik pertanyaanmu..."}
              placeholderTextColor="#B5B2C9"
              style={styles.input}
              returnKeyType="send"
              onSubmitEditing={handleSubmit}
              editable={!typing && !sessionBusy}
              multiline
            />
            <Pressable
              onPress={handleSubmit}
              disabled={typing || sessionBusy || !text.trim()}
              style={[styles.sendBtn, (typing || sessionBusy || !text.trim()) && { opacity: 0.5 }]}
              accessibilityLabel={session ? "Kirim ringkasan" : "Kirim pertanyaan"}
            >
              {sessionBusy ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="send" size={18} color="#fff" />}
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
  sessionBanner: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: "#ECE8FB" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#fff", borderWidth: 1, borderColor: "#E7E3FA", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 10, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 14 },
  input: { flex: 1, fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.text, backgroundColor: "#fff", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1.5, borderColor: "#DCD4FF", maxHeight: 100 },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.primary, alignItems: "center", justifyContent: "center", marginBottom: 2 },
});