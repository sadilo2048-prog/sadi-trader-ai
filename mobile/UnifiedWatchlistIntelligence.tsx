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
import { fetchCodalWatchlist, fetchTsetmcMarketOverview, type CodalWatchlistEvidence, type MarketOverviewSnapshot } from "./market-intelligence-sources";
import type { AssistantEvidence } from "./ai-assistant-prompt";
import type { AgahPageSnapshot } from "./agah-data";
import { analyzeAgahPortfolio, buildAgahPortfolioSummary } from "./agah-portfolio";
import type { InstrumentIntelligence } from "./instrument-intelligence";
import { buildOrderFlowReport, type OrderFlowSnapshot } from "./order-flow";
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
  assessWatchlistSymbolQuality,
  buildUnifiedWatchlistEvidence,
  buildUnifiedWatchlistReport,
  chunkUnifiedWatchlistItems,
  getUnifiedOutputProfile,
} from "./unified-watchlist";

const SNAPSHOT_CACHE_KEY = "sadi.trader.ai.unified.snapshot.v1";
const AUTO_REFRESH_MS = 5 * 60 * 1000;
let automaticModelLoadAttempted = false;

type Props = {
  watchlist: string[];
  histories: Record<string, SymbolObservation[]>;
  onSnapshot: (snapshot: MarketSnapshot) => void;
  agahPages?: AgahPageSnapshot[];
  instrumentIntelligence?: InstrumentIntelligence | null;
  orderFlowSnapshots?: OrderFlowSnapshot[];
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

export default function UnifiedWatchlistIntelligence({ watchlist, histories, onSnapshot, agahPages = [], instrumentIntelligence = null, orderFlowSnapshots = [] }: Props) {
  const watchlistRef = useRef(watchlist);
  const historiesRef = useRef(histories);
  const onSnapshotRef = useRef(onSnapshot);
  const agahPagesRef = useRef(agahPages);
  const instrumentIntelligenceRef = useRef(instrumentIntelligence);
  const orderFlowRef = useRef(orderFlowSnapshots);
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
  const [marketOverview, setMarketOverview] = useState<MarketOverviewSnapshot | null>(null);
  const [codalEvidence, setCodalEvidence] = useState<CodalWatchlistEvidence[]>([]);

  watchlistRef.current = watchlist;
  historiesRef.current = histories;
  onSnapshotRef.current = onSnapshot;
  agahPagesRef.current = agahPages;
  instrumentIntelligenceRef.current = instrumentIntelligence;
  orderFlowRef.current = orderFlowSnapshots;

  const runAnalysis = useCallback(async () => {
    const symbols = watchlistRef.current;
    const capturedAgahPages = agahPagesRef.current;
    const capturedInstrumentIntelligence = instrumentIntelligenceRef.current;
    const capturedOrderFlowSnapshots = orderFlowRef.current;
    const agahPortfolioAnalysis = analyzeAgahPortfolio(capturedAgahPages);
    const agahPortfolioSummary = buildAgahPortfolioSummary(agahPortfolioAnalysis);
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
      const [networkSnapshot, nextMarketOverview] = await Promise.all([fetchMarketSnapshot(), fetchTsetmcMarketOverview()]);
      const nextCodalEvidence = await fetchCodalWatchlist(symbols);
      if (mountedRef.current) {
        setMarketOverview(nextMarketOverview);
        setCodalEvidence(nextCodalEvidence);
      }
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
      const outputProfile = getUnifiedOutputProfile(nextItems.length);
      const deterministicReport = [
        buildUnifiedWatchlistReport(effectiveSnapshot, nextItems),
        "",
        "TSETMC MarketOverall:",
        `وضعیت: ${nextMarketOverview.status} · شاخص کل: ${nextMarketOverview.indexLastValue ?? "ناموجود"} · تغییر: ${nextMarketOverview.indexChange ?? "ناموجود"} · شاخص هم‌وزن: ${nextMarketOverview.equalWeightIndexLastValue ?? "ناموجود"} · ارزش بازار: ${nextMarketOverview.marketValue ?? "ناموجود"} · تازگی: نامشخص`,
        "",
        "Codal watchlist scan · حالت: " + outputProfile,
        ...nextCodalEvidence.map((item, index) => {
          const noticeLimit = outputProfile === "full" ? 3 : 1;
          const includeDetail = outputProfile === "full" || index < 3;
          const detail = includeDetail ? item.details[0] : null;
          return `${item.symbol}: ${item.status} · ${item.total} اطلاعیه · ${item.letters.slice(0, noticeLimit).map((letter) => `${letter.sentAt} ${letter.title}`).join(" | ") || "عنوانی دریافت نشد"}${detail ? ` · جزئیات: ${detail.reportTitle || detail.letter.title} · ${detail.tables.length} جدول · ${detail.unitNote || "واحد نامشخص"}` : ""}${item.detailError ? ` · جزئیات: ${item.detailError}` : ""}${item.error ? ` · ${item.error}` : ""}`;
        }),
        "",
        "Agah portfolio · صفحات قابل مشاهده و ثبت‌شده: " + capturedAgahPages.length,
        capturedAgahPages.length
          ? agahPortfolioSummary
          : "هنوز صفحه‌ای از آگاه ثبت نشده است؛ پوشش پرتفوی موجود نیست.",
        "پوشش آگاه فقط از صفحات قابل مشاهده و ثبت‌شده است؛ اسکن کامل حساب محسوب نمی‌شود.",
        "",
        "Order flow · عمق بازار آگاه:",
        buildOrderFlowReport(capturedOrderFlowSnapshots),
        "",
        "TSETMC InsCode intelligence:",
        capturedInstrumentIntelligence
          ? `${capturedInstrumentIntelligence.requestedSymbol} · InsCode ${capturedInstrumentIntelligence.insCode} · هویت ${capturedInstrumentIntelligence.identityStatus} · وضعیت ${capturedInstrumentIntelligence.status} · اطلاعیه ${capturedInstrumentIntelligence.announcements.length} · پیام ناظر ${capturedInstrumentIntelligence.messages.length}`
          : "پرونده اختصاصی InsCode هنوز ثبت نشده است.",
      ].join("\n");
      const buildBatchEvidence = (
        batchItems: ReturnType<typeof buildOpportunityResearch>,
        batchNumber: number,
        batchCount: number,
      ): AssistantEvidence => {
        const batchBase = buildUnifiedWatchlistEvidence(effectiveSnapshot, batchItems, undefined, nextItems.length);
        const batchSymbols = new Set(batchItems.map((item) => normalizeTickerSymbol(item.symbol)));
        const batchCodalEvidence = nextCodalEvidence.filter((item) => batchSymbols.has(normalizeTickerSymbol(item.symbol)));
        const batchInstrumentIntelligence = capturedInstrumentIntelligence && batchSymbols.has(normalizeTickerSymbol(capturedInstrumentIntelligence.requestedSymbol))
          ? capturedInstrumentIntelligence
          : null;
        const batchOrderFlowSnapshots = capturedOrderFlowSnapshots
          .filter((item) => batchSymbols.has(normalizeTickerSymbol(item.symbol)))
          .slice(-6);
        const noticeLimit = outputProfile === "full" ? 3 : 1;
        const agahCaptureTimes = capturedAgahPages.map((page) => page.capturedAt).filter(Boolean).sort();
        const latestAgahCapture = agahCaptureTimes.length ? agahCaptureTimes[agahCaptureTimes.length - 1] : null;
        return {
          ...batchBase,
          sourceObservations: [
            ...batchBase.sourceObservations,
            {
              source: "TSETMC MarketOverall",
              receivedAt: nextMarketOverview.receivedAt,
              sourceTimestamp: nextMarketOverview.sourceTimestampCandidate,
              identityVerified: false,
              status: nextMarketOverview.status,
            },
            ...batchCodalEvidence.map((item) => ({
              source: "Codal " + item.symbol,
              receivedAt: item.receivedAt,
              sourceTimestamp: null,
              identityVerified: false,
              status: item.status + ": " + item.total + " notices",
            })),
            ...(capturedAgahPages.length ? [{
              source: "Agah visible pages",
              receivedAt: latestAgahCapture,
              sourceTimestamp: null,
              identityVerified: false,
              status: "visible_pages_only_incomplete · " + capturedAgahPages.length + " pages",
            }] : []),
            ...batchOrderFlowSnapshots.map((item) => ({
              source: "Agah order book " + item.symbol,
              receivedAt: item.capturedAt,
              sourceTimestamp: null,
              identityVerified: false,
              status: "visible_depth_capture_only · instrument id not cross-validated · " + item.levels.length + " levels · side heuristic",
            })),
            ...(batchInstrumentIntelligence ? [{
              source: "TSETMC InsCode instrument intelligence",
              receivedAt: batchInstrumentIntelligence.receivedAt,
              sourceTimestamp: batchInstrumentIntelligence.quoteEvidence?.quote.sourceTimestampCandidate ?? null,
              identityVerified: batchInstrumentIntelligence.identityStatus === "matched",
              status: batchInstrumentIntelligence.status + " · " + batchInstrumentIntelligence.identityStatus,
            }] : []),
          ],
          marketFeatures: [
            ...(batchBase.marketFeatures ?? []),
            {
              batch: { index: batchNumber, total: batchCount, size: batchItems.length, outputProfile },
            },
            {
              marketOverview: {
                status: nextMarketOverview.status,
                receivedAt: nextMarketOverview.receivedAt,
                sourceTimestampCandidate: nextMarketOverview.sourceTimestampCandidate,
                freshness: nextMarketOverview.freshness,
                indexLastValue: nextMarketOverview.indexLastValue,
                indexChange: nextMarketOverview.indexChange,
                equalWeightIndexLastValue: nextMarketOverview.equalWeightIndexLastValue,
                marketValue: nextMarketOverview.marketValue,
              },
            },
            {
              codalCoverage: {
                requested: batchItems.length,
                scanned: batchCodalEvidence.filter((item) => item.status !== "skipped").length,
                skipped: batchCodalEvidence.filter((item) => item.status === "skipped").length,
              },
              codalBySymbol: batchCodalEvidence.map((item) => ({
                symbol: item.symbol,
                status: item.status,
                total: item.total,
                notices: item.letters.slice(0, noticeLimit).map((letter) => ({
                  tracingNo: letter.tracingNo,
                  title: letter.title.slice(0, 100),
                  sentAt: letter.sentAt,
                  publishedAt: letter.publishedAt,
                  letterCode: letter.letterCode,
                  url: letter.url,
                })),
              })),
            },
            ...(capturedAgahPages.length ? [{
              agahVisiblePageCollection: {
                pageCount: capturedAgahPages.length,
                coverage: { mode: "user_guided_visible_pages_only", completeAccountScan: false },
                completeAccountScan: false,
                portfolioAnalysis: agahPortfolioAnalysis,
                pageTitles: capturedAgahPages.slice(0, 12).map((page) => page.title),
              },
            }] : []),
            ...(batchOrderFlowSnapshots.length ? [{
              agahOrderFlow: batchOrderFlowSnapshots.map((item) => ({
                symbol: item.symbol,
                instrumentId: item.instrumentId,
                capturedAt: item.capturedAt,
                lastTrade: item.lastTrade,
                sideInference: item.sideInference,
                levels: item.levels.slice(0, 20),
                warnings: item.warnings,
              })),
              limitations: ["سمت سفارش‌ها تخمینی است؛ ناپدیدشدن سطح به معنی لغو یا اجرای قطعی نیست. زمان گوشی timestamp منبع نیست."],
            }] : []),
            ...(batchInstrumentIntelligence ? [{
              instrumentIntelligence: {
                status: batchInstrumentIntelligence.status,
                insCode: batchInstrumentIntelligence.insCode,
                identityStatus: batchInstrumentIntelligence.identityStatus,
                identity: batchInstrumentIntelligence.identity,
                identityChecks: batchInstrumentIntelligence.identityChecks,
                sourceStatus: batchInstrumentIntelligence.sourceStatus,
                quoteEvidence: batchInstrumentIntelligence.quoteEvidence ? {
                  quote: batchInstrumentIntelligence.quoteEvidence.quote,
                  orderBook: batchInstrumentIntelligence.quoteEvidence.orderBook,
                  history: batchInstrumentIntelligence.quoteEvidence.history.candles.slice(-15),
                  clientType: batchInstrumentIntelligence.quoteEvidence.clientType,
                } : null,
                announcements: batchInstrumentIntelligence.announcements.slice(0, noticeLimit),
                messages: batchInstrumentIntelligence.messages.slice(0, 5),
                notes: batchInstrumentIntelligence.notes,
                tradeSignalsAllowed: false,
              },
            }] : []),
          ],
          codalReports: batchCodalEvidence.map((item) => {
            const globalIndex = nextCodalEvidence.findIndex((candidate) => candidate.symbol === item.symbol);
            return {
              symbol: item.symbol,
              status: item.status,
              totalNotices: item.total,
              notices: item.letters.slice(0, noticeLimit).map((letter) => ({
                tracingNo: letter.tracingNo,
                title: letter.title.slice(0, 100),
                sentAt: letter.sentAt,
                publishedAt: letter.publishedAt,
                letterCode: letter.letterCode,
                url: letter.url,
                hasAttachment: letter.hasAttachment,
                hasHtml: letter.hasHtml,
              })),
              latestReportDetails: globalIndex < 6 ? item.details.slice(0, 1).map((detail) => ({
                tracingNo: detail.letter.tracingNo,
                reportTitle: detail.reportTitle,
                periodMonths: detail.periodMonths,
                periodEnd: detail.periodEnd,
                audited: detail.audited,
                unitNote: detail.unitNote,
                tables: detail.tables.slice(0, 2).map((table) => ({
                  title: table.title,
                  rows: table.rows.slice(0, 4).map((row) => row.slice(0, 120)),
                })),
                text: detail.text?.slice(0, 250) ?? null,
                truncated: detail.truncated,
                status: detail.status,
              })) : [],
              detailNotIncludedInOfflineContext: globalIndex >= 6 && item.details.length > 0,
              detailError: item.detailError,
            };
          }),
          limitations: [
            ...batchBase.limitations,
            `MarketOverall: ${nextMarketOverview.status}; تازگی داده: ${nextMarketOverview.freshness}.`,
            ...batchCodalEvidence.filter((item) => item.status !== "ok" || item.detailError).map((item) =>
              `کدال ${item.symbol}: ${item.status}${item.error ? " · " + item.error : ""}${item.detailError ? " · جزئیات: " + item.detailError : ""}`
            ),
            ...(capturedAgahPages.length ? [
              `آگاه: فقط ${capturedAgahPages.length} صفحه قابل مشاهده ثبت شده؛ پوشش کامل حساب تأیید نشده است.`,
              ...agahPortfolioAnalysis.warnings,
            ] : ["صفحه‌ای از آگاه ثبت نشده؛ تحلیل پرتفوی شخصی‌سازی‌شده در این گروه موجود نیست."]),
            ...(batchOrderFlowSnapshots.length ? ["عمق بازار آگاه فقط از snapshotهای قابل مشاهده و زمان دریافت گوشی است؛ طبقه‌بندی سمت سفارش‌ها تخمینی و ناپدیدشدن سطح غیرقطعی است."] : ["برای نمادهای این گروه snapshot عمق بازار آگاه موجود نیست."]),
            ...(batchInstrumentIntelligence ? batchInstrumentIntelligence.notes : capturedInstrumentIntelligence
              ? ["پرونده InsCode مربوط به نماد دیگری است و به این گروه اعمال نشد."]
              : ["پرونده اختصاصی InsCode هنوز دریافت نشده است."]),
            "استنتاج آفلاین به گروه‌های حداکثر سه نمادی تقسیم شده است؛ شکست یک گروه باعث ساخت پاسخ ساختگی یا توقف گروه‌های دیگر نمی‌شود.",
          ],
        };
      };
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
      let aiBatchCount = 0;
      let aiBatchFailures = 0;
      if (currentModelStatus.loaded) {
        const aiBatches = chunkUnifiedWatchlistItems(nextItems);
        aiBatchCount = aiBatches.length;
        const answerParts: string[] = [];
        const batchErrors: string[] = [];
        setOfflineAnswer("");
        for (let batchIndex = 0; batchIndex < aiBatches.length; batchIndex += 1) {
          if (!mountedRef.current) break;
          const batchNumber = batchIndex + 1;
          const batchItems = aiBatches[batchIndex];
          const evidence = buildBatchEvidence(batchItems, batchNumber, aiBatchCount);
          const batchSymbols = batchItems.map((item) => item.symbol).join("، ");
          setAnalysisStatus(`تحلیل آفلاین گروه ${batchNumber} از ${aiBatchCount}: ${batchSymbols}`);
          let streamedText = "";
          try {
            const answer = await askOfflineAssistant(
              `فقط این گروه از نمادها را بررسی کن: ${batchSymbols}. برای هر نماد کیفیت و تازگی داده، تطبیق هویت، اولویت پژوهشی، آمادگی بررسی، دلایل موافق و مخالف، شواهد کدال و InsCode در صورت وجود و اثر اطلاعات پرتفوی آگاه را خلاصه کن. فیلدهای evidenceFreshness و researchAndReadiness گیت قطعی‌اند؛ هیچ مانع آمادگی را دور نزن. محدودیت‌های مشترک را یک‌بار بگو. امتیاز اولویت پژوهشی را احتمال سود یا سیگنال خرید/فروش تلقی نکن. داده ناموجود را حدس نزن. اگر داده آگاه موجود نیست، صریحاً اعلام کن. هیچ سفارش خودکاری پیشنهاد یا اجرا نکن.`,
              evidence,
              (token) => { streamedText += token; },
            );
            const finalText = answer.trim() || streamedText.trim();
            if (!finalText) {
              aiBatchFailures += 1;
              const diagnostics = getOfflineInferenceDiagnostics();
              batchErrors.push(`گروه ${batchNumber} (${batchSymbols}) پاسخ متنی تولید نکرد؛ وضعیت استنتاج: ${diagnostics.status}.`);
            } else {
              answerParts.push(`گروه ${batchNumber}/${aiBatchCount} · ${batchSymbols}\n${finalText}`);
            }
          } catch (error) {
            aiBatchFailures += 1;
            const message = error instanceof Error ? error.message : "خطای نامشخص در استنتاج آفلاین.";
            batchErrors.push(`گروه ${batchNumber} (${batchSymbols}) ناموفق بود: ${message}`);
          }
          if (mountedRef.current) {
            setOfflineAnswer([...answerParts, ...batchErrors].join("\n\n"));
          }
        }
        if (mountedRef.current) {
          setOfflineAnswer([...answerParts, ...batchErrors].join("\n\n") || "هیچ گروهی پاسخ متنی تولید نکرد.");
          setAnalysisError(aiBatchFailures
            ? `${aiBatchFailures} گروه از ${aiBatchCount} گروه پاسخ معتبر تولید نکردند؛ گزارش محاسباتی همه نمادها حفظ شده است.`
            : "");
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
            : aiBatchFailures > 0
              ? `تحلیل محاسباتی تکمیل شد؛ تفسیر آفلاین ${aiBatchCount - aiBatchFailures} از ${aiBatchCount} گروه موفق بود.`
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
  const agahContextKey = agahPages.map((page) => page.url + ":" + page.capturedAt).join("|");
  const orderFlowContextKey = orderFlowSnapshots.map((item) => item.id).join("|");
  const instrumentContextKey = instrumentIntelligence
    ? instrumentIntelligence.insCode + ":" + instrumentIntelligence.receivedAt + ":" + instrumentIntelligence.status
    : "";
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
  }, [runAnalysis, watchlistKey, agahContextKey, instrumentContextKey, orderFlowContextKey]);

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

      <View style={styles.sourcePanel}>
        <Text style={styles.sourceTitle}>منابع خودکار بازار و کدال</Text>
        <Text style={styles.meta}>
          MarketOverall: {marketOverview?.status ?? "در انتظار"} · شاخص کل: {marketOverview?.indexLastValue?.toLocaleString("fa-IR") ?? "ناموجود"} · تغییر: {marketOverview?.indexChange?.toLocaleString("fa-IR") ?? "ناموجود"} · هم‌وزن: {marketOverview?.equalWeightIndexLastValue?.toLocaleString("fa-IR") ?? "ناموجود"}
        </Text>
        <Text style={styles.warning}>
          زمان دریافت: {marketOverview?.receivedAt ?? "ناموجود"} · تازگی timestamp منبع: نامشخص؛ زمان گوشی جای زمان منبع نیست.
        </Text>
        <Text style={styles.sourceTitle}>پوشش کدال واچ‌لیست</Text>
        <Text style={styles.meta}>
          {codalEvidence.filter((item) => item.status !== "skipped").length} از {watchlist.length} نماد بررسی شدند · {codalEvidence.reduce((sum, item) => sum + item.total, 0).toLocaleString("fa-IR")} اطلاعیه
        </Text>
        {codalEvidence.map((item) => (
          <View key={item.symbol} style={styles.sourceRow}>
            <Text style={styles.sourceSymbol}>{item.symbol}</Text>
            <Text style={styles.meta}>{item.status} · {item.total} اطلاعیه{item.error ? ` · ${item.error}` : ""}</Text>
            {item.letters.slice(0, 2).map((letter) => (
              <Text key={letter.tracingNo} style={styles.detail}>• {letter.sentAt} · {letter.title}</Text>
            ))}
            {item.details.slice(0, 1).map((detail) => (
              <View key={detail.letter.tracingNo} style={styles.sourceDetail}>
                <Text style={styles.detail}>آخرین گزارش: {detail.reportTitle || detail.letter.title} · دوره {detail.periodMonths ?? "نامشخص"} ماه · واحد {detail.unitNote || "نامشخص"}</Text>
                {detail.tables.slice(0, 2).map((table, index) => (
                  <Text key={index} style={styles.meta}>{table.title}: {table.rows.slice(0, 3).join(" | ")}</Text>
                ))}
                {detail.text ? <Text style={styles.meta}>{detail.text.slice(0, 700)}</Text> : null}
              </View>
            ))}
            {item.detailError ? <Text style={styles.warning}>جزئیات گزارش: {item.detailError}</Text> : null}
          </View>
        ))}
        <Text style={styles.warning}>دریافت خودکار کدال فعلاً فراداده اطلاعیه‌ها را پوشش می‌دهد؛ متن و جدول کامل گزارش‌ها در مرحله خواندن جزئیات استخراج می‌شوند.</Text>
      </View>

      {items.map((item) => {
        const row = snapshot?.rows.filter((candidate) =>
          (candidate.normalizedSymbol || normalizeTickerSymbol(candidate.symbol)) === normalizeTickerSymbol(item.symbol)
        );
        const quote = row?.length === 1 ? row[0] : null;
        const quality = assessWatchlistSymbolQuality(quote, row?.length ?? 0);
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
              حجم: {quote?.volume?.toLocaleString("fa-IR") ?? "—"} · ارزش: {quote?.turnover?.toLocaleString("fa-IR") ?? "—"} · اطمینان: {item.confidence} · پوشش موتور رتبه‌بندی: {item.evidenceCoveragePct}٪
            </Text>
            <Text style={styles.warning}>
              تازگی شواهد: {quality.freshness.state} · آمادگی بررسی: {quality.readiness.state}
            </Text>
            {quality.readiness.blockers.map((blocker, index) => (
              <Text key={index} style={styles.meta}>• {blocker}</Text>
            ))}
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
  sourcePanel: { backgroundColor: "#1d1b16", borderColor: "#5b4e2d", borderWidth: 1, borderRadius: 12, padding: 11, gap: 8 },
  sourceTitle: { color: "#f1d88b", fontSize: 13, fontWeight: "800", textAlign: "right" },
  sourceRow: { borderTopWidth: 1, borderTopColor: "#39352a", paddingTop: 7, gap: 4 },
  sourceDetail: { backgroundColor: "#26231c", borderRadius: 8, padding: 8, gap: 5 },
  sourceSymbol: { color: "#f4f0e6", fontSize: 13, fontWeight: "800", textAlign: "right" },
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
