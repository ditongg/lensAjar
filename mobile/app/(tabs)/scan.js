import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  ScrollView,
  TextInput,
  Pressable,
  Image,
  KeyboardAvoidingView,
  Platform,
  Linking,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { T, Card, Chip, Button, StateView, SourceBadge } from "../../src/components/ui";
import Mascot from "../../src/components/Mascot";
import TopicRow from "../../src/components/TopicRow";
import ContentTypeBar from "../../src/components/ContentTypeBar";
import VideoSection from "../../src/components/VideoSection";
import { buildContentItems, countByType, filterItems, groupBySubject, typeOf } from "../../src/lib/contentItems";
import { scanObject, scanImage } from "../../src/services/ApiService";
import { useAuth } from "../../src/lib/auth";
import { validateObjectName } from "../../src/lib/validation";
import { openTopic } from "../../src/lib/openTopic";
import { OBJECTS } from "../../src/lib/catalog";
import { COLORS, FONTS, GRADIENTS, SHADOW, subjectStyle } from "../../src/lib/theme";

// Scan Objek: buka kamera langsung -> foto -> AI mengenali benda ->
// daftar rekomendasi belajar lintas mapel (satu benda bisa banyak topik).
// Kalau pengenalan foto gagal / server belum aktif, pengguna bisa memilih
// atau mengetik nama benda secara manual (mode "manual").
//
// mode: camera | analyzing | result | manual
export default function Scan() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const { learning, recordScan, toggleSaved, completionsHas } = useScanHelpers();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef(null);

  const [focused, setFocused] = useState(false);
  const [mode, setMode] = useState("camera");
  const [facing, setFacing] = useState("back");
  const [torch, setTorch] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [photo, setPhoto] = useState(null); // uri foto terakhir
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState(""); // pesan di mode manual
  const [text, setText] = useState("");
  const [textBusy, setTextBusy] = useState(false);
  const [textError, setTextError] = useState("");

  // Kamera hanya aktif saat tab Scan sedang dibuka (hemat baterai)
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        setTorch(false);
        setCameraReady(false);
      };
    }, [])
  );

  const backToCamera = () => {
    setCameraReady(false);
    setMode("camera");
    setPhoto(null);
    setResult(null);
    setNotice("");
    setText("");
    setTextError("");
  };

  const showResult = (res) => {
    setResult(res);
    setMode("result");
    recordScan(res);
  };

  // ---------- Ambil foto ----------
  const capture = async () => {
    if (!cameraRef.current || !cameraReady) return;
    try {
      const shot = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      setPhoto(shot.uri);
      setTorch(false);
      setCameraReady(false);
      setMode("analyzing");

      // Perkecil foto supaya upload cepat (lebar 768 px, JPEG ~100-200 KB)
      const ctx = ImageManipulator.manipulate(shot.uri);
      ctx.resize({ width: 768 });
      const rendered = await ctx.renderAsync();
      const small = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });

      const res = await scanImage(small.base64);
      showResult(res);
    } catch (e) {
      setNotice(friendlyPhotoError(e));
      setMode("manual");
    }
  };

  // ---------- Cari lewat nama benda (manual / dari Beranda) ----------
  const runText = async (value) => {
    const msg = validateObjectName(value);
    if (msg) {
      setTextError(msg);
      return;
    }
    setText(value);
    setTextBusy(true);
    setTextError("");
    try {
      const res = await scanObject(value.trim());
      showResult(res);
    } catch (e) {
      setTextError(e.message || "Gagal mengenali objek");
    } finally {
      setTextBusy(false);
    }
  };

  // Dari Beranda ("Terakhir dipindai") -> langsung cari tanpa kamera
  useEffect(() => {
    if (params.q) {
      setPhoto(null);
      setMode("manual");
      setNotice("");
      runText(String(params.q));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q]);

  const bottomSpace = Math.max(insets.bottom, 12) + 78; // ruang untuk tab bar melayang

  // ================= TAMPILAN =================

  if (mode === "result" && result) {
    return (
      <ResultView
        result={result}
        photo={photo}
        bottomSpace={bottomSpace}
        saved={learning.collection.some((c) => c.id === result.detected.id)}
        onSave={() => toggleSaved({ ...result.detected, topics: result.candidate_topics })}
        isDone={completionsHas}
        onAgain={backToCamera}
      />
    );
  }

  if (mode === "manual") {
    return (
      <ManualView
        photo={photo}
        notice={notice}
        text={text}
        setText={(v) => {
          setText(v);
          setTextError("");
        }}
        busy={textBusy}
        error={textError}
        onSubmit={runText}
        onBack={backToCamera}
        bottomSpace={bottomSpace}
      />
    );
  }

  if (mode === "analyzing") {
    return (
      <View style={styles.black}>
        {photo && <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
        <View style={styles.dim} />
        <View style={styles.analyzing}>
          <View style={styles.analyzeBubble}>
            <ActivityIndicator color={COLORS.primary} size="large" />
            <T w="black" size={18} style={{ marginTop: 10 }}>Mengenali benda...</T>
            <T size={13} color={COLORS.muted} style={{ textAlign: "center" }}>Sedang mencari topik belajar yang cocok</T>
          </View>
        </View>
      </View>
    );
  }

  // ---------- mode camera ----------
  if (!permission) {
    return (
      <View style={styles.black}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <LinearGradient colors={GRADIENTS.haze} style={{ flex: 1 }}>
        <SafeAreaView edges={["top"]} style={[styles.center, { paddingBottom: bottomSpace }]}>
          <View style={styles.glow}>
            <Mascot size={110} />
          </View>
          <T w="black" size={22} style={{ textAlign: "center", marginTop: 16 }}>Boleh pakai kamera?</T>
          <T color={COLORS.muted} style={{ textAlign: "center", marginTop: 6, marginBottom: 18 }}>
            Kamera dipakai untuk memotret benda di sekitarmu,{"\n"}lalu LensAjar mencarikan topik belajarnya.
          </T>
          {permission.canAskAgain ? (
            <Button title="Izinkan kamera" icon="camera" onPress={requestPermission} style={{ alignSelf: "stretch" }} />
          ) : (
            <Button title="Buka Pengaturan" icon="settings" onPress={() => Linking.openSettings()} style={{ alignSelf: "stretch" }} />
          )}
          <Pressable onPress={() => setMode("manual")} style={{ padding: 14 }}>
            <T w="bold" color={COLORS.primary}>Ketik nama benda saja</T>
          </Pressable>
        </SafeAreaView>
      </LinearGradient>
    );
  }

  return (
    <View style={styles.black}>
      {focused && (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing={facing}
          enableTorch={torch}
          onCameraReady={() => setCameraReady(true)}
        />
      )}

      {/* Bingkai bidik */}
      <View pointerEvents="none" style={styles.frameWrap}>
        <View style={styles.frame}>
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
        </View>
      </View>

      <SafeAreaView edges={["top"]} style={styles.topBar} pointerEvents="box-none">
        <View style={styles.hintPill}>
          <Ionicons name="scan" size={14} color="#fff" />
          <T w="bold" size={13} color="#fff">Arahkan kamera ke satu benda</T>
        </View>
        <Pressable onPress={() => setTorch((v) => !v)} style={styles.smallBtn} accessibilityLabel="Senter">
          <Ionicons name={torch ? "flash" : "flash-off"} size={18} color="#fff" />
        </Pressable>
      </SafeAreaView>

      <View style={[styles.controls, { paddingBottom: bottomSpace + 8 }]}>
        <Pressable onPress={() => setMode("manual")} style={styles.sideBtn} accessibilityLabel="Ketik nama benda">
          <Ionicons name="text" size={20} color="#fff" />
          <T w="semibold" size={10} color="#fff">Ketik</T>
        </Pressable>
        <Pressable
          onPress={capture}
          disabled={!cameraReady}
          style={({ pressed }) => [styles.shutter, (pressed || !cameraReady) && { opacity: 0.7 }]}
          accessibilityLabel="Ambil foto"
        >
          <View style={styles.shutterInner} />
        </Pressable>
        <Pressable
          onPress={() => {
            setCameraReady(false);
            setFacing((f) => (f === "back" ? "front" : "back"));
          }}
          style={styles.sideBtn}
          accessibilityLabel="Ganti kamera"
        >
          <Ionicons name="camera-reverse" size={22} color="#fff" />
          <T w="semibold" size={10} color="#fff">Balik</T>
        </Pressable>
      </View>
    </View>
  );
}

// ---------------- Hasil: foto + daftar rekomendasi ----------------
function ResultView({ result, photo, bottomSpace, saved, onSave, isDone, onAgain }) {
  const [filter, setFilter] = useState("semua");

  // Topik kandidat -> daftar konten (modul, kuis, artikel, video)
  const items = useMemo(() => buildContentItems(result.candidate_topics), [result]);
  const counts = useMemo(() => countByType(items), [items]);
  const subjectCount = useMemo(() => new Set(result.candidate_topics.map((t) => t.subject)).size, [result]);
  // Kelompokkan per mapel setelah disaring jenis kontennya
  const groups = useMemo(() => groupBySubject(filterItems(items, filter)), [items, filter]);

  const open = (item) => {
    if (item.url) Linking.openURL(item.url).catch(() => {});
    else openTopic(item.topic, result.detected.name); // modul & kuis dibuka di halaman materi
  };

  return (
    <LinearGradient colors={GRADIENTS.haze} style={{ flex: 1 }}>
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottomSpace + 16 }]} showsVerticalScrollIndicator={false}>
          <SourceBadge source={result.source} />

          {photo && <Image source={{ uri: photo }} style={styles.photo} resizeMode="cover" />}

          <Card style={[styles.detected, photo && { marginTop: -36, marginHorizontal: 12 }]}>
            <View style={styles.emojiBox}>
              <T size={34}>{result.detected.emoji}</T>
            </View>
            <View style={{ flex: 1 }}>
              <T size={12} color={COLORS.muted}>Benda dikenali</T>
              <T w="black" size={21}>{result.detected.name}</T>
              <T size={12} color={COLORS.primary} w="semibold">
                {items.length} konten · {subjectCount} mapel
              </T>
            </View>
            <Pressable onPress={onSave} style={[styles.save, saved && { backgroundColor: COLORS.primary }]} accessibilityLabel="Simpan ke koleksi">
              <Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={20} color={saved ? "#fff" : COLORS.primary} />
            </Pressable>
          </Card>

          {/* Video kurasi NobarIlmu untuk benda ini (dikirim server lewat field `videos`) */}
          <View style={{ marginTop: 18 }}>
            <VideoSection
              videos={result.videos}
              searchQuery={result.detected.name}
              status={result.videosStatus}
              youtubeVideos={result.youtubeVideos}
              youtubeStatus={result.youtubeStatus}
            />
          </View>

          <T w="black" size={18} style={{ marginTop: 22 }}>Mau belajar apa dari {result.detected.name.toLowerCase()}?</T>
          <T size={13} color={COLORS.muted} style={{ marginBottom: 12 }}>Pilih jenis konten, lalu topiknya</T>

          {items.length > 0 && <ContentTypeBar value={filter} onChange={setFilter} counts={counts} />}

          <View style={{ marginTop: 14 }}>
            {items.length === 0 ? (
              <StateView type="empty" message="Belum ada topik untuk benda ini." />
            ) : groups.length === 0 ? (
              <StateView type="empty" message={`Belum ada ${typeOf(filter)?.label.toLowerCase()} untuk benda ini.`} />
            ) : (
              groups.map(([subject, rows]) => {
                const s = subjectStyle(subject);
                return (
                  <View key={subject} style={{ marginBottom: 8 }}>
                    <View style={[styles.subjectTag, { backgroundColor: s.soft }]}>
                      <Ionicons name={s.icon} size={13} color={s.color} />
                      <T w="bold" size={12} color={s.color}>{subject}</T>
                    </View>
                    {rows.map((it) => (
                      <TopicRow
                        key={it.key}
                        item={{ ...it.topic, topic: it.title }}
                        kind={typeOf(it.type)}
                        trailing={it.type === "modul" ? "check" : "chevron"}
                        done={it.type === "modul" && isDone(it.topic.id)}
                        note={it.meta}
                        onPress={() => open(it)}
                      />
                    ))}
                  </View>
                );
              })
            )}
          </View>

          <Button title="Foto benda lain" icon="camera" onPress={onAgain} style={{ marginTop: 8 }} />
        </ScrollView>
      </SafeAreaView>
    </LinearGradient>
  );
}

// ---------------- Manual: pilih / ketik nama benda ----------------
function ManualView({ photo, notice, text, setText, busy, error, onSubmit, onBack, bottomSpace }) {
  return (
    <LinearGradient colors={GRADIENTS.haze} style={{ flex: 1 }}>
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottomSpace + 16 }]} keyboardShouldPersistTaps="handled">
            <Pressable onPress={onBack} style={styles.backBtn} accessibilityLabel="Kembali ke kamera">
              <Ionicons name="camera" size={18} color={COLORS.text} />
              <T w="bold" size={13}>Kembali ke kamera</T>
            </Pressable>

            {photo ? (
              <Image source={{ uri: photo }} style={styles.photoSmall} resizeMode="cover" />
            ) : (
              <View style={{ alignItems: "center", marginVertical: 10 }}>
                <Mascot size={96} />
              </View>
            )}

            {notice ? (
              <View style={styles.notice}>
                <Ionicons name="information-circle" size={18} color="#B26A00" />
                <T size={13} color="#7A4A00" style={{ flex: 1 }}>{notice}</T>
              </View>
            ) : null}

            <T w="black" size={20} style={{ marginTop: 6 }}>{photo ? "Benda apa ini?" : "Ketik nama benda"}</T>
            <T size={13} color={COLORS.muted} style={{ marginBottom: 12 }}>Pilih contoh di bawah atau ketik sendiri</T>

            <View style={styles.chips}>
              {OBJECTS.map((o) => (
                <Chip key={o.id} label={o.name} icon={o.emoji} onPress={() => onSubmit(o.name)} />
              ))}
            </View>

            <View style={styles.composer}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="mis. roda sepeda"
                placeholderTextColor="#B5B2C9"
                style={styles.input}
                returnKeyType="search"
                onSubmitEditing={() => onSubmit(text)}
                autoCapitalize="none"
                editable={!busy}
              />
              <Pressable style={styles.send} onPress={() => onSubmit(text)} disabled={busy} accessibilityLabel="Cari topik">
                {busy ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="arrow-forward" size={20} color="#fff" />}
              </Pressable>
            </View>
            {error ? <T size={12} color={COLORS.danger} style={{ marginTop: 8 }}>{error}</T> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

// Ambil data & aksi yang dipakai layar ini dari context
function useScanHelpers() {
  const { learning, recordScan, toggleSaved } = useAuth();
  const completionsHas = (id) => learning.completions.some((c) => c.moduleId === id);
  return { learning, recordScan, toggleSaved, completionsHas };
}

function friendlyPhotoError(e) {
  const status = e?.status;
  if (status === 422) return e.message; // foto buram / tidak ada benda jelas
  if (status === 503) return "Pengenalan foto belum aktif di server. Pilih atau ketik nama bendanya dulu ya.";
  if (status === 404 || status === 405) return "Server belum mendukung scan foto (perlu versi server terbaru). Pilih atau ketik nama bendanya dulu ya.";
  if (status === 0) return "Tidak bisa terhubung ke server. Pilih atau ketik nama bendanya dulu ya.";
  return `${e?.message || "Foto gagal dikenali"}. Pilih atau ketik nama bendanya dulu ya.`;
}

const CORNER = 34;
const styles = StyleSheet.create({
  black: { flex: 1, backgroundColor: "#000", justifyContent: "center", alignItems: "center" },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(20,16,40,0.45)" },
  analyzing: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", padding: 24 },
  analyzeBubble: { backgroundColor: "#fff", borderRadius: 26, paddingVertical: 24, paddingHorizontal: 28, alignItems: "center", gap: 4, ...SHADOW },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  glow: { backgroundColor: "rgba(255,159,107,0.15)", borderRadius: 100, padding: 18 },

  frameWrap: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", paddingBottom: 80 },
  frame: { width: "72%", aspectRatio: 1 },
  corner: { position: "absolute", width: CORNER, height: CORNER, borderColor: "#fff" },
  tl: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 22 },
  tr: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 22 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 22 },
  br: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 22 },

  topBar: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 8 },
  hintPill: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, marginTop: 8 },
  smallBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", marginTop: 8 },

  controls: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-evenly" },
  sideBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center", gap: 1 },
  shutter: { width: 80, height: 80, borderRadius: 40, borderWidth: 5, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: "#fff" },

  body: { padding: 20 },
  photo: { width: "100%", height: 230, borderRadius: 26, backgroundColor: COLORS.line },
  photoSmall: { width: "100%", height: 180, borderRadius: 22, backgroundColor: COLORS.line, marginBottom: 12 },
  detected: { flexDirection: "row", alignItems: "center", gap: 14 },
  emojiBox: { width: 60, height: 60, borderRadius: 20, backgroundColor: COLORS.peachSoft, alignItems: "center", justifyContent: "center" },
  save: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.primarySoft, alignItems: "center", justifyContent: "center" },
  subjectTag: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 8 },

  backBtn: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: "#fff", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, marginBottom: 14, ...SHADOW },
  notice: { flexDirection: "row", gap: 8, alignItems: "flex-start", backgroundColor: "#FFF4DC", borderRadius: 16, padding: 12, marginBottom: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 },
  composer: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#fff", borderRadius: 22, paddingLeft: 14, padding: 8, borderWidth: 1.5, borderColor: "#DCD4FF", ...SHADOW },
  input: { flex: 1, fontFamily: FONTS.semibold, fontSize: 15, color: COLORS.text, paddingVertical: 8 },
  send: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.text, alignItems: "center", justifyContent: "center" },
});