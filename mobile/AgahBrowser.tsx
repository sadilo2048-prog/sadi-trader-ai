import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWindowDimensions } from "react-native";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";
import { buildAgahExtractionScript } from "./agah-dom-extractor";
import OrderFlowPanel from "./OrderFlowPanel";
import type { OrderFlowSnapshot } from "./order-flow";
import { analyzeAgahPortfolio, buildAgahPortfolioSummary } from "./agah-portfolio";
import {
  buildAgahShortReport,
  serializeAgahRawData,
  upsertAgahSnapshot,
  type AgahPageSnapshot,
} from "./agah-data";

type Props = {
  initialPages: AgahPageSnapshot[];
  onPageRead: (pages: AgahPageSnapshot[]) => void;
  onSnapshotCaptured?: (page: AgahPageSnapshot) => void;
  orderFlowSnapshots?: OrderFlowSnapshot[];
  onAnalyze: (question: string, pages: AgahPageSnapshot[]) => void;
  canAnalyze: boolean;
  analysisBusy: boolean;
  analysisResult: string;
  onClear: () => void;
};

type AgahScanPhase = "idle" | "reading" | "navigating" | "completed" | "partial" | "failed" | "stopped";
type AgahScanState = {
  phase: AgahScanPhase;
  completed: number;
  discovered: number;
  queued: number;
  currentTitle: string;
  currentUrl: string;
  errors: string[];
};

const INITIAL_SCAN_STATE: AgahScanState = {
  phase: "idle",
  completed: 0,
  discovered: 0,
  queued: 0,
  currentTitle: "",
  currentUrl: "",
  errors: [],
};

const START_URL = "https://online.agah.com";
const MAX_TEXT = 12000;
const MAX_TABLES = 12;
const MAX_ROWS = 30;
const MAX_AUTO_PAGES = 25;

function scanKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    url.hash = "";
    url.searchParams.sort();
    return url.toString().replace(/\/$/, "");
  } catch { return rawUrl; }
}

function isSafeAgahReadLink(rawUrl: string): boolean {
  if (!isAgahUrl(rawUrl)) return false;
  try {
    const url = new URL(rawUrl);
    const blocked = /logout|signout|log-out|cancel|void|submit|execute|place-order|new-order|buy|sell|withdraw|transfer|payment|ثبت.?سفارش|خرید|فروش|ابطال|لغو/i;
    return !blocked.test(url.pathname + " " + url.search);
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

export default function AgahBrowser({ initialPages, onPageRead, onSnapshotCaptured, orderFlowSnapshots = [], onAnalyze, canAnalyze, analysisBusy, analysisResult, onClear }: Props) {
  const { height: windowHeight } = useWindowDimensions();
  const webView = useRef<WebView>(null);
  const [navigation, setNavigation] = useState<WebViewNavigation | null>(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState("برای ورود، اطلاعات حساب را فقط در صفحه رسمی آگاه وارد کن.");
  const [pages, setPages] = useState<AgahPageSnapshot[]>(initialPages);
  const portfolioAnalysis = useMemo(() => analyzeAgahPortfolio(pages), [pages]);
  const portfolioSummary = useMemo(() => buildAgahPortfolioSummary(portfolioAnalysis), [portfolioAnalysis]);
  const [copyStatus, setCopyStatus] = useState("");
  const loadTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoScan = useRef(false);
  const scanQueue = useRef<string[]>([]);
  const visitedPages = useRef<Set<string>>(new Set());
  const discoveredPages = useRef<Set<string>>(new Set());
  const capturedPages = useRef<Set<string>>(new Set());
  const scanErrors = useRef<string[]>([]);
  const scanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visitNextPageRef = useRef<() => void>(() => undefined);
  const [scanState, setScanState] = useState<AgahScanState>(INITIAL_SCAN_STATE);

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

  const finishScan = useCallback((requestedPhase?: "partial" | "failed" | "stopped") => {
    if (scanTimer.current) {
      clearTimeout(scanTimer.current);
      scanTimer.current = null;
    }
    autoScan.current = false;
    const completed = capturedPages.current.size;
    const discovered = discoveredPages.current.size;
    const errors = [...scanErrors.current].slice(-10);
    const phase: AgahScanPhase = requestedPhase ??
      (completed === 0 ? "failed" : errors.length > 0 || completed < discovered || discovered <= 1 ? "partial" : "completed");
    setScanState({
      phase,
      completed,
      discovered,
      queued: 0,
      currentTitle: "",
      currentUrl: "",
      errors,
    });
    if (phase === "completed") {
      setStatus(`پیمایش ${completed} صفحه شناسایی‌شده با موفقیت پایان یافت؛ کامل بودن کل حساب آگاه تأیید نشده است.`);
    } else if (phase === "stopped") {
      setStatus(`پیمایش به درخواست شما متوقف شد؛ ${completed} صفحه ثبت شد و ${Math.max(0, discovered - completed)} صفحه بررسی‌نشده باقی ماند.`);
    } else if (phase === "failed") {
      setStatus("اسکن ناموفق بود؛ هیچ صفحه‌ای با موفقیت ثبت نشد. جزئیات خطا در گزارش اسکن آمده است.");
    } else {
      setStatus(`پیمایش ناقص پایان یافت؛ ${completed} از ${discovered} صفحه شناسایی‌شده ثبت شد. پوشش کل حساب تأیید نشده است.`);
    }
  }, []);

  const readVisiblePage = useCallback(() => {
    setStatus("در حال خواندن متن و جدول‌های قابل مشاهده صفحه...");
    if (autoScan.current) {
      setScanState((previous) => ({ ...previous, phase: "reading" }));
      if (scanTimer.current) clearTimeout(scanTimer.current);
      scanTimer.current = setTimeout(() => {
        if (!autoScan.current) return;
        scanErrors.current = [...scanErrors.current, "پاسخ استخراج صفحه در مهلت مقرر دریافت نشد."].slice(-10);
        setScanState((previous) => ({ ...previous, errors: [...scanErrors.current] }));
        visitNextPageRef.current();
      }, 12000);
    }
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
      finishScan();
      return;
    }
    const pathLabel = (() => { try { return new URL(nextUrl).pathname; } catch { return "صفحه بعدی"; } })();
    setScanState((previous) => ({
      ...previous,
      phase: "navigating",
      completed: capturedPages.current.size,
      discovered: discoveredPages.current.size,
      queued: scanQueue.current.length,
      currentTitle: pathLabel,
      currentUrl: nextUrl,
      errors: [...scanErrors.current],
    }));
    setStatus(`در حال رفتن به ${pathLabel}؛ ${capturedPages.current.size} صفحه از ${discoveredPages.current.size} صفحه شناسایی‌شده ثبت شده است.`);
    if (scanTimer.current) clearTimeout(scanTimer.current);
    scanTimer.current = setTimeout(() => {
      if (!autoScan.current) return;
      scanErrors.current = [...scanErrors.current, `مهلت بارگذاری صفحه تمام شد: ${pathLabel}`].slice(-10);
      setScanState((previous) => ({ ...previous, errors: [...scanErrors.current] }));
      visitNextPageRef.current();
    }, 20000);
    webView.current?.injectJavaScript("window.location.href = " + JSON.stringify(nextUrl) + "; true;");
  }, [finishScan]);
  visitNextPageRef.current = visitNextPage;

  const startAutoScan = useCallback(() => {
    if (!navigation?.url || !isAgahUrl(navigation.url)) {
      setStatus("ابتدا وارد دامنه رسمی آگاه شو؛ سپس پیمایش خودکار را آغاز کن.");
      return;
    }
    if (autoScan.current) return;
    if (scanTimer.current) clearTimeout(scanTimer.current);
    autoScan.current = true;
    scanQueue.current = [];
    visitedPages.current = new Set([scanKey(navigation.url)]);
    discoveredPages.current = new Set([scanKey(navigation.url)]);
    capturedPages.current = new Set();
    scanErrors.current = [];
    setScanState({
      phase: "reading",
      completed: 0,
      discovered: 1,
      queued: 0,
      currentTitle: navigation.title || "صفحه جاری",
      currentUrl: navigation.url,
      errors: [],
    });
    setStatus("اسکن آغاز شد؛ در حال خواندن صفحه جاری و شناسایی مسیرهای داخلی مجاز...");
    readVisiblePage();
  }, [navigation?.url, navigation?.title, readVisiblePage]);

  const stopAutoScan = useCallback(() => {
    if (!autoScan.current) return;
    finishScan("stopped");
  }, [finishScan]);

  const scanActive = scanState.phase === "reading" || scanState.phase === "navigating";
  const scanProgress = scanState.phase === "completed" ? 100
    : scanState.phase === "idle" || scanState.phase === "failed" ? 0
      : Math.min(99, Math.floor((scanState.completed / Math.max(scanState.discovered, 1)) * 100));
  const scanPhaseLabel = scanState.phase === "reading" ? "در حال خواندن صفحه"
    : scanState.phase === "navigating" ? "در حال پیمایش"
      : scanState.phase === "completed" ? "پایان موفق صفحات شناسایی‌شده"
        : scanState.phase === "partial" ? "پایان ناقص"
          : scanState.phase === "failed" ? "عملیات ناموفق"
            : scanState.phase === "stopped" ? "متوقف‌شده به درخواست کاربر" : "";

  const handleMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const payload = JSON.parse(event.nativeEvent.data) as Record<string, unknown>;
      if (payload.type === "SADI_AGAH_READ_ERROR") {
        const message = `خواندن صفحه ناموفق بود: ${String(payload.error || "خطای نامشخص")}`;
        if (autoScan.current) {
          if (scanTimer.current) clearTimeout(scanTimer.current);
          scanErrors.current = [...scanErrors.current, message].slice(-10);
          setScanState((previous) => ({ ...previous, errors: [...scanErrors.current] }));
          scanTimer.current = setTimeout(visitNextPage, 600);
        } else {
          setStatus(message);
        }
        return;
      }
      if (payload.type !== "SADI_AGAH_VISIBLE_PAGE") return;
      if (scanTimer.current) {
        clearTimeout(scanTimer.current);
        scanTimer.current = null;
      }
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
        const message = `محتوای قابل استخراج در صفحه پیدا نشد: ${next.title}`;
        if (autoScan.current) {
          scanErrors.current = [...scanErrors.current, message].slice(-10);
          setScanState((previous) => ({ ...previous, errors: [...scanErrors.current] }));
          scanTimer.current = setTimeout(visitNextPage, 600);
        } else {
          setStatus(message);
        }
        return;
      }
      onSnapshotCaptured?.(next);
      const updatedPages = upsertAgahSnapshot(pages, next);
      setPages(updatedPages);
      onPageRead(updatedPages);
      setCopyStatus("");
      const rowCount = tables.reduce((sum, table) => sum + table.length, 0);
      if (autoScan.current) {
        const currentKey = scanKey(next.url);
        discoveredPages.current.add(currentKey);
        capturedPages.current.add(currentKey);
        const links = Array.isArray(payload.links) ? payload.links : [];
        for (const item of links) {
          if (!item || typeof item !== "object") continue;
          const link = item as Record<string, unknown>;
          const href = typeof link.href === "string" ? link.href : "";
          const label = typeof link.label === "string" ? link.label : "";
          const blockedLabel = /logout|signout|cancel|submit|execute|place-order|new-order|buy|sell|withdraw|transfer|payment|ثبت.?سفارش|خرید|فروش|ابطال|لغو/i;
          const key = scanKey(href);
          if (isSafeAgahReadLink(href) && !blockedLabel.test(label) && !discoveredPages.current.has(key) && !scanQueue.current.some((queued) => scanKey(queued) === key)) {
            discoveredPages.current.add(key);
            scanQueue.current.push(href);
          }
        }
        setScanState((previous) => ({
          ...previous,
          phase: "reading",
          completed: capturedPages.current.size,
          discovered: discoveredPages.current.size,
          queued: scanQueue.current.length,
          currentTitle: next.title,
          currentUrl: next.url,
          errors: [...scanErrors.current],
        }));
        setStatus(`صفحه «${next.title}» ثبت شد؛ ${tables.length} جدول و ${rowCount} ردیف. ${scanQueue.current.length} مسیر مجاز در صف است.`);
        if (scanTimer.current) clearTimeout(scanTimer.current);
        scanTimer.current = setTimeout(visitNextPage, 800);
      } else {
        setStatus("صفحه ثبت شد: " + tables.length + " جدول/شبکه و " + rowCount + " ردیف شناسایی شد.");
      }
    } catch {
      const message = "پاسخ صفحه قابل پردازش نبود؛ صفحه‌های قبلی حفظ شده‌اند.";
      if (autoScan.current) {
        scanErrors.current = [...scanErrors.current, message].slice(-10);
        setScanState((previous) => ({ ...previous, errors: [...scanErrors.current] }));
        if (scanTimer.current) clearTimeout(scanTimer.current);
        scanTimer.current = setTimeout(visitNextPage, 600);
      } else {
        setStatus(message + " دوباره تلاش کن.");
      }
    }
  }, [onPageRead, onSnapshotCaptured, pages, visitNextPage]);

  const clearPages = () => {
    setPages([]);
    setCopyStatus("");
    onClear();
    setStatus("مجموعه داده‌های خوانده‌شده از حافظه موقت برنامه پاک شد.");
  };

  const copyShortReport = async () => {
    if (!pages.length) return;
    try {
      await Clipboard.setStringAsync(`${buildAgahShortReport(pages)}\n\n${portfolioSummary}`);
      setCopyStatus("گزارش کوتاه در کلیپ‌بورد کپی شد.");
    } catch {
      setCopyStatus("کپی گزارش کوتاه ناموفق بود.");
    }
  };

  const copyRawData = async () => {
    if (!pages.length) return;
    try {
      await Clipboard.setStringAsync(serializeAgahRawData(pages));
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
        <TouchableOpacity style={styles.readButton} onPress={startAutoScan} disabled={scanActive}><Text style={styles.readButtonText}>{scanActive ? "اسکن در حال اجرا..." : "شروع پیمایش خودکار"}</Text></TouchableOpacity>
        {scanActive ? <TouchableOpacity style={styles.stopButton} onPress={stopAutoScan}><Text style={styles.stopButtonText}>توقف اسکن</Text></TouchableOpacity> : null}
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
            if (autoScan.current) {
              if (scanTimer.current) clearTimeout(scanTimer.current);
              scanTimer.current = setTimeout(readVisiblePage, 1400);
            }
          }}
          onError={() => {
            finishLoading();
            const message = "بارگذاری صفحه ناموفق بود؛ اتصال اینترنت یا دسترسی به سایت را بررسی کن.";
            if (autoScan.current) {
              scanErrors.current = [...scanErrors.current, message].slice(-10);
              setScanState((previous) => ({ ...previous, errors: [...scanErrors.current] }));
              if (scanTimer.current) clearTimeout(scanTimer.current);
              scanTimer.current = setTimeout(visitNextPage, 600);
            } else {
              setStatus(message);
            }
          }}
          onHttpError={(event) => {
            finishLoading();
            if (event.nativeEvent.statusCode >= 400) {
              const message = `پاسخ سایت: HTTP ${event.nativeEvent.statusCode}`;
              if (autoScan.current) {
                scanErrors.current = [...scanErrors.current, message].slice(-10);
                setScanState((previous) => ({ ...previous, errors: [...scanErrors.current] }));
                if (scanTimer.current) clearTimeout(scanTimer.current);
                scanTimer.current = setTimeout(visitNextPage, 600);
              } else {
                setStatus(message);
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
      {scanState.phase !== "idle" ? (
        <View style={styles.scanPanel}>
          <View style={styles.scanHeader}>
            <Text style={styles.scanTitle}>وضعیت پیمایش آگاه</Text>
            <Text style={styles.scanPercent}>{scanProgress.toLocaleString("fa-IR")}٪</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${scanProgress}%` }]} />
          </View>
          <Text style={styles.scanMeta}>{scanPhaseLabel}</Text>
          <Text style={styles.scanMeta}>صفحات ثبت‌شده: {scanState.completed.toLocaleString("fa-IR")} از {scanState.discovered.toLocaleString("fa-IR")} مسیر شناسایی‌شده · در صف: {scanState.queued.toLocaleString("fa-IR")} · ثبت‌نشده: {Math.max(0, scanState.discovered - scanState.completed).toLocaleString("fa-IR")}</Text>
          {scanState.currentTitle ? <Text style={styles.scanMeta}>صفحه جاری: {scanState.currentTitle}</Text> : null}
          {scanState.errors.length > 0 ? <Text style={styles.scanError}>خطاها: {scanState.errors.length.toLocaleString("fa-IR")} مورد؛ آخرین مورد: {scanState.errors[scanState.errors.length - 1]}</Text> : null}
          <Text style={styles.scanFootnote}>درصد بر اساس مسیرهای شناسایی‌شده است؛ ۱۰۰٪ به معنی اسکن کامل همه بخش‌های حساب نیست.</Text>
        </View>
      ) : null}

      <View style={styles.panel}>
        <View style={styles.panelHeader}>
          <Text style={styles.panelTitle}>واسط داده آگاه</Text>
          <Text style={styles.count}>{pages.length.toLocaleString("fa-IR")} صفحه ثبت‌شده</Text>
        </View>
        <Text style={styles.hint}>پس از ورود به حساب، یک‌بار «شروع پیمایش خودکار» را بزن. برنامه پیوندهای داخلی قابل‌دسترسی را بررسی می‌کند؛ مسیرهای ثبت سفارش، خریدوفروش، لغو، انتقال وجه و خروج از حساب مسدودند. محدودیت سایت یا صفحات بارگذاری پویا ممکن است پوشش را ناقص کند.</Text>
        {pages.length > 0 ? <View style={styles.portfolioSummaryBox}><Text style={styles.portfolioSummaryText}>{portfolioSummary}</Text></View> : null}
        <OrderFlowPanel snapshots={orderFlowSnapshots} />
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
  stopButton: { backgroundColor: "#512d28", borderColor: "#9b5547", borderWidth: 1, borderRadius: 9, paddingVertical: 9, paddingHorizontal: 12 },
  stopButtonText: { color: "#f0b0a1", fontSize: 11, fontWeight: "800" },
  scanPanel: { backgroundColor: "#17150f", borderWidth: 1, borderColor: "#806b35", borderRadius: 12, padding: 12, gap: 7 },
  scanHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  scanTitle: { color: "#f0d47a", fontSize: 13, fontWeight: "900" },
  scanPercent: { color: "#f0d47a", fontSize: 18, fontWeight: "900" },
  progressTrack: { height: 9, backgroundColor: "#353126", borderRadius: 9, overflow: "hidden" },
  progressFill: { height: 9, backgroundColor: "#d4af37", borderRadius: 9 },
  scanMeta: { color: "#d6cfbd", fontSize: 10, textAlign: "right", lineHeight: 17 },
  scanError: { color: "#f0a08f", fontSize: 10, textAlign: "right", lineHeight: 17 },
  scanFootnote: { color: "#938a75", fontSize: 9, textAlign: "right", lineHeight: 15 },
  browser: { overflow: "hidden", borderWidth: 1, borderColor: "#66552b", borderRadius: 12, backgroundColor: "#fff" },
  webView: { flex: 1 },
  loading: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", gap: 8 },
  loadingHint: { color: "#c9c2ad", fontSize: 10, textAlign: "center", lineHeight: 16, paddingHorizontal: 18 },
  status: { color: "#d4af37", fontSize: 11, textAlign: "right", lineHeight: 18 },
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
