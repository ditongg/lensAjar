import { Pressable, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

// Jarak dari bawah layar ke tombol. Naikkan atau turunkan angka ini kalau
// posisinya kurang pas di HP-mu.
const ABOVE_BOTTOM = 20;

// Tombol mengambang "chatbot per materi" (Q&A PahamIn khusus topik yang
// sedang dibuka). Dipakai di layar Materi, DI LUAR ScrollView komponen
// Screen, lewat Fragment supaya tetap diam saat halaman digulir:
//   return (
//     <>
//       <Screen>...isi materi...</Screen>
//       <ChatFab object="daun" subject="Biologi" topic="Fotosintesis" />
//     </>
//   );
//
// Selalu kirim context topik materi yang sedang dibuka, supaya Q&A yang
// ditampilkan di layar chat sesuai dengan modul itu (chatbot PahamIn
// bergantung pada materi, bukan obrolan umum).
export default function ChatFab({ object, subject, topic }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const onPress = () => {
    const params = {};
    if (object) params.object = object;
    if (subject) params.subject = subject;
    if (topic) params.topic = topic;
    router.push({ pathname: "/chat", params });
  };

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Tanya soal materi ini"
      style={({ pressed }) => [
        styles.fab,
        { bottom: insets.bottom + ABOVE_BOTTOM },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name="chatbubble-ellipses" size={26} color="#fff" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    right: 22,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#6C4DF6",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#3B2A9E",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  pressed: { transform: [{ scale: 0.94 }], opacity: 0.9 },
});