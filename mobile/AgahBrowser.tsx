import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";

export type AgahPageSnapshot = {
  title: string;
  url: string;
  capturedAt: string;
  text: string;
  tables: string[][];
};

type Props = {
  onPageRead: (snapshot: AgahPageSnapshot) => void;
  onAnalyze: (question: string) => void;
  canAnalyze: boolean;
  analysisResult: string;
  onClear: () => void;
};

const START_URL = "https://online.agah.com";
const MAX_TEXT = 12000;
const MAX_TABLES = 12;
const MAX_ROWS = 30;

function isAgahUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" &&
      (url.hostname === "agah.com" || url.hostname.endsWith(".agah.com"));
  } catch {
    return false;
  }
}

export default function AgahBrowser({ onPageRead, onAnalyze, canAnalyze, analysisResult, onClear }: Props) {
  const webView = useRef<WebView>(null);
  const [navigation, setNavigation] = useState<WebViewNavigation | null>(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState("برای ورود، اطلاعات حساب را فقط در صفحه رسمی آگاه وارد کن.");
  const [snapshot, setSnapshot] = useState<AgahPageSnapshot | null>(null);
  const [question, setQuestion] = useState("اطلاعات قابل مشاهده این صفحه را خلاصه کن و موارد مهم پرتفوی و دیدبان را جداگانه توضیح بده.");
  const [copyStatus, setCopyStatus] = useState("");

  const copySnapshotForAnalysis = useCallback(async () => {
    if (!snapshot) return;
    const tableText = snapshot.tables.map((rows, index) => `جدول ${index + 1}:\n${rows.join("\n")}`).join("\n\n");
    const prompt = [
      "نقش تو تحلیل‌گر حرفه‌ای بازار سرمایه ایران و دستیار مدیریت پرتفوی من است. داده‌های زیر از صفحه قابل مشاهده حساب آگاه و با اقدام من کپی شده‌اند.",
      "لطفاً فقط بر اساس شواهد موجود تحلیل کن و هیچ قیمت، موجودی، معامله، سود و زیان یا خبرِ دیده‌نشده‌ای را حدس نزن.",
      "۱) ابتدا نوع صفحه و تاریخ/زمان داده را تشخیص بده؛ اگر زمان منبع مشخص نیست، صریحاً اعلام کن.",
      "۲) اطلاعات پرتفوی، مانده نقد، دارایی‌ها، بهای تمام‌شده، ارزش روز، سود/زیان و وزن هر نماد را در صورت وجود استخراج و منظم کن.",
      "۳) اطلاعات دیدبان و نمادهای قابل توجه را جداگانه بررسی کن و داده‌های ناقص یا متناقض را مشخص کن.",
      "۴) با توجه به سرمایه و افق‌های نوسان‌گیری ۱ تا ۲ روز، ۳ تا ۷ روز و ۱ تا ۴ هفته، سناریوهای محتمل، ریسک، نقاط ابطال و برآورد بازده را فقط در صورت کافی بودن داده‌ها ارائه کن؛ کارمزد و لغزش را لحاظ کن و سود را تضمین‌شده نشان نده.",
      "۵) اگر اطلاعات لازم برای محاسبه سود، اندازه موقعیت یا پیشنهاد کافی نیست، دقیقاً بگو چه داده‌ای کم است و از ساختن عدد خودداری کن.",
      "۶) نتیجه را کوتاه، کاربردی و اولویت‌بندی‌شده بنویس؛ هیچ سفارش یا اقدام خودکاری انجام نده و تصمیم و ثبت سفارش فقط با تأیید دستی من است.",
      "",
      `عنوان صفحه: ${snapshot.title}`,
      `نشانی: ${snapshot.url}`,
      `زمان دریافت توسط برنامه: ${snapshot.capturedAt}`,
      "",
      "متن قابل مشاهده صفحه:",
      snapshot.text,
      "",
      "جدول‌های قابل مشاهده:",
      tableText || "جدولی استخراج نشد.",
    ].join("\n");
    try {
      await Clipboard.setStringAsync(prompt);
      setCopyStatus("دستور تحلیل و اطلاعات آگاه با هم کپی شدند؛ فقط در دستیار هوش مصنوعی Paste کن.");
    } catch {
      setCopyStatus("کپی انجام نشد؛ دوباره تلاش کن.");
    }
  }, [snapshot]);
  const loadTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearLoadTimeout = useCallback(() => {
    if (loadTimeout.current) {
      clearTimeout(loadTimeout.current);
      loadTimeout.current = null;
    }
  }, []);

  const beginLoading = useCallback(() => {
    clearLoadTimeout();
    setBusy(true);
    setStatus("در حال اتصال به آساتریدر آگاه...");
    loadTimeout.current = setTimeout(() => {
      setBusy(false);
      setStatus("بارگذاری صفحه بیش از حد طول کشید. ممکن است سایت در حال تکمیل ورود یا دریافت داده باشد؛ صفحه را بازخوانی کن یا اتصال اینترنت را بررسی کن.");
      loadTimeout.current = null;
    }, 25000);
  }, [clearLoadTimeout]);

  const finishLoading = useCallback(() => {
    clearLoadTimeout();
    setBusy(false);
  }, [clearLoadTimeout]);

  useEffect(() => () => clearLoadTimeout(), [clearLoadTimeout]);

  const readVisiblePage = useCallback(() => {
    setStatus("در حال خواندن متن و جدول‌های قابل مشاهده صفحه...");
    const script = `
      (function () {
        try {
          const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
          const tables = Array.from(document.querySelectorAll("table"))
            .slice(0, ${MAX_TABLES})
            .map((table) => Array.from(table.querySelectorAll("tr"))
              .slice(0, ${MAX_ROWS})
              .map((row) => clean(row.innerText))
              .filter(Boolean))
            .filter((rows) => rows.length > 0);
          const payload = {
            type: "SADI_AGAH_VISIBLE_PAGE",
            title: clean(document.title),
            url: location.href,
            text: clean(document.body ? document.body.innerText : "").slice(0, ${MAX_TEXT}),
            tables: tables
          };
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        } catch (error) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: "SADI_AGAH_READ_ERROR",
            error: String(error && error.message || error).slice(0, 300)
          }));
        }
      })();
      true;
    `;
    webView.current?.injectJavaScript(script);
  }, []);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as Record<string, unknown>;
      if (payload.type === "SADI_AGAH_READ_ERROR") {
        setStatus(`خواندن صفحه ناموفق بود: ${String(payload.error || "خطای نامشخص")}`);
        return;
      }
      if (payload.type !== "SADI_AGAH_VISIBLE_PAGE") return;
      const text = typeof payload.text === "string" ? payload.text.slice(0, MAX_TEXT) : "";
      const tables = Array.isArray(payload.tables)
        ? payload.tables.slice(0, MAX_TABLES).map((table) =>
            Array.isArray(table) ? table.slice(0, MAX_ROWS).map((cell) => String(cell).slice(0, 500)) : [],
          )
        : [];
      const next: AgahPageSnapshot = {
        title: typeof payload.title === "string" ? payload.title.slice(0, 200) : "صفحه آگاه",
        url: typeof payload.url === "string" && isAgahUrl(payload.url) ? payload.url : START_URL,
        capturedAt: new Date().toISOString(),
        text,
        tables,
      };
      if (!next.text && tables.length === 0) {
        setStatus("متن یا جدول قابل مشاهده‌ای پیدا نشد. پس از ورود، صفحه پرتفوی یا دیدبان را باز کن و دوباره بخوان.");
        return;
      }
      setSnapshot(next);
      onPageRead(next);
      setStatus(`اطلاعات صفحه دریافت شد: ${text.length.toLocaleString("fa-IR")} نویسه و ${tables.length.toLocaleString("fa-IR")} جدول. این داده فقط در حافظه موقت برنامه است.`);
    } catch {
      setStatus("پاسخ صفحه قابل پردازش نبود؛ دوباره تلاش کن.");
    }
  }, [onPageRead]);

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>مرورگر داخلی آساتریدر آگاه</Text>
      <Text style={styles.hint}>ورود در دامنه رسمی آگاه انجام می‌شود. برنامه فقط متن و جدول‌های قابل مشاهده را با درخواست خودت می‌خواند؛ رمز و کد ورود استخراج یا ذخیره نمی‌شوند.</Text>
      <View style={styles.actions}>
        <TouchableOpacity style={styles.smallButton} onPress={() => webView.current?.goBack()} disabled={!navigation?.canGoBack}><Text style={styles.buttonText}>قبلی</Text></TouchableOpacity>
        <TouchableOpacity style={styles.smallButton} onPress={() => webView.current?.goForward()} disabled={!navigation?.canGoForward}><Text style={styles.buttonText}>بعدی</Text></TouchableOpacity>
        <TouchableOpacity style={styles.smallButton} onPress={() => webView.current?.reload()}><Text style={styles.buttonText}>بازخوانی</Text></TouchableOpacity>
        <TouchableOpacity style={styles.readButton} onPress={readVisiblePage}><Text style={styles.readButtonText}>خواندن اطلاعات صفحه</Text></TouchableOpacity>
      </View>
      <View style={styles.browser}>
        <WebView
          ref={webView}
          source={{ uri: START_URL }}
          originWhitelist={["https://*"]}
          onShouldStartLoadWithRequest={(request) => {
            const allowed = isAgahUrl(request.url);
            if (!allowed) setStatus("این نشانی خارج از دامنه امن آگاه است و در مرورگر داخلی باز نمی‌شود.");
            return allowed;
          }}
          onNavigationStateChange={setNavigation}
          onLoadStart={beginLoading}
          onLoadProgress={(event) => {
            if (event.nativeEvent.progress >= 0.85) finishLoading();
          }}
          onLoad={finishLoading}
          onLoadEnd={finishLoading}
          onError={() => {
            finishLoading();
            setStatus("بارگذاری صفحه ناموفق بود؛ اتصال اینترنت یا دسترسی به سایت را بررسی کن.");
          }}
          onHttpError={(event) => {
            finishLoading();
            if (event.nativeEvent.statusCode >= 400) setStatus(`پاسخ سایت: HTTP ${event.nativeEvent.statusCode}`);
          }}
          onMessage={handleMessage}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          setSupportMultipleWindows={false}
          javaScriptCanOpenWindowsAutomatically={false}
          allowsBackForwardNavigationGestures
          style={styles.webView}
        />
        {busy ? <View pointerEvents="none" style={styles.loading}><ActivityIndicator color="#d4af37" /><Text style={styles.hint}>در حال بارگذاری آساتریدر...</Text><Text style={styles.loadingHint}>این وضعیت حداکثر پس از ۲۵ ثانیه به پیام قابل اقدام تبدیل می‌شود.</Text></View> : null}
      </View>
      <Text style={styles.status}>{status}</Text>
      {snapshot ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>داده دریافت‌شده از آگاه</Text>
          <Text style={styles.hint}>صفحه: {snapshot.title} · جدول‌ها: {snapshot.tables.length} · زمان دریافت: {new Date(snapshot.capturedAt).toLocaleTimeString("fa-IR")}</Text>
          <Text style={styles.preview} numberOfLines={8}>{snapshot.text}</Text>
          <TouchableOpacity onPress={() => { setSnapshot(null); onClear(); setStatus("داده خوانده‌شده از حافظه موقت برنامه پاک شد."); }} style={styles.clearButton}>
            <Text style={styles.clearText}>پاک‌کردن داده خوانده‌شده</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <View style={styles.analysisDocument}>
        <View style={styles.documentHeader}>
          <Text style={styles.documentEyebrow}>SADI / AI RADAR REPORT</Text>
          <Text style={styles.documentTitle}>تحلیل رادار</Text>
        </View>
        <Text style={styles.hint}>گزارش تحلیلی اطلاعات آگاه مستقیماً در همین بخش ساخته می‌شود؛ نیازی به کپی یا Paste نیست.</Text>
        <TouchableOpacity disabled={!snapshot || !canAnalyze} onPress={() => onAnalyze(question)} style={[styles.analyzeButton, (!snapshot || !canAnalyze) && styles.disabled]}>
          <Text style={styles.analyzeText}>{!snapshot ? "ابتدا اطلاعات صفحه آگاه را بخوان" : canAnalyze ? "تحلیل اطلاعات آگاه با رادار AI" : "برای تحلیل، مدل آفلاین را بارگذاری کن"}</Text>
        </TouchableOpacity>
        {analysisResult ? (
          <View style={styles.reportBody}>
            <Text style={styles.reportLabel}>گزارش تحلیل</Text>
            <Text style={styles.result}>{analysisResult}</Text>
          </View>
        ) : (
          <Text style={styles.emptyReport}>پس از خواندن اطلاعات آگاه و انتخاب دکمه تحلیل، گزارش در این قسمت نمایش داده می‌شود.</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { gap: 12 },
  title: { color: "#f0d47a", fontSize: 20, fontWeight: "800", textAlign: "right" },
  hint: { color: "#b8b2a3", fontSize: 11, lineHeight: 19, textAlign: "right" },
  actions: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 },
  smallButton: { backgroundColor: "#25221a", borderColor: "#66552b", borderWidth: 1, borderRadius: 9, paddingVertical: 9, paddingHorizontal: 10 },
  buttonText: { color: "#e5c76c", fontSize: 11, fontWeight: "700" },
  readButton: { backgroundColor: "#d4af37", borderRadius: 9, paddingVertical: 9, paddingHorizontal: 12 },
  readButtonText: { color: "#111", fontSize: 11, fontWeight: "800" },
  browser: { height: 520, overflow: "hidden", borderWidth: 1, borderColor: "#66552b", borderRadius: 12, backgroundColor: "#fff" },
  webView: { flex: 1 },
  loading: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", gap: 8 },
  loadingHint: { color: "#c9c2ad", fontSize: 10, textAlign: "center", lineHeight: 16, paddingHorizontal: 18 },
  status: { color: "#d4af37", fontSize: 11, textAlign: "right", lineHeight: 18 },
  card: { backgroundColor: "#151515", borderWidth: 1, borderColor: "#51452b", borderRadius: 14, padding: 13, gap: 9 },
  cardTitle: { color: "#eee7d5", fontWeight: "800", textAlign: "right" },
  preview: { color: "#d0c9b8", fontSize: 11, lineHeight: 18, textAlign: "right", maxHeight: 160 },
  result: { color: "#eee7d5", fontSize: 12, lineHeight: 22, textAlign: "right", backgroundColor: "#101010", borderWidth: 1, borderColor: "#51452b", borderRadius: 10, padding: 12 },
  input: { minHeight: 70, color: "#f0eadb", borderWidth: 1, borderColor: "#51452b", borderRadius: 10, padding: 10, textAlign: "right", textAlignVertical: "top" },
  analyzeButton: { backgroundColor: "#d4af37", borderRadius: 10, padding: 13, alignItems: "center" },
  analyzeText: { color: "#111", fontSize: 12, fontWeight: "800", textAlign: "center" },
  analysisDocument: { backgroundColor: "#11110f", borderWidth: 1, borderColor: "#8a702d", borderRadius: 15, padding: 15, gap: 12 },
  documentHeader: { gap: 4, alignItems: "flex-end", borderBottomWidth: 1, borderBottomColor: "#51452b", paddingBottom: 10 },
  documentEyebrow: { color: "#a48b4b", fontSize: 9, letterSpacing: 1.4, fontWeight: "800" },
  documentTitle: { color: "#f0d47a", fontSize: 19, fontWeight: "900", textAlign: "right" },
  reportBody: { gap: 8 },
  reportLabel: { color: "#e5c76c", fontSize: 12, fontWeight: "800", textAlign: "right" },
  emptyReport: { color: "#999181", fontSize: 11, lineHeight: 20, textAlign: "right", paddingVertical: 8 },
  clearButton: { borderWidth: 1, borderColor: "#74493f", borderRadius: 10, padding: 10, alignItems: "center" },
  clearText: { color: "#e28b79", fontSize: 11, fontWeight: "700" },
  disabled: { opacity: 0.45 },
});
