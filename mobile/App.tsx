import React, { useState } from "react";
import * as Clipboard from "expo-clipboard";
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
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
  response_time_ms?: number | null;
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
  const startedAt = Date.now();
  const receivedAt = () => new Date().toLocaleString("fa-IR");
  const elapsed = () => Date.now() - startedAt;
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
        received_at: receivedAt(),
        response_time_ms: elapsed(),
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
        received_at: receivedAt(),
        response_time_ms: elapsed(),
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
        received_at: receivedAt(),
        response_time_ms: elapsed(),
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
      record_count: rows.length,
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
      received_at: receivedAt(),
      response_time_ms: elapsed(),
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "مهلت پاسخ تمام شد"
        : error instanceof Error
          ? error.message
          : "خطای ناشناخته شبکه";
    return { ...item, status: "unavailable", received_at: receivedAt(), response_time_ms: elapsed(), error: message };
  } finally {
    clearTimeout(timer);
  }
}

export default function App() {
  const [results, setResults] = useState<Probe[]>([]);
  const [loading, setLoading] = useState(false);
  const [testedAt, setTestedAt] = useState("");
  const [feedback, setFeedback] = useState("");
  const [copyStatus, setCopyStatus] = useState("");

  const runProbe = async () => {
    setLoading(true);
    setResults([]);
    const checked = await Promise.all(SOURCES.map(probeSource));
    setResults(checked);
    setTestedAt(new Date().toLocaleString("fa-IR"));
    setLoading(false);
  };

  const reachable = results.filter((item) => item.status === "reachable").length;

  const copyDiagnosticReport = async () => {
    const lines = [
      "SADI TRADER AI - Diagnostic Report",
      "App version: 0.1.0",
      `Test time: ${testedAt || "هنوز آزمایشی اجرا نشده"}`,
      `Summary: ${reachable} of ${results.length} sources returned non-empty valid JSON`,
      "",
    ];
    results.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.source}`);
      lines.push(`Status: ${item.status}`);
      lines.push(`HTTP: ${item.http_status ?? "N/A"}`);
      lines.push(`Response time: ${item.response_time_ms ?? "N/A"} ms`);
      lines.push(`Records: ${item.record_count ?? "N/A"}`);
      lines.push(`Content-Type: ${item.content_type ?? "N/A"}`);
      lines.push(`Received: ${item.received_at ?? "N/A"}`);
      if (item.payload_keys?.length) lines.push(`Fields: ${item.payload_keys.join(", ")}`);
      if (item.sample_records?.length) {
        lines.push("Sample records (max 3):");
        item.sample_records.forEach((record) => lines.push(record));
      }
      if (item.error) lines.push(`Error: ${item.error}`);
      lines.push(`Endpoint: ${item.endpoint}`, "");
    });
    lines.push("User feedback:", feedback.trim() || "Not provided");
    lines.push("", "Note: Network response does not prove market-data freshness or tradability. No orders are placed.");
    await Clipboard.setStringAsync(lines.join("\n"));
    setCopyStatus("گزارش کپی شد؛ آن را همین‌جا برای تحلیل ارسال کنید.");
  };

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
            <Text style={styles.detail}>زمان پاسخ: {item.response_time_ms ?? "—"} میلی‌ثانیه</Text>
            {item.error ? <Text style={styles.error}>{item.error}</Text> : null}
            {item.status === "empty" ? (
              <Text style={styles.error}>پاسخ دریافت شد اما داده‌ای در آن نبود.</Text>
            ) : null}
          </View>
        ))}

        <View style={styles.logger}>
          <Text style={styles.loggerTitle}>گزارش‌گیر موقت آزمایش</Text>
          <Text style={styles.loggerHint}>
            جزئیات فنی و نمونه داده‌ها در گزارش کپی‌شده ذخیره می‌شوند؛ صفحه اصلی خلوت می‌ماند.
          </Text>
          <Text style={styles.feedbackLabel}>بازخورد یا اتفاقی که هنگام آزمایش دیدید</Text>
          <TextInput
            value={feedback}
            onChangeText={setFeedback}
            placeholder="مثلاً اتصال برقرار شد اما نام نمادها نمایش داده نشد..."
            placeholderTextColor="#77736a"
            multiline
            textAlign="right"
            style={styles.feedbackInput}
          />
          <TouchableOpacity
            accessibilityRole="button"
            disabled={results.length === 0}
            onPress={copyDiagnosticReport}
            style={[styles.copyButton, results.length === 0 && styles.buttonDisabled]}
          >
            <Text style={styles.copyButtonText}>کپی گزارش اتصال و بازخورد</Text>
          </TouchableOpacity>
          {copyStatus ? <Text style={styles.copyStatus}>{copyStatus}</Text> : null}
        </View>

        <Text style={styles.footer}>
          نسخه آزمایشی ۰.۱ · گزارش فقط برای عیب‌یابی است و هیچ سفارش معاملاتی ثبت نمی‌کند.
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
  logger: { backgroundColor: "#14130f", borderWidth: 1, borderColor: "#5a4a27", borderRadius: 15, padding: 14, gap: 10 },
  loggerTitle: { color: "#e5c76c", fontWeight: "800", textAlign: "right", fontSize: 15 },
  loggerHint: { color: "#aaa391", textAlign: "right", fontSize: 11, lineHeight: 18 },
  feedbackLabel: { color: "#d7d0bd", textAlign: "right", fontSize: 12, fontWeight: "700" },
  feedbackInput: { minHeight: 76, maxHeight: 130, borderWidth: 1, borderColor: "#49443a", borderRadius: 10, padding: 10, color: "#f0eadb", backgroundColor: "#0b0b0b", textAlignVertical: "top" },
  copyButton: { backgroundColor: "#d4af37", borderRadius: 11, padding: 14, alignItems: "center" },
  copyButtonText: { color: "#111", fontWeight: "800" },
  copyStatus: { color: "#70c69a", textAlign: "center", fontSize: 12 },
  error: { color: "#e28b79", textAlign: "right", fontSize: 12 },
  footer: { color: "#77736a", textAlign: "center", fontSize: 11, lineHeight: 19, marginTop: 8 },
});
