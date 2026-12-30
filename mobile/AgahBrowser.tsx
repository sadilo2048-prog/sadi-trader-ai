import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWindowDimensions } from "react-native";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";
import { buildAgahExtractionScript } from "./agah-dom-extractor";
import { analyzeAgahPortfolio, buildAgahPortfolioSummary } from "./agah-portfolio";
import {
  buildAgahShortReport,
  serializeAgahRawData,
  upsertAgahSnapshot,
  type AgahPageSnapshot,
  type AgahScanSummary,
  EMPTY_AGAH_SCAN_SUMMARY,
} from "./agah-data";

type Props = {
  initialPages: AgahPageSnapshot[];
  onPageRead: (pages: AgahPageSnapshot[]) => void;
  onAnalyze: (question: string, pages: AgahPageSnapshot[]) => void;
  canAnalyze: boolean;
  analysisBusy: boolean;
  analysisResult: string;
  onClear: () => void;
};

const START_URL = "https://online.agah.com";
const MAX_TEXT = 12000;
const MAX_TABLES = 12;
const MAX_ROWS = 30;
const MAX_AUTO_PAGES = 25;

function scanKey(rawUrl: string): string {
  try { const url = new URL(rawUrl); url.hash = ""; return url.toString(); } catch { return rawUrl; }
}

function isSafeAgahReadLink(rawUrl: string): boolean {
  if (!isAgahUrl(rawUrl)) return false;
  try {
    const url = new URL(rawUrl);
    const blocked = /logout|signout|log-out|cancel|void|submit|execute|place-order|new-order|orders?|trades?|transaction|buy|sell|withdraw|transfer|deposit|payment|ثبت.?سفارش|خرید|فروش|ابطال|لغو|برداشت|واریز|معامله/i;
    return !blocked.test(url.pathname);
  } catch { return false; }
}

function isAgahUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" &&
      (url.hostname === "agah.com" || url.hostname.endsWith(".agah.com"));
  } catch {
    return false;
  }
}

export default function AgahBrowser({ initialPages, onPageRead, onAnalyze, canAnalyze, analysisBusy, analysisResult, onClear }: Props) {
  const { height: windowHeight } = useWindowDimensions();
  const webView = useRef<WebView>(null);
  const [navigation, setNavigation] = useState<WebViewNavigation | null>(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState("برای ورود، اطلاعات حساب را فقط در صفحه رسمی آگاه وارد کن.");
  const [pages, setPages] = useState<AgahPageSnapshot[]>(initialPages);
  const portfolioAnalysis = useMemo(() => analyzeAgahPortfolio(pages), [pages]);
  const portfolioSummary = useMemo(() => buildAgahPortfolioSummary(portfolioAnalysis), [portfolioAnalysis]);
  const [copyStatus, setCopyStatus] = useState("");
  const [scanSummary, setScanSummary] = useState<AgahScanSummary>(EMPTY_AGAH_SCAN_SUMMARY);
  const scanProgress = scanSummary.maxPages > 0 ? Math.min(100, Math.round((scanSummary.attemptedPages / scanSummary.maxPages) * 100)) : 0;
  const loadTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoScan = useRef(false);
  const scanQueue = useRef<string[]>([]);
  const visitedPages = useRef<Set<string>>(new Set());
  const scanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  useEffect(() => () => {
    clearLoadTimeout();
    if (scanTimer.current) clearTimeout(scanTimer.current);
    autoScan.current = false;
  }, [clearLoadTimeout]);

  const readVisiblePage = useCallback(() => {
    setStatus("در حال خواندن متن و جدول‌های قابل مشاهده صفحه...");
    const script = buildAgahExtractionScript(MAX_TEXT, MAX_TABLES, MAX_ROWS);
    webView.current?.injectJavaScript(script);
  }, []);

  const visitNextPage = useCallback(() => {
    if (!autoScan.current) return;
    let nextUrl = "";
    while (scanQueue.current.length && visitedPages.current.size < MAX_AUTO_PAGES) {
      const candidate = scanQueue.current.shift() || "";
      const key = scanKey(candidate);
      if (isSafeAgahReadLink(candidate) && !visitedPages.current.has(key)) {
        nextUrl = candidate;
        visitedPages.current.add(key);
        break;
      }
    }
    if (!nextUrl) {
      autoScan.current = false;
      const limitReached = visitedPages.current.size >= MAX_AUTO_PAGES && scanQueue.current.length > 0;
      setScanSummary((current) => ({ ...current, status: limitReached ? "limit_reached" : "completed", finishedAt: new Date().toISOString() }));
      setStatus(limitReached
        ? "سقف پیمایش " + MAX_AUTO_PAGES + " صفحه رسید؛ " + scanQueue.current.length + " لینک دیگر در صف باقی ماند. اسکن کامل حساب انجام نشده است."
        : "پیمایش پیوندهای کشف‌شده پایان یافت: " + visitedPages.current.size + " صفحه تلاش شد. این نتیجه به معنی اسکن کامل حساب نیست.");
      return;
    }
    setScanSummary((current) => ({ ...current, attemptedPages: visitedPages.current.size }));
    setStatus("در حال پیمایش فقط‌خواندنی: " + visitedPages.current.size + " از حداکثر " + MAX_AUTO_PAGES + " صفحه...");
    if (scanTimer.current) clearTimeout(scanTimer.current);
    scanTimer.current = setTimeout(() => {
      setScanSummary((current) => ({ ...current, failedPages: current.failedPages + 1 }));
      setStatus("بارگذاری صفحه در مهلت مقرر تمام نشد؛ صفحه ناموفق ثبت و پیمایش ادامه داده شد.");
      visitNextPage();
    }, 30000);
    webView.current?.injectJavaScript("window.location.href = " + JSON.stringify(nextUrl) + "; true;");
  }, []);

  const schedulePageRead = useCallback((delayMs = 1800) => {
    if (scanTimer.current) clearTimeout(scanTimer.current);
    scanTimer.current = setTimeout(() => {
      readVisiblePage();
      scanTimer.current = setTimeout(() => {
        setScanSummary((current) => ({ ...current, failedPages: current.failedPages + 1 }));
        setStatus("پاسخ استخراج صفحه دریافت نشد؛ پیمایش به صفحه بعد ادامه یافت.");
        visitNextPage();
      }, 15000);
    }, delayMs);
  }, [readVisiblePage, visitNextPage]);

  const startAutoScan = useCallback(() => {
    if (!navigation?.url || !isAgahUrl(navigation.url)) {
      setStatus("ابتدا وارد دامنه رسمی آگاه شو؛ سپس پیمایش خودکار را آغاز کن.");
      return;
    }
    if (scanTimer.current) clearTimeout(scanTimer.current);
    autoScan.current = true;
    scanQueue.current = [];
    visitedPages.current = new Set([scanKey(navigation.url)]);
    setScanSummary({ ...EMPTY_AGAH_SCAN_SUMMARY, status: "running", attemptedPages: 1, maxPages: MAX_AUTO_PAGES, startedAt: new Date().toISOString() });
    setStatus("پیمایش خودکار شروع شد. فقط مقصدهای ناوبری قابل مشاهده خوانده می‌شوند؛ هیچ دکمه‌ای کلیک و هیچ فرمی ارسال نمی‌شود.");
    schedulePageRead(0);
  }, [navigation?.url, schedulePageRead]);

  const stopAutoScan = useCallback(() => {
    autoScan.current = false;
    if (scanTimer.current) clearTimeout(scanTimer.current);
    setScanSummary((current) => ({ ...current, status: "stopped", finishedAt: new Date().toISOString() }));
    setStatus("پیمایش به درخواست کاربر متوقف شد؛ صفحات ثبت‌شده حفظ شدند.");
  }, []);

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as Record<string, unknown>;
      if (payload.type === "SADI_AGAH_READ_ERROR" || payload.type === "SADI_AGAH_VISIBLE_PAGE") {
        if (scanTimer.current) clearTimeout(scanTimer.current);
      }
      if (payload.type === "SADI_AGAH_READ_ERROR") {
        setScanSummary((current) => ({ ...current, failedPages: current.failedPages + 1 }));
        setStatus("خواندن صفحه ناموفق بود: " + String(payload.error || "خطای نامشخص"));
        if (autoScan.current) { if (scanTimer.current) clearTimeout(scanTimer.current); scanTimer.current = setTimeout(visitNextPage, 700); }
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
        setScanSummary((current) => ({ ...current, failedPages: current.failedPages + (autoScan.current ? 1 : 0) }));
        setStatus("متن یا جدول قابل مشاهده‌ای پیدا نشد. صفحه قبلی حفظ شد.");
        if (autoScan.current) scanTimer.current = setTimeout(visitNextPage, 700);
        return;
      }
      const updatedPages = upsertAgahSnapshot(pages, next);
      setPages(updatedPages);
      onPageRead(updatedPages);
      setCopyStatus("");
      if (autoScan.current) setScanSummary((current) => ({ ...current, capturedPages: current.capturedPages + 1 }));
      const rowCount = tables.reduce((sum, table) => sum + table.length, 0);
      if (autoScan.current) {
        const links = Array.isArray(payload.links) ? payload.links : [];
        let queuedNow = 0;
        let skippedNow = 0;
        for (const item of links) {
          if (!item || typeof item !== "object") continue;
          const link = item as Record<string, unknown>;
          const href = typeof link.href === "string" ? link.href : "";
          const label = typeof link.label === "string" ? link.label : "";
          const blockedLabel = /logout|signout|cancel|submit|execute|buy|sell|withdraw|transfer|payment|ثبت.?سفارش|خرید|فروش|ابطال|لغو/i;
          const key = scanKey(href);
          if (isSafeAgahReadLink(href) && !blockedLabel.test(label) && !visitedPages.current.has(key) && !scanQueue.current.some((queued) => scanKey(queued) === key)) {
            scanQueue.current.push(href); queuedNow += 1;
          } else { skippedNow += 1; }
        }
        setScanSummary((current) => ({ ...current, discoveredLinks: current.discoveredLinks + links.length, queuedLinks: current.queuedLinks + queuedNow, skippedLinks: current.skippedLinks + skippedNow }));
        setStatus("صفحه " + visitedPages.current.size + " ثبت شد؛ " + links.length + " لینک دیده شد، " + queuedNow + " لینک امن به صف رفت؛ " + tables.length + " جدول و " + rowCount + " ردیف.");
        if (scanTimer.current) clearTimeout(scanTimer.current);
        scanTimer.current = setTimeout(visitNextPage, 900);
      } else {
        setStatus("صفحه ثبت شد: " + tables.length + " جدول/شبکه و " + rowCount + " ردیف شناسایی شد.");
      }
    } catch {
      setStatus("پاسخ صفحه قابل پردازش نبود؛ صفحه‌های قبلی حفظ شده‌اند. دوباره تلاش کن.");
    }
  }, [onPageRead, pages, visitNextPage]);

  const clearPages = () => {
    setPages([]);
    setCopyStatus("");
    onClear();
    setStatus("مجموعه داده‌های خوانده‌شده از حافظه موقت برنامه پاک شد.");
  };

  const copyShortReport = async () => {
    if (!pages.length) return;
    try {
      await Clipboard.setStringAsync(`${buildAgahShortReport(pages, scanSummary)}\n\n${portfolioSummary}`);
      setCopyStatus("گزارش کوتاه در کلیپ‌بورد کپی شد.");
    } catch {
      setCopyStatus("کپی گزارش کوتاه ناموفق بود.");
    }
  };

  const copyRawData = async () => {
    if (!pages.length) return;
    try {
      await Clipboard.setStringAsync(serializeAgahRawData(pages, scanSummary));
      setCopyStatus("داده خام صفحات ثبت‌شده در کلیپ‌بورد کپی شد.");
    } catch {
      setCopyStatus("کپی داده خام ناموفق بود.");
    }
  };

  const removePage = (url: string) => {
    const updatedPages = pages.filter((page) => page.url !== url);
    setPages(updatedPages);
    onPageRead(updatedPages);
  };

  const question = "تحلیل جامع اطلاعات ثبت‌شده آگاه را انجام بده. ابتدا پوشش صفحات، تازگی و محدودیت داده را مشخص کن. اطلاعات پرتفوی، نقد، دارایی‌ها، معاملات، سود و زیان و دیدبان را فقط در صورت وجود استخراج و تطبیق بده. نمادهای در معرض ریزش، شکست حمایت یا نزدیک مقاومت را با شواهد، زمان، سناریو و نقطه ابطال اولویت‌بندی کن. داده ناقص یا متناقض را اعلام کن و هیچ عددی را حدس نزن. هیچ سفارش خودکاری انجام نده.";

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>مرورگر داخلی آساتریدر آگاه</Text>
      <Text style={styles.hint}>ورود در دامنه رسمی آگاه انجام می‌شود. برنامه فقط متن و جدول‌های قابل مشاهده را با درخواست خودت می‌خواند؛ رمز و کد ورود استخراج یا ذخیره نمی‌شوند.</Text>
      <View style={styles.actions}>
        <TouchableOpacity style={styles.smallButton} onPress={() => webView.current?.goBack()} disabled={!navigation?.canGoBack}><Text style={styles.buttonText}>قبلی</Text></TouchableOpacity>
        <TouchableOpacity style={styles.smallButton} onPress={() => webView.current?.goForward()} disabled={!navigation?.canGoForward}><Text style={styles.buttonText}>بعدی</Text></TouchableOpacity>
        <TouchableOpacity style={styles.smallButton} onPress={() => webView.current?.reload()}><Text style={styles.buttonText}>بازخوانی</Text></TouchableOpacity>
        <TouchableOpacity style={styles.readButton} onPress={autoScan.current ? stopAutoScan : startAutoScan}><Text style={styles.readButtonText}>{autoScan.current ? "توقف پیمایش" : "شروع پیمایش خودکار"}</Text></TouchableOpacity>
      </View>
      <View style={[styles.browser, { height: Math.max(440, Math.floor(windowHeight * 0.82)) }]}>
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
          onLoadEnd={() => {
            finishLoading();
            if (autoScan.current) schedulePageRead(1800);
          }}
          onError={() => {
            finishLoading();
            if (scanTimer.current) clearTimeout(scanTimer.current);
            if (autoScan.current) setScanSummary((current) => ({ ...current, failedPages: current.failedPages + 1 }));
            setStatus("بارگذاری صفحه ناموفق بود؛ اتصال اینترنت یا دسترسی به سایت را بررسی کن.");
            if (autoScan.current) { if (scanTimer.current) clearTimeout(scanTimer.current); scanTimer.current = setTimeout(visitNextPage, 900); }
          }}
          onHttpError={(event) => {
            finishLoading();
            if (event.nativeEvent.statusCode >= 400) {
              setStatus(`پاسخ سایت: HTTP ${event.nativeEvent.statusCode}`);
              if (autoScan.current) {
                if (scanTimer.current) clearTimeout(scanTimer.current);
                setScanSummary((current) => ({ ...current, failedPages: current.failedPages + 1 }));
                scanTimer.current = setTimeout(visitNextPage, 900);
              }
            }
          }}
          onMessage={handleMessage}
          nestedScrollEnabled
          scrollEnabled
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

      <View style={styles.panel}>
        <View style={styles.panelHeader}>
          <Text style={styles.panelTitle}>واسط داده آگاه</Text>
          <Text style={styles.count}>{pages.length.toLocaleString("fa-IR")} صفحه ثبت‌شده</Text>
        </View>
        <Text style={styles.hint}>پس از ورود، پیمایش را آغاز کن. برنامه فقط مقصدهای ناوبری قابل مشاهده را بررسی می‌کند؛ هیچ کنترل یا فرمی را فعال نمی‌کند. مسیرهای معامله، لغو، انتقال وجه و خروج مسدودند.</Text>
        <View style={styles.scanProgressHeader}><Text style={styles.status}>وضعیت پیمایش: {scanSummary.status} | تلاش: {scanSummary.attemptedPages}/{scanSummary.maxPages} | ثبت: {scanSummary.capturedPages} | خطا: {scanSummary.failedPages}</Text><Text style={styles.scanProgressPercent}>{scanProgress}٪</Text></View>
        <View style={styles.scanProgressTrack}><View style={[styles.scanProgressFill, { width: `${scanProgress}%` as `${number}%` }]} /></View>
        <Text style={styles.pageMeta}>درصد، میزان استفاده از سقف ۲۵ صفحه را نشان می‌دهد و به معنی درصد پوشش کل حساب نیست.</Text>
        {pages.length > 0 ? <View style={styles.portfolioSummaryBox}><Text style={styles.portfolioSummaryText}>{portfolioSummary}</Text></View> : null}
        {pages.length > 0 ? (
          <>
            <View style={styles.copyActions}>
              <TouchableOpacity onPress={copyShortReport} style={styles.secondaryButton}><Text style={styles.secondaryText}>کپی گزارش کوتاه</Text></TouchableOpacity>
              <TouchableOpacity onPress={copyRawData} style={styles.secondaryButton}><Text style={styles.secondaryText}>کپی داده خام</Text></TouchableOpacity>
            </View>
            {copyStatus ? <Text style={styles.status}>{copyStatus}</Text> : null}
            {pages.map((page, index) => (
              <View key={page.url} style={styles.pageRow}>
                <View style={styles.pageInfo}>
                  <Text style={styles.pageTitle}>{index + 1}. {page.title || "صفحه بدون عنوان"}</Text>
                  <Text style={styles.pageMeta}>{page.tables.length} جدول · {page.text.length.toLocaleString("fa-IR")} نویسه</Text>
                  <Text style={styles.pageUrl} numberOfLines={1}>{page.url}</Text>
                </View>
                <TouchableOpacity onPress={() => removePage(page.url)} style={styles.removeButton}><Text style={styles.removeText}>حذف</Text></TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity onPress={clearPages} style={styles.clearButton}><Text style={styles.clearText}>پاک‌کردن همه صفحات ثبت‌شده</Text></TouchableOpacity>
          </>
        ) : (
          <Text style={styles.emptyReport}>هنوز صفحه‌ای ثبت نشده است. ابتدا وارد حساب شو و صفحه پرتفوی یا دیدبان را ثبت کن.</Text>
        )}
      </View>

      <View style={styles.analysisDocument}>
        <View style={styles.documentHeader}>
          <Text style={styles.documentEyebrow}>SADI / AI RADAR REPORT</Text>
          <Text style={styles.documentTitle}>تحلیل رادار</Text>
        </View>
        <Text style={styles.hint}>تمام صفحات ثبت‌شده مستقیماً به مدل آفلاین فرستاده می‌شوند؛ نیازی به کپی یا Paste نیست.</Text>
        <TouchableOpacity disabled={!pages.length || !canAnalyze || analysisBusy} onPress={() => onAnalyze(question, pages)} style={[styles.analyzeButton, (!pages.length || !canAnalyze || analysisBusy) && styles.disabled]}>
          <Text style={styles.analyzeText}>{analysisBusy ? "در حال تحلیل اطلاعات ثبت‌شده..." : !pages.length ? "ابتدا صفحات آگاه را ثبت کن" : canAnalyze ? "تحلیل مجموعه صفحات با رادار AI" : "برای تحلیل، مدل آفلاین را بارگذاری کن"}</Text>
        </TouchableOpacity>
        {analysisResult ? (
          <View style={styles.reportBody}>
            <Text style={styles.reportLabel}>گزارش تحلیل</Text>
            <Text style={styles.result}>{analysisResult}</Text>
          </View>
        ) : (
          <Text style={styles.emptyReport}>پس از ثبت صفحات و انتخاب دکمه تحلیل، گزارش در همین بخش نمایش داده می‌شود.</Text>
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
  browser: { overflow: "hidden", borderWidth: 1, borderColor: "#66552b", borderRadius: 12, backgroundColor: "#fff" },
  webView: { flex: 1 },
  loading: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", gap: 8 },
  loadingHint: { color: "#c9c2ad", fontSize: 10, textAlign: "center", lineHeight: 16, paddingHorizontal: 18 },
  status: { color: "#d4af37", fontSize: 11, textAlign: "right", lineHeight: 18 },
  scanProgressHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 8 },
  scanProgressPercent: { color: "#f0d47a", fontSize: 12, fontWeight: "900" },
  scanProgressTrack: { height: 7, borderRadius: 5, overflow: "hidden", backgroundColor: "#302a1d" },
  scanProgressFill: { height: 7, borderRadius: 5, backgroundColor: "#d4af37" },
  panel: { backgroundColor: "#151515", borderWidth: 1, borderColor: "#51452b", borderRadius: 14, padding: 13, gap: 10 },
  panelHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  panelTitle: { color: "#f0d47a", fontSize: 16, fontWeight: "900", textAlign: "right" },
  count: { color: "#d4af37", fontSize: 11, fontWeight: "800" },
  portfolioSummaryBox: { backgroundColor: "#101010", borderWidth: 1, borderColor: "#51452b", borderRadius: 10, padding: 11 },
  portfolioSummaryText: { color: "#eee7d5", fontSize: 11, lineHeight: 21, textAlign: "right" },
  copyActions: { flexDirection: "row-reverse", gap: 8 },
  secondaryButton: { flex: 1, borderWidth: 1, borderColor: "#806b35", borderRadius: 9, padding: 10, alignItems: "center" },
  secondaryText: { color: "#e5c76c", fontSize: 11, fontWeight: "800" },
  pageRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#302a1d" },
  pageInfo: { flex: 1, gap: 3 },
  pageTitle: { color: "#eee7d5", fontSize: 12, fontWeight: "800", textAlign: "right" },
  pageMeta: { color: "#b8b2a3", fontSize: 10, textAlign: "right" },
  pageUrl: { color: "#8e846d", fontSize: 9, textAlign: "right" },
  removeButton: { padding: 8 },
  removeText: { color: "#d58c7b", fontSize: 10, fontWeight: "700" },
  emptyReport: { color: "#999181", fontSize: 11, lineHeight: 20, textAlign: "right", paddingVertical: 8 },
  analysisDocument: { backgroundColor: "#11110f", borderWidth: 1, borderColor: "#8a702d", borderRadius: 15, padding: 15, gap: 12 },
  documentHeader: { gap: 4, alignItems: "flex-end", borderBottomWidth: 1, borderBottomColor: "#51452b", paddingBottom: 10 },
  documentEyebrow: { color: "#a48b4b", fontSize: 9, letterSpacing: 1.4, fontWeight: "800" },
  documentTitle: { color: "#f0d47a", fontSize: 19, fontWeight: "900", textAlign: "right" },
  reportBody: { gap: 8 },
  reportLabel: { color: "#e5c76c", fontSize: 12, fontWeight: "800", textAlign: "right" },
  result: { color: "#eee7d5", fontSize: 12, lineHeight: 22, textAlign: "right", backgroundColor: "#101010", borderWidth: 1, borderColor: "#51452b", borderRadius: 10, padding: 12 },
  analyzeButton: { backgroundColor: "#d4af37", borderRadius: 10, padding: 13, alignItems: "center" },
  analyzeText: { color: "#111", fontSize: 12, fontWeight: "800", textAlign: "center" },
  clearButton: { borderWidth: 1, borderColor: "#74493f", borderRadius: 10, padding: 10, alignItems: "center" },
  clearText: { color: "#e28b79", fontSize: 11, fontWeight: "700" },
  disabled: { opacity: 0.45 },
});
