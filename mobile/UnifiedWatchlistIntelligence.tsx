import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { fetchMarketSnapshot, type MarketSnapshot } from "./market-data-pipeline";
import { buildOpportunityResearch } from "./opportunity-engine";
import { normalizeTickerSymbol } from "./marketwatch";
import type { SymbolObservation } from "./fmli-monitor";
import {
  askOfflineAssistant,
  getOfflineInferenceDiagnostics,
  downloadOfflineModel,
  getOfflineModelStatus,
  loadOfflineModel,
  OFFLINE_MODEL,
  type OfflineModelStatus,
} from "./offline-model";
import {
  buildUnifiedWatchlistEvidence,
  buildUnifiedWatchlistReport,
} from "./unified-watchlist";

const SNAPSHOT_CACHE_KEY = "sadi.trader.ai.unified.snapshot.v1";
const AUTO_REFRESH_MS = 5 * 60 * 1000;
let automaticModelLoadAttempted = false;

type Props = {
  watchlist: string[];
  histories: Record<string, SymbolObservation[]>;
  onSnapshot: (snapshot: MarketSnapshot) => void;
};

function withCachedSnapshot(cached: MarketSnapshot, networkError: string): MarketSnapshot {
  return {
    ...cached,
    status: "partial",
    error: networkError,
    qualityNotes: [
      ...cached.qualityNotes,
      "اتصال آنلاین ناموفق بود؛ این خروجی از snapshot ذخیره‌شده روی گوشی ساخته شده است.",
      "زمان دریافت اصلی حفظ شده و به‌عنوان زمان تازه یا زنده نمایش داده نمی‌شود.",
    ],
  };
}

export default function UnifiedWatchlistIntelligence({ watchlist, histories, onSnapshot }: Props) {
  const watchlistRef = useRef(watchlist);
  const historiesRef = useRef(histories);
  const onSnapshotRef = useRef(onSnapshot);
  const runningRef = useRef(false);
  const pendingRunRef = useRef(false);
  const mountedRef = useRef(true);
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [items, setItems] = useState<ReturnType<typeof buildOpportunityResearch>>([]);
  const [analysisStatus, setAnalysisStatus] = useState("در انتظار آماده‌شدن واچ‌لیست...");
  const [analysisError, setAnalysisError] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");
  const [offlineAnswer, setOfflineAnswer] = useState("");
  const [modelStatus, setModelStatus] = useState<OfflineModelStatus | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const [modelProgress, setModelProgress] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const [reportText, setReportText] = useState("");

  watchlistRef.current = watchlist;
  historiesRef.current = histories;
  onSnapshotRef.current = onSnapshot;

  const runAnalysis = useCallback(async () => {
    const symbols = watchlistRef.current;
    if (runningRef.current) { pendingRunRef.current = true; return; }
    if (!symbols.length) {
      setAnalysisStatus("واچ‌لیست خالی است؛ ابتدا نماد اضافه کنید.");
      setItems([]);
      setOfflineAnswer("");
      return;
    }
    runningRef.current = true;
    setAnalysisError("");
    setAnalysisStatus("در حال دریافت داده آنلاین بازار...");
    try {
      const networkSnapshot = await fetchMarketSnapshot();
      let effectiveSnapshot = networkSnapshot;
      if (networkSnapshot.status !== "unavailable" && networkSnapshot.rows.length > 0) {
        await AsyncStorage.setItem(SNAPSHOT_CACHE_KEY, JSON.stringify(networkSnapshot)).catch(() => undefined);
      } else {
        const cachedRaw = await AsyncStorage.getItem(SNAPSHOT_CACHE_KEY).catch(() => null);
        if (cachedRaw) {
          try {
            const cached = JSON.parse(cachedRaw) as MarketSnapshot;
            if (Array.isArray(cached.rows) && cached.rows.length > 0) {
              effectiveSnapshot = withCachedSnapshot(cached, networkSnapshot.error || "دریافت آنلاین ناموفق بود.");
            }
          } catch {
            // Invalid cache is ignored; the unavailable network result remains authoritative.
          }
        }
      }
      if (!mountedRef.current) return;
      setSnapshot(effectiveSnapshot);
      onSnapshotRef.current(effectiveSnapshot);
      const nextItems = buildOpportunityResearch(
        symbols.map((symbol) => ({
          symbol,
          row: null,
          history: historiesRef.current[normalizeTickerSymbol(symbol)] ?? [],
        })),
        effectiveSnapshot.error ? [] : effectiveSnapshot.rows,
      );
      setItems(nextItems);
      const deterministicReport = buildUnifiedWatchlistReport(effectiveSnapshot, nextItems);
      const evidence = buildUnifiedWatchlistEvidence(effectiveSnapshot, nextItems);
      setReportText(deterministicReport);

      setAnalysisStatus(
        effectiveSnapshot.status === "unavailable"
          ? "داده آنلاین و snapshot ذخیره‌شده در دسترس نیست."
          : effectiveSnapshot.error
            ? "اتصال آنلاین برقرار نشد؛ تحلیل از آخرین snapshot ذخیره‌شده انجام شد."
            : "داده دریافت شد؛ در حال ترکیب خروجی موتور محاسباتی و دستیار آفلاین...",
      );

      let currentModelStatus = await getOfflineModelStatus();
      if (
        currentModelStatus.downloaded &&
        !currentModelStatus.loaded &&
        !automaticModelLoadAttempted
      ) {
        automaticModelLoadAttempted = true;
        setModelBusy(true);
        try {
          await loadOfflineModel();
          currentModelStatus = await getOfflineModelStatus();
        } catch (error) {
          setAnalysisError(error instanceof Error ? error.message : "بارگذاری خودکار مدل آفلاین ناموفق بود.");
          currentModelStatus = await getOfflineModelStatus();
        } finally {
          if (mountedRef.current) setModelBusy(false);
        }
      }
      if (mountedRef.current) setModelStatus(currentModelStatus);

      if (!mountedRef.current) return;
      if (currentModelStatus.loaded) {
        setAnalysisStatus("داده‌ها آماده‌اند؛ دستیار آفلاین در حال تفسیر همه نمادهای واچ‌لیست است...");
        setOfflineAnswer("");
        try {
          const answer = await askOfflineAssistant(
            "تمام نمادهای واچ‌لیست را با هم و جداگانه بررسی کن. ابتدا وضعیت و کیفیت داده و زمان واقعی منبع را توضیح بده. سپس برای هر نماد فقط بر اساس شواهد موجود، قیمت و تغییر، فعالیت، اولویت پژوهشی، دلایل موافق و مخالف، محدودیت‌ها و سناریوهای مشروط را خلاصه کن. نمادها را مقایسه کن، اما امتیاز اولویت را احتمال سود تلقی نکن. اگر داده بنیادی، کدال، خبر، ارز، کالا یا timestamp معتبر در payload نیست، صریحاً اعلام کن که بررسی نشده است. هیچ عدد یا رویدادی را حدس نزن و هیچ توصیه قطعی خرید/فروش ارائه نکن.",
            evidence,
            (token) => {
              if (mountedRef.current) setOfflineAnswer((previous) => previous + token);
            },
          );
          if (mountedRef.current) setOfflineAnswer(answer);
        } catch (error) {
          const message = error instanceof Error ? error.message : "خطای نامشخص در استنتاج آفلاین.";
          if (mountedRef.current) {
            setAnalysisError(`خطای دستیار آفلاین: ${message}`);
            setOfflineAnswer(`دستیار آفلاین در این نوبت نتوانست پاسخ معتبر تولید کند. علت فنی: ${message} گزارش محاسباتی و داده‌های آنلاین همچنان در دسترس‌اند؛ هیچ نتیجه زبانی ساختگی جایگزین نشده است.`);
          }
        }
      } else {
        if (mountedRef.current) {
          setOfflineAnswer("موتور محاسباتی آنلاین اجرا شد؛ برای تفسیر زبانی خودکار، مدل آفلاین باید یک‌بار دانلود و بارگذاری شود. تا آن زمان گزارش مستند محاسباتی در همین صفحه نمایش داده می‌شود.");
        }
      }

      if (mountedRef.current) {
        setUpdatedAt(new Date().toLocaleString("fa-IR"));
        setAnalysisStatus(
          effectiveSnapshot.status === "unavailable"
            ? "تحلیل از داده ذخیره‌شده یا وضعیت نبود داده تکمیل شد."
            : "تحلیل مشترک واچ‌لیست تکمیل شد.",
        );
        setReportText(deterministicReport);
      }
    } catch (error) {
      if (mountedRef.current) {
        setAnalysisError(error instanceof Error ? error.message : "تحلیل خودکار واچ‌لیست ناموفق بود.");
        setAnalysisStatus("تحلیل با خطا متوقف شد.");
      }
    } finally {
      runningRef.current = false;
      if (pendingRunRef.current && mountedRef.current) {
        pendingRunRef.current = false;
        setTimeout(() => { if (mountedRef.current) void runAnalysis(); }, 0);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void getOfflineModelStatus().then((status) => {
      if (!mountedRef.current) return;
      setModelStatus(status);
    }).catch(() => undefined);
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const watchlistKey = watchlist.map(normalizeTickerSymbol).join("|");
  useEffect(() => {
    if (!watchlistKey) {
      setAnalysisStatus("واچ‌لیست خالی است؛ ابتدا نماد اضافه کنید.");
      return;
    }
    void runAnalysis();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void runAnalysis();
    }, AUTO_REFRESH_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void runAnalysis();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [runAnalysis, watchlistKey]);

  const activateModel = async () => {
    if (modelBusy) return;
    setModelBusy(true);
    setAnalysisError("");
    try {
      const status = await getOfflineModelStatus();
      if (!status.downloaded) {
        await downloadOfflineModel(setModelProgress);
      }
      await loadOfflineModel();
      const next = await getOfflineModelStatus();
      setModelStatus(next);
      automaticModelLoadAttempted = true;
      setAnalysisStatus("مدل آفلاین آماده شد؛ تحلیل مشترک دوباره اجرا می‌شود.");
      await runAnalysis();
    } catch (error) {
      setAnalysisError(error instanceof Error ? error.message : "آماده‌سازی مدل آفلاین ناموفق بود.");
    } finally {
      setModelBusy(false);
      setModelProgress(0);
    }
  };

  const copyFullReport = async () => {
    const inference = getOfflineInferenceDiagnostics();
    if (inference.status === "running") {
      setCopyStatus("دستیار آفلاین هنوز در حال تولید پاسخ است؛ پس از پایان استنتاج دوباره گزارش کامل را کپی کنید.");
      return;
    }
    const text = [
      reportText,
      "",
      "تفسیر دستیار آفلاین:",
      offlineAnswer || "مدل آفلاین پاسخ تولید نکرد.",
      "",
      `وضعیت snapshot: ${snapshot?.status ?? "ناموجود"}`,
      `آخرین دریافت اصلی: ${snapshot?.receivedAt ?? "ناموجود"}`,
      `وضعیت مدل: ${modelStatus?.loaded ? "loaded" : modelStatus?.downloaded ? "downloaded_not_loaded" : "not_downloaded"}`,
      `تشخیص استنتاج: ${JSON.stringify(getOfflineInferenceDiagnostics())}`,
      "هیچ سفارش معاملاتی ثبت، ویرایش یا لغو نشده است.",
    ].join("\n");
    try {
      await Clipboard.setStringAsync(text);
      setCopyStatus("گزارش مشترک کامل کپی شد.");
    } catch {
      setCopyStatus("کپی گزارش ناموفق بود.");
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>میز تحلیل یکپارچه واچ‌لیست</Text>
          <Text style={styles.subtitle}>پایش آنلاین + محاسبات قطعی + دستیار آفلاین</Text>
        </View>
        <View style={styles.statusPill}>
          <Text style={styles.statusText}>{runningRef.current ? "در حال اجرا" : snapshot?.status === "unavailable" ? "بدون داده" : "خودکار"}</Text>
        </View>
      </View>
      <Text style={styles.detail}>
        {analysisStatus} · نمادهای انتخاب‌شده: {watchlist.length}
      </Text>
      {updatedAt ? <Text style={styles.meta}>آخرین اجرای تحلیل: {updatedAt}</Text> : null}
      {snapshot ? (
        <Text style={styles.meta}>
          منبع: {snapshot.source} · HTTP {snapshot.httpStatus ?? "—"} · {snapshot.recordCount} ردیف · زمان دریافت اصلی: {snapshot.receivedAt}
        </Text>
      ) : null}
      {snapshot ? (
        <Text style={styles.meta}>
          نمای کلی بازار: {snapshot.marketOverview.status} · شاخص کل: {snapshot.marketOverview.indexLastValue?.toLocaleString("fa-IR") ?? "—"} · تغییر: {snapshot.marketOverview.indexChange?.toLocaleString("fa-IR") ?? "—"} · هم‌وزن: {snapshot.marketOverview.equalWeightIndexLastValue?.toLocaleString("fa-IR") ?? "—"} · ارزش بازار: {snapshot.marketOverview.marketValue?.toLocaleString("fa-IR") ?? "—"}
        </Text>
      ) : null}
      {snapshot ? (
        <Text style={styles.warning}>
          تازگی timestamp منبع تأیید نشده است. {snapshot.error ? `خطای دریافت جدید: ${snapshot.error}` : "زمان دریافت گوشی معادل زمان ثبت منبع نیست."}
        </Text>
      ) : null}

      <View style={styles.summaryRow}>
        <View style={styles.summaryBox}>
          <Text style={styles.summaryValue}>{items.length}</Text>
          <Text style={styles.summaryLabel}>نماد بررسی‌شده</Text>
        </View>
        <View style={styles.summaryBox}>
          <Text style={styles.summaryValue}>{items.filter((item) => item.researchPriorityScore !== null).length}</Text>
          <Text style={styles.summaryLabel}>دارای رتبه نسبی</Text>
        </View>
        <View style={styles.summaryBox}>
          <Text style={styles.summaryValue}>{items.filter((item) => item.status !== "ranked").length}</Text>
          <Text style={styles.summaryLabel}>نیازمند شواهد</Text>
        </View>
      </View>

      {items.map((item) => {
        const row = snapshot?.rows.filter((candidate) =>
          (candidate.normalizedSymbol || normalizeTickerSymbol(candidate.symbol)) === normalizeTickerSymbol(item.symbol)
        );
        const quote = row?.length === 1 ? row[0] : null;
        return (
          <View key={normalizeTickerSymbol(item.symbol)} style={styles.symbolCard}>
            <View style={styles.symbolHeader}>
              <Text style={styles.symbol}>{item.symbol}</Text>
              <Text style={styles.score}>
                {item.researchPriorityScore === null ? "امتیاز ناموجود" : `اولویت ${item.researchPriorityScore}/100 · رتبه ${item.rank}`}
              </Text>
            </View>
            <Text style={styles.detail}>
              آخرین: {quote?.last?.toLocaleString("fa-IR") ?? "ناموجود"} · پایانی: {quote?.close?.toLocaleString("fa-IR") ?? "ناموجود"} · تغییر: {quote && quote.yesterday && quote.yesterday > 0 && quote.close !== null ? `${(((quote.close - quote.yesterday) / quote.yesterday) * 100).toFixed(2)}٪` : "ناموجود"}
            </Text>
            <Text style={styles.meta}>
              حجم: {quote?.volume?.toLocaleString("fa-IR") ?? "—"} · ارزش: {quote?.turnover?.toLocaleString("fa-IR") ?? "—"} · اطمینان: {item.confidence} · پوشش: {item.evidenceCoveragePct}٪
            </Text>
            {item.reasons.slice(0, 2).map((reason, index) => <Text key={index} style={styles.detail}>• {reason}</Text>)}
            {item.limitations.slice(0, 2).map((limitation, index) => <Text key={index} style={styles.warning}>• {limitation}</Text>)}
          </View>
        );
      })}

      <View style={styles.aiPanel}>
        <Text style={styles.aiTitle}>نتیجه دستیار هوشمند آفلاین</Text>
        <Text style={styles.meta}>
          {modelStatus?.loaded ? "مدل Qwen3 فعال است؛ تفسیر بر اساس payload همین اجرای پایش." : modelStatus?.downloaded ? "مدل دانلود شده و برای تحلیل زبانی باید بارگذاری شود." : `مدل ${OFFLINE_MODEL.sizeLabel} هنوز دانلود نشده است.`}
        </Text>
        {offlineAnswer ? <Text style={styles.aiText}>{offlineAnswer}</Text> : null}
        <Text style={styles.meta}>{(() => { const d = getOfflineInferenceDiagnostics(); return `وضعیت استنتاج: ${d.status} · زمان: ${d.elapsedMs === null ? "—" : `${d.elapsedMs} ms`} · توکن callback: ${d.callbackTokenCount} · توکن خروجی: ${d.generatedTokenCount ?? "—"}`; })()}</Text>
        {modelBusy ? <Text style={styles.meta}>آماده‌سازی مدل: {modelProgress}%</Text> : null}
        {!modelStatus?.loaded ? (
          <TouchableOpacity disabled={modelBusy} onPress={() => { void activateModel(); }} style={[styles.button, modelBusy && styles.disabledButton]}>
            {modelBusy ? <ActivityIndicator color="#111111" /> : <Text style={styles.buttonText}>{modelStatus?.downloaded ? "بارگذاری مدل آفلاین" : "دانلود و فعال‌سازی مدل آفلاین"}</Text>}
          </TouchableOpacity>
        ) : null}
      </View>

      {analysisError ? <Text style={styles.error}>{analysisError}</Text> : null}
      <View style={styles.actions}>
        <TouchableOpacity disabled={runningRef.current} onPress={() => { void runAnalysis(); }} style={[styles.button, runningRef.current && styles.disabledButton]}>
          <Text style={styles.buttonText}>پایش و تحلیل دوباره</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => { void copyFullReport(); }} style={styles.secondaryButton}>
          <Text style={styles.secondaryButtonText}>کپی خروجی مشترک کامل</Text>
        </TouchableOpacity>
      </View>
      {copyStatus ? <Text style={styles.meta}>{copyStatus}</Text> : null}
      <Text style={styles.warning}>
        این رتبه‌ها اولویت پژوهشی هستند، نه احتمال سود یا سیگنال معامله. داده بنیادی، کدال، خبر و متغیرهای اقتصاد کلان تا زمان اتصال منابع مربوطه «بررسی‌نشده» می‌مانند. هیچ سفارش کارگزاری اجرا نمی‌شود.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#171717", borderColor: "#39352a", borderWidth: 1, borderRadius: 16, padding: 14, gap: 10, marginBottom: 14 },
  header: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  title: { color: "#f4f0e6", fontSize: 17, fontWeight: "800", textAlign: "right" },
  subtitle: { color: "#aaa398", fontSize: 12, textAlign: "right", marginTop: 3 },
  statusPill: { backgroundColor: "#28251d", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6 },
  statusText: { color: "#d7bd75", fontSize: 11, fontWeight: "700" },
  detail: { color: "#e1ddd3", fontSize: 12, lineHeight: 20, textAlign: "right" },
  meta: { color: "#aaa398", fontSize: 11, lineHeight: 18, textAlign: "right" },
  warning: { color: "#e4c57c", fontSize: 11, lineHeight: 18, textAlign: "right" },
  summaryRow: { flexDirection: "row-reverse", gap: 7 },
  summaryBox: { flex: 1, backgroundColor: "#22211e", borderRadius: 10, padding: 9, alignItems: "center", gap: 4 },
  summaryValue: { color: "#f1d88b", fontSize: 18, fontWeight: "800" },
  summaryLabel: { color: "#aaa398", fontSize: 10, textAlign: "center" },
  symbolCard: { backgroundColor: "#20201d", borderRadius: 12, padding: 11, gap: 5 },
  symbolHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 6 },
  symbol: { color: "#f4f0e6", fontSize: 15, fontWeight: "800" },
  score: { color: "#d7bd75", fontSize: 11, fontWeight: "700", textAlign: "left" },
  aiPanel: { backgroundColor: "#211f1a", borderColor: "#66572f", borderWidth: 1, borderRadius: 12, padding: 11, gap: 8 },
  aiTitle: { color: "#f1d88b", fontSize: 14, fontWeight: "800", textAlign: "right" },
  aiText: { color: "#f1eee7", fontSize: 13, lineHeight: 22, textAlign: "right" },
  button: { backgroundColor: "#d7bd75", borderRadius: 10, padding: 11, alignItems: "center", justifyContent: "center", minHeight: 42 },
  disabledButton: { opacity: 0.55 },
  buttonText: { color: "#171511", fontWeight: "800", fontSize: 12 },
  secondaryButton: { borderColor: "#5b523d", borderWidth: 1, borderRadius: 10, padding: 10, alignItems: "center", justifyContent: "center", minHeight: 40 },
  secondaryButtonText: { color: "#e5d7b1", fontWeight: "700", fontSize: 12 },
  actions: { gap: 8 },
  error: { color: "#ff9d91", fontSize: 12, lineHeight: 18, textAlign: "right" },
});
