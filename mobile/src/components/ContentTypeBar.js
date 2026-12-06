import { ScrollView, Pressable, View, StyleSheet } from "react-native";
import { COLORS } from "../lib/theme";
import { CONTENT_TYPES } from "../lib/contentItems";
import { T } from "./ui";

// Bar filter jenis konten: Semua · Video · Artikel · Modul · Kuis.
// Target sentuh minimal 44 px, status terpilih jelas, ada angka jumlah.
// Dipakai di layar Scan; ditaruh di dalam ScrollView yang ber-padding 20,
// jadi bar dibuat melebar sampai tepi layar (margin -20) supaya chip yang
// terpotong memberi petunjuk bahwa bar bisa digeser.
export default function ContentTypeBar({ value, onChange, counts }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.bar}
      contentContainerStyle={styles.content}
      accessibilityRole="tablist"
    >
      {CONTENT_TYPES.map((t) => {
        const on = t.id === value;
        const n = counts[t.id] ?? 0;
        return (
          <Pressable
            key={t.id}
            onPress={() => onChange(t.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${t.label}, ${n} konten`}
            style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: 0.85 }]}
          >
            <T w="bold" size={14} color={on ? "#fff" : COLORS.text}>{t.label}</T>
            <View style={[styles.count, on && styles.countOn]}>
              <T w="bold" size={12} color={on ? "#fff" : COLORS.primaryDark}>{n}</T>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bar: { marginHorizontal: -20, flexGrow: 0 },
  content: { paddingHorizontal: 20, paddingVertical: 4, gap: 8 },
  chip: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: "#fff",
    borderWidth: 1.5,
    borderColor: "#DCD4FF",
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  count: { minWidth: 22, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: COLORS.primarySoft, alignItems: "center" },
  countOn: { backgroundColor: "rgba(255,255,255,0.25)" },
});
