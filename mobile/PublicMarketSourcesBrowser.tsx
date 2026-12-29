import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { WebView } from "react-native-webview";

type SourceId = "tsetmc" | "codal";

const SOURCES: Record<SourceId, { label: string; url: string; description: string }> = {
  tsetmc: {
    label: "TSETMC",
    url: "https://www.tsetmc.com/MarketOverall",
    description: "نمای کلی بازار، شاخص‌ها و دیده‌بان رسمی بازار",
  },
  codal: {
    label: "کدال",
    url: "https://www.codal.ir/",
    description: "سامانه اطلاع‌رسانی ناشران و گزارش‌های رسمی",
  },
};

/** Public source viewer only. Data ingestion runs independently in the market pipeline. */
export default function PublicMarketSourcesBrowser() {
  const [selected, setSelected] = useState<SourceId>("tsetmc");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState("");

  const source = SOURCES[selected];
  return (
    <View style={styles.root}>
      <Text style={styles.title}>منابع رسمی بازار</Text>
      <Text style={styles.description}>{source.description}</Text>
      <View style={styles.switchRow}>
        {(Object.keys(SOURCES) as SourceId[]).map((id) => (
          <TouchableOpacity
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: selected === id }}
            onPress={() => {
              setSelected(id);
              setLoading(true);
              setError("");
            }}
            style={[styles.switchButton, selected === id && styles.switchButtonActive]}
          >
            <Text style={[styles.switchText, selected === id && styles.switchTextActive]}>{SOURCES[id].label}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => {
            setLoading(true);
            setError("");
            setReloadKey((value) => value + 1);
          }}
          style={styles.reloadButton}
        >
          <Text style={styles.switchText}>بازخوانی</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.note}>
        این صفحه فقط برای مشاهده وب‌سایت است. دریافت و تجمیع داده‌ها مستقل از باز بودن این صفحه و در موتور پایش انجام می‌شود.
      </Text>
      <View style={styles.webContainer}>
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#d7bd75" />
            <Text style={styles.description}>در حال بارگذاری {source.label}...</Text>
          </View>
        ) : null}
        <WebView
          key={`${selected}-${reloadKey}`}
          source={{ uri: source.url }}
          style={styles.web}
          originWhitelist={["https://*"]}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          setSupportMultipleWindows={false}
          onLoadStart={() => { setLoading(true); setError(""); }}
          onLoadEnd={() => setLoading(false)}
          onError={(event) => {
            setLoading(false);
            setError(event.nativeEvent.description || "بارگذاری صفحه منبع ناموفق بود.");
          }}
          onHttpError={(event) => {
            if (event.nativeEvent.statusCode >= 400) {
              setError(`خطای HTTP ${event.nativeEvent.statusCode} در منبع ${source.label}`);
            }
          }}
        />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 640, gap: 10 },
  title: { color: "#f1d88b", fontSize: 20, fontWeight: "800", textAlign: "right" },
  description: { color: "#aaa398", fontSize: 12, textAlign: "right" },
  switchRow: { flexDirection: "row-reverse", gap: 8 },
  switchButton: { flex: 1, borderWidth: 1, borderColor: "#51452b", borderRadius: 10, padding: 11, alignItems: "center" },
  switchButtonActive: { backgroundColor: "#d7bd75", borderColor: "#d7bd75" },
  switchText: { color: "#e5d7b1", fontSize: 12, fontWeight: "800" },
  switchTextActive: { color: "#171511" },
  reloadButton: { borderWidth: 1, borderColor: "#51452b", borderRadius: 10, padding: 11, alignItems: "center" },
  note: { color: "#e4c57c", fontSize: 11, lineHeight: 18, textAlign: "right" },
  webContainer: { flex: 1, minHeight: 520, borderRadius: 12, overflow: "hidden", backgroundColor: "#101010", borderWidth: 1, borderColor: "#39352a" },
  web: { flex: 1, backgroundColor: "#101010" },
  loading: { position: "absolute", zIndex: 2, top: 10, left: 0, right: 0, alignItems: "center", gap: 6 },
  error: { color: "#ff9d91", fontSize: 12, textAlign: "right" },
});
