import { View, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, SHADOW, subjectStyle } from "../lib/theme";
import { T, IconBubble } from "./ui";

// Baris topik bergaya "habit": ikon mapel, judul, keterangan, lingkaran centang.
// Opsional (dipakai daftar konten di hasil scan):
//  - kind: salah satu CONTENT_TYPES -> ikon & warna mengikuti jenis konten
//  - trailing: "check" (default, lingkaran centang) | "chevron" (buka halaman/tautan)
export default function TopicRow({ item, done, note, onPress, kind, trailing = "check" }) {
  const s = subjectStyle(item.subject);
  const icon = kind ? { name: kind.icon, color: kind.ink, bg: kind.soft } : { name: s.icon, color: s.color, bg: s.soft };
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}>
      <IconBubble name={icon.name} color={icon.color} bg={icon.bg} size={42} />
      <View style={{ flex: 1 }}>
        <T w="bold" size={15}>{item.topic}</T>
        <T size={12} color={COLORS.muted}>
          {kind && (
            <T w="bold" size={12} color={kind.ink}>{kind.label} · </T>
          )}
          {note || `${item.subject} · ${item.level || "SD"} · ${item.minutes || 5} menit`}
        </T>
      </View>
      {trailing === "chevron" ? (
        <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
      ) : done ? (
        <View style={[styles.check, { backgroundColor: COLORS.green, borderColor: COLORS.green }]}>
          <Ionicons name="checkmark" size={15} color="#fff" />
        </View>
      ) : (
        <View style={styles.check} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fff",
    borderRadius: 20,
    padding: 12,
    marginBottom: 10,
    ...SHADOW,
    shadowOpacity: 0.05,
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: COLORS.line,
    alignItems: "center",
    justifyContent: "center",
  },
});
