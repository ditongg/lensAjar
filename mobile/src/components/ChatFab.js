import { Pressable, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

// Jarak dari atas tab bar ke tombol. Naikkan atau turunkan angka ini kalau
// posisinya kurang pas di HP-mu.
const ABOVE_TAB_BAR = 72;

// Tombol mengambang "Tanya AI". Menaruhnya di Beranda:
//   <View style={{ flex: 1 }}>
//     <ScrollView>...isi beranda...</ScrollView>
//     <ChatFab />
//   </View>
// ChatFab harus berada di LUAR ScrollView, supaya tidak ikut bergulir.
//
// Tanpa props, ia membuka chat umum. Props opsional membawa konteks:
//   <ChatFab object="bola" subject="Fisika" topic="Gaya dan Pantulan" />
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
      accessibilityLabel="Tanya AI"
      style={({ pressed }) => [
        styles.fab,
        { bottom: insets.bottom + ABOVE_TAB_BAR },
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