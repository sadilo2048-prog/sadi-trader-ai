import React, { useState } from "react";
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

type Probe = {
  source: string;
  endpoint: string;
  status: string;
  http_status?: number | null;
  content_type?: string | null;
  record_count?: number | null;
  payload_keys?: string[] | null;
  sample_records?: string[] | null;
  received_at?: string | null;
  error?: string | null;
};

const SOURCES = [
  {
    source: "درگاه بورس تهران (TSE)",
    endpoint:
      "https://webgw.tse.ir/InstrumentProvider/api/v1/MarketWatch/MarketWatchCash/fa",
  },
  {
    source: "شبکه TSETMC",
    endpoint:
      "https://cdn.tsetmc.com/api/Index/GetIndexB1LastAll/SelectedIndexes/1",
  },
];

async function probeSource(item: (typeof SOURCES)[number]): Promise<Probe> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(item.endpoint, {
      method: "GET",
      headers: { Accept: "application/json, text/plain, */*" },
      signal: controller.signal,
    });
    const contentType = response.headers.get("content-type");
    if (!response.ok) {
      return {
        ...item,
        status: "http_error",
        http_status: response.status,
        content_type: contentType,
        error: `HTTP ${response.status}`,
      };
    }
    const body = await response.text();
    if (!body.trim()) {
      return {
        ...item,
        status: "empty",
        http_status: response.status,
        content_type: contentType,
        record_count: 0,
      };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return {
        ...item,
        status: "invalid_payload",
        http_status: response.status,
        content_type: contentType,
        error: "پاسخ JSON معتبر نیست",
      };
    }
    const objectPayload =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : null;
    const nestedRows = objectPayload
      ? Object.values(objectPayload).find(Array.isArray)
      : null;
    const rows = Array.isArray(payload)
      ? payload
      : Array.isArray(nestedRows)
        ? nestedRows
        : objectPayload
          ? [objectPayload]
          : [];
    const sampleRows = rows.slice(0, 3);
    const firstRecord = sampleRows.find(
      (row) => row && typeof row === "object" && !Array.isArray(row),
    ) as Record<string, unknown> | undefined;
    const keys = firstRecord
      ? Object.keys(firstRecord).slice(0, 30)
      : objectPayload
        ? Object.keys(objectPayload).slice(0, 30)
        : null;
    const isEmpty =
      body.trim() === "{}" ||
      body.trim() === "[]" ||
      (Array.isArray(payload) && payload.length === 0) ||
      (Array.isArray(nestedRows) && nestedRows.length === 0);
    return {
      ...item,
      status: isEmpty ? "empty" : "reachable",
      http_status: response.status,
      content_type: contentType,
      record_count: Array.isArray(payload)
        ? payload.length
        : Array.isArray(nestedRows)
          ? nestedRows.length
          : keys?.length ?? null,
      payload_keys: keys,
      sample_records: sampleRows.map((row) => {
        try {
          const serialized = JSON.stringify(row, null, 2);
          return serialized.length > 1400
            ? `${serialized.slice(0, 1400)}… [نمایش کوتاه‌شده]`
            : serialized;
        } catch {
          return String(row);
        }
      }),
      received_at: new Date().toLocaleString("fa-IR"),
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "مهلت پاسخ تمام شد"
        : error instanceof Error
          ? error.message
          : "خطای ناشناخته شبکه";
    return { ...item, status: "unavailable", error: message };
  } finally {
    clearTimeout(timer);
  }
}

export default function App() {
  const [results, setResults] = useState<Probe[]>([]);
  const [loading, setLoading] = useState(false);
  const [testedAt, setTestedAt] = useState("");

  const runProbe = async () => {
    setLoading(true);
    setResults([]);
    const checked = await Promise.all(SOURCES.map(probeSource));
    setResults(checked);
    setTestedAt(new Date().toLocaleString("fa-IR"));
    setLoading(false);
  };

  const reachable = results.filter((item) => item.status === "reachable").length;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.eyebrow}>SADI / MARKET INTELLIGENCE</Text>
        <Text style={styles.title}>SADI TRADER AI</Text>
        <Text style={styles.subtitle}>آزمایش مستقیم اتصال بازار از اینترنت گوشی</Text>

        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>حالت تشخیصی؛ فقط‌خواندنی</Text>
          <Text style={styles.noticeText}>
            هیچ سفارش خرید یا فروشی ثبت نمی‌شود. پاسخ موفق شبکه به‌تنهایی به معنی زنده،
            کامل یا قابل معامله بودن داده نیست.
          </Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          disabled={loading}
          onPress={runProbe}
          style={[styles.button, loading && styles.buttonDisabled]}
        >
          {loading ? (
            <ActivityIndicator color="#101010" />
          ) : (
            <Text style={styles.buttonText}>بررسی اتصال منابع بازار</Text>
          )}
        </TouchableOpacity>

        {testedAt ? <Text style={styles.timestamp}>آخرین بررسی: {testedAt}</Text> : null}

        {results.length > 0 ? (
          <View style={styles.summary}>
            <Text style={styles.summaryTitle}>
              {reachable === results.length
                ? "هر دو منبع پاسخ داده‌اند"
                : reachable > 0
                  ? "اتصال ناقص است"
                  : "فعلاً هیچ منبعی پاسخ نداده است"}
            </Text>
            <Text style={styles.summaryText}>
              {reachable} از {results.length} منبع پاسخ معتبر JSON داده‌اند.
            </Text>
          </View>
        ) : null}

        {results.map((item) => (
          <View key={item.endpoint} style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>{item.source}</Text>
              <Text
                style={[
                  styles.status,
                  item.status === "reachable" ? styles.good : styles.bad,
                ]}
              >
                {item.status === "reachable"
                  ? "پاسخ دریافت شد"
                  : item.status === "empty"
                    ? "پاسخ خالی"
                    : item.status === "invalid_payload"
                      ? "داده نامعتبر"
                      : "عدم دسترسی"}
              </Text>
            </View>
            <Text style={styles.detail}>HTTP: {item.http_status ?? "—"}</Text>
            <Text style={styles.detail}>تعداد رکورد: {item.record_count ?? "—"}</Text>
            {item.content_type ? (
              <Text style={styles.detail}>نوع پاسخ: {item.content_type}</Text>
            ) : null}
            {item.received_at ? (
              <Text style={styles.detail}>زمان دریافت: {item.received_at}</Text>
            ) : null}
            {item.payload_keys?.length ? (
              <View style={styles.preview}>
                <Text style={styles.previewTitle}>فیلدهای شناسایی‌شده</Text>
                <Text style={styles.previewText}>{item.payload_keys.join(" · ")}</Text>
              </View>
            ) : null}
            {item.sample_records?.length ? (
              <View style={styles.preview}>
                <Text style={styles.previewTitle}>پیش‌نمایش حداکثر ۳ رکورد واقعی</Text>
                {item.sample_records.map((record, index) => (
                  <Text key={`${item.endpoint}-${index}`} style={styles.rawText}>
                    {record}
                  </Text>
                ))}
              </View>
            ) : item.status === "empty" ? (
              <Text style={styles.error}>منبع پاسخ داده اما رکوردی برای نمایش ندارد.</Text>
            ) : null}
            {item.error ? <Text style={styles.error}>{item.error}</Text> : null}
          </View>
        ))}

        <Text style={styles.footer}>
          نسخه آزمایشی ۰.۱ · نتایج این صفحه صرفاً برای سنجش دسترسی شبکه هستند.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#090909" },
  container: { padding: 22, paddingTop: 34, gap: 16 },
  eyebrow: { color: "#b99b43", fontSize: 11, letterSpacing: 2, textAlign: "center" },
  title: { color: "#f0d47a", fontSize: 27, fontWeight: "800", textAlign: "center" },
  subtitle: { color: "#c5c0b3", fontSize: 14, textAlign: "center" },
  notice: { borderWidth: 1, borderColor: "#4b4025", borderRadius: 16, padding: 15, backgroundColor: "#17140d" },
  noticeTitle: { color: "#e5c76c", fontWeight: "700", textAlign: "right", marginBottom: 6 },
  noticeText: { color: "#c9c2ad", lineHeight: 23, textAlign: "right" },
  button: { backgroundColor: "#d4af37", borderRadius: 14, padding: 17, alignItems: "center" },
  buttonDisabled: { opacity: 0.65 },
  buttonText: { color: "#111", fontSize: 15, fontWeight: "800" },
  timestamp: { color: "#8e8a80", textAlign: "center", fontSize: 12 },
  summary: { borderRadius: 14, borderWidth: 1, borderColor: "#66552b", padding: 14 },
  summaryTitle: { color: "#f0d47a", fontWeight: "700", textAlign: "right" },
  summaryText: { color: "#c7c0ad", textAlign: "right", marginTop: 5 },
  card: { backgroundColor: "#151515", borderWidth: 1, borderColor: "#34312a", borderRadius: 16, padding: 15, gap: 8 },
  cardHeader: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 },
  cardTitle: { color: "#eee7d5", fontWeight: "700", fontSize: 14 },
  status: { fontSize: 12, fontWeight: "700" },
  good: { color: "#70c69a" },
  bad: { color: "#e28b79" },
  detail: { color: "#aaa69b", textAlign: "right", fontSize: 12 },
  preview: { marginTop: 6, padding: 11, borderRadius: 10, backgroundColor: "#0d0d0d", borderWidth: 1, borderColor: "#393326", gap: 7 },
  previewTitle: { color: "#e5c76c", textAlign: "right", fontWeight: "700", fontSize: 12 },
  previewText: { color: "#bdb6a4", textAlign: "right", fontSize: 11, lineHeight: 19 },
  rawText: { color: "#b9d6c5", textAlign: "left", fontSize: 10, lineHeight: 15, fontFamily: "monospace" },
  error: { color: "#e28b79", textAlign: "right", fontSize: 12 },
  footer: { color: "#77736a", textAlign: "center", fontSize: 11, lineHeight: 19, marginTop: 8 },
});
