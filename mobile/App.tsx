import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AgahBrowser from "./AgahBrowser";
import PublicMarketSourcesBrowser from "./PublicMarketSourcesBrowser";
import { prepareAgahPagesForAnalysis, type AgahPageSnapshot } from "./agah-data";
import { appendOrderFlowSnapshot, parseAgahOrderFlowSnapshot, type OrderFlowSnapshot } from "./order-flow";
import { analyzeAgahPortfolio } from "./agah-portfolio";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { addWatchlistSymbol, normalizeWatchlistSymbol, removeWatchlistSymbol } from "./watchlist";
import { buildWatchlistInsights } from "./watchlist-insights";
import { matchMarketSymbols, normalizeMarketWatchRows, normalizeTickerSymbol } from "./marketwatch";
import { fetchMarketSnapshot } from "./market-data-pipeline";
import { calculateSymbolChange } from "./symbol-detail";
import { filterMarketAttention, rankMarketAttention } from "./market-radar";
import { buildOpportunityResearch, buildOpportunityResearchReport } from "./opportunity-engine";
import UnifiedWatchlistIntelligence from "./UnifiedWatchlistIntelligence";
import { configureMarketNotificationChannels } from "./market-notifications";
import { appendUniqueObservation, deduplicateObservationHistory, assessSymbolMonitor, buildSymbolObservation, buildSymbolMonitorReport, MONITOR_INTERVAL_MS, MONITOR_HISTORY_LIMIT, FMLI_SYMBOL, type SymbolObservation } from "./fmli-monitor";
import { OFFLINE_MODEL, askOfflineAssistant, downloadOfflineModel, getOfflineModelStatus, loadOfflineModel, unloadOfflineModel, type OfflineModelStatus } from "./offline-model";
import type { AssistantEvidence } from "./ai-assistant-prompt";
import { codalClient, type CodalLetterDetail, type CodalSearchResult } from "./codal-client";
import { tsetmcClient, type TsetmcEvidence } from "./tsetmc-client";
import InstrumentIntelligencePanel from "./InstrumentIntelligencePanel";
import type { InstrumentIntelligence } from "./instrument-intelligence";
import { BUILD_INFO } from "./build-info.generated";
import { formatVersionReport, runVersionSelfChecks, type VersionCheckResult } from "./version-report";
import { assessIranMarketSession } from "./market-session";
import { assessSnapshotRecency, buildIdentityCandidates, classifyMarketWatchInstrument, compareTseMarketWatch, summarizeSamplingTimestampEvidence, verifyInstrumentIdentity } from "./data-integrity";
import {
  ActivityIndicator,
  AppState,
  Dimensions,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

const APP_VERSION = "0.8.3";

type SymbolAttentionRowProps = {
  item: ReturnType<typeof rankMarketAttention>[number];
  onSelect: (row: ReturnType<typeof normalizeMarketWatchRows>[number]) => void;
};

const SymbolAttentionRow = React.memo(function SymbolAttentionRow({ item, onSelect }: SymbolAttentionRowProps) {
  const { row, score, rank, dailyChangePct, reasons } = item;
  return (
    <TouchableOpacity accessibilityRole="button" onPress={() => onSelect(row)} style={styles.symbolListRow}>
      <View style={styles.symbolListPriceBlock}>
        <Text style={styles.symbolListPrice}>{formatMarketNumber(row.last ?? row.close)}</Text>
        <Text style={styles.watchlistMeta}>{row.last !== null ? "آخرین" : "پایانی"}</Text>
        <Text style={styles.radarScore}>{score === null ? "رتبه نامشخص" : `توجه ${formatMarketNumber(score)}٪ · رتبه ${rank}`}</Text>
        {dailyChangePct !== null ? <Text style={styles.watchlistMeta}>تغییر روزانه: {formatMarketNumber(dailyChangePct)}٪</Text> : null}
      </View>
      <View style={styles.symbolListNameBlock}>
        <Text style={styles.watchlistSymbol}>{row.symbol}</Text>
        <Text style={styles.detail} numberOfLines={1}>{row.description || "شرح ناموجود"}</Text>
        <Text style={styles.watchlistMeta}>تازگی: نامشخص</Text>
        <Text style={styles.watchlistMeta} numberOfLines={1}>{reasons[0]}</Text>
      </View>
    </TouchableOpacity>
  );
});


type AppTab = "dashboard" | "radar" | "watchlist" | "symbols" | "diagnostics" | "version" | "agah" | "sources";

type AiPerformanceEvent = {
  id: string;
  at: string;
  type: "model_load" | "inference" | "warning";
  status: "started" | "success" | "error" | "timeout";
  durationMs?: number;
  firstTokenMs?: number;
  tokenCount?: number;
  tokensPerSecond?: number;
  questionLength?: number;
  error?: string;
};

const AI_PERFORMANCE_STORAGE_KEY = "sadi.trader.ai.performance.v1";
const MONITOR_HISTORY_STORAGE_KEY = "sadi.trader.ai.symbol-monitor-history.v2";
const LEGACY_FMLI_HISTORY_STORAGE_KEY = "sadi.trader.ai.fmli-history.v1";

const TabNavigation = React.memo(function TabNavigation(props: {
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
  onResetSelectedSymbol: (value: null) => void;
}) {
  const { activeTab, onSelect, onResetSelectedSymbol } = props;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const selectTab = (tab: AppTab) => {
    if (tab === "symbols") onResetSelectedSymbol(null);
    onSelect(tab);
    setDrawerOpen(false);
  };
  const primaryTabs: Array<{ id: AppTab; label: string }> = [
    { id: "dashboard", label: "داشبورد" },
    { id: "radar", label: "رادار AI" },
    { id: "agah", label: "آگاه" },
    { id: "watchlist", label: "واچ‌لیست" },
  ];
  const secondaryTabs: Array<{ id: AppTab; label: string; description: string }> = [
    { id: "symbols", label: "نمادها", description: "فهرست و جست‌وجوی نمادهای بازار" },
    { id: "diagnostics", label: "عیب‌یابی", description: "آزمایش اتصال و گزارش‌های فنی" },
    { id: "version", label: "نسخه و به‌روزرسانی", description: "اطلاعات ساخت و کنترل نسخه" },
    { id: "sources", label: "منابع بازار", description: "نمایش داخلی TSETMC و کدال" },
  ];
  return (
    <>
      <View style={styles.tabs}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="باز کردن سایر بخش‌ها"
          accessibilityState={{ expanded: drawerOpen }}
          onPress={() => setDrawerOpen(true)}
          style={[styles.moreTabButton, secondaryTabs.some((tab) => tab.id === activeTab) && styles.activeTab]}
        >
          <Text style={[styles.tabText, secondaryTabs.some((tab) => tab.id === activeTab) && styles.activeTabText]}>☰ بیشتر</Text>
        </TouchableOpacity>
        {primaryTabs.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            accessibilityRole="button"
            accessibilityState={{ selected: activeTab === tab.id }}
            onPress={() => selectTab(tab.id)}
            style={[styles.tab, activeTab === tab.id && styles.activeTab]}
          >
            <Text numberOfLines={1} style={[styles.tabText, activeTab === tab.id && styles.activeTabText]}>{tab.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Modal visible={drawerOpen} transparent animationType="fade" onRequestClose={() => setDrawerOpen(false)}>
        <View style={styles.drawerRoot}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="بستن منوی بخش‌ها"
            activeOpacity={1}
            onPress={() => setDrawerOpen(false)}
            style={styles.drawerBackdrop}
          />
          <View style={styles.drawerPanel}>
            <View style={styles.drawerHeader}>
              <Text style={styles.drawerTitle}>بخش‌های برنامه</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => setDrawerOpen(false)} style={styles.drawerClose}>
                <Text style={styles.drawerCloseText}>✕</Text>
              </TouchableOpacity>
            </View>
            {secondaryTabs.map((tab) => (
              <TouchableOpacity
                key={tab.id}
                accessibilityRole="button"
                accessibilityState={{ selected: activeTab === tab.id }}
                onPress={() => selectTab(tab.id)}
                style={[styles.drawerItem, activeTab === tab.id && styles.drawerItemActive]}
              >
                <Text style={[styles.drawerItemTitle, activeTab === tab.id && styles.drawerItemTitleActive]}>{tab.label}</Text>
                <Text style={styles.drawerItemDescription}>{tab.description}</Text>
              </TouchableOpacity>
            ))}
            <Text style={styles.drawerFooter}>SADI TRADER AI</Text>
          </View>
        </View>
      </Modal>
    </>
  );
});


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
  valid_record_count?: number | null;
  source_timestamp?: string | null;
  quality_notes?: string[] | null;
  normalized_samples?: string[] | null;
  field_diagnostics?: string[] | null;
  symbol_keys?: string[] | null;
  symbol_match_diagnostics?: string[] | null;
  identity_diagnostics?: string[] | null;
  index_code?: string | null;
  date_check_status?: string | null;
  date_check_http_status?: number | null;
  date_check_records?: number | null;
  date_check_timestamp?: string | null;
  date_check_error?: string | null;
  live_index_status?: string | null;
  live_index_http_status?: number | null;
  live_index_records?: number | null;
  live_index_date?: string | null;
  live_index_time?: string | null;
  live_index_value?: number | null;
  live_index_error?: string | null;
  snapshot_recency_status?: string | null;
  snapshot_age_seconds?: number | null;
  comparison_rows?: unknown[];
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
  {
    source: "دیده‌بان کامل TSETMC (آزمایشی)",
    endpoint:
      "https://cdn.tsetmc.com/api/ClosingPrice/GetMarketWatch?market=0&industrialGroup=&paperTypes%5B0%5D=1&paperTypes%5B1%5D=2&paperTypes%5B2%5D=3&paperTypes%5B3%5D=4&paperTypes%5B4%5D=5&paperTypes%5B5%5D=6&paperTypes%5B6%5D=7&paperTypes%5B7%5D=8&paperTypes%5B8%5D=9&showTraded=false&withBestLimits=false&hEven=0&RefID=0",
  },
];

// Convert the TSE API's plain numbers and nested { value, state } objects
// into finite numbers without treating missing values as zero.
function numericValue(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input === "object" && !Array.isArray(input)) {
    return numericValue((input as Record<string, unknown>).value);
  }
  if (typeof input !== "string") return null;
  const normalized = input
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".");
  if (!normalized || normalized === "-" || normalized === "—") return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

const MARKET_NUMBER_FORMATTER = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });

function formatMarketNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "ناموجود";
  return MARKET_NUMBER_FORMATTER.format(value);
}

function inspectTemporalFields(rows: unknown[]): string[] {
  const values = new Map<string, string[]>();
  rows.slice(0, 20).forEach((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return;
    Object.entries(row as Record<string, unknown>).forEach(([key, value]) => {
      if (!/(date|time|even|timestamp|update|marketstatus)/i.test(key)) return;
      const list = values.get(key) ?? [];
      if (list.length < 5) list.push(String(value ?? "null"));
      values.set(key, list);
    });
  });
  return [...values.entries()].map(([key, samples]) => `${key}: ${samples.join(" | ")}`);
}

function analyzeTseRows(rows: unknown[]) {
  const normalized = rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const item = row as Record<string, unknown>;
    const name = String(item.instrumentName ?? item.companyNamePersian ?? "").trim();
    const last = numericValue(item.lastPrice);
    const close = numericValue(item.closingPrice);
    const volume = numericValue(item.tradeVolume);
    const value = numericValue(item.tradeValue);
    const count = numericValue(item.tradeCount);
    return { name, last, close, volume, value, count };
  });
  const valid = normalized.filter(
    (item) => item !== null && item.name.length > 0 && (item.last !== null || item.close !== null),
  );
  const samples = valid.slice(0, 3).map((item) =>
    `${item!.name} | آخرین: ${item!.last ?? "ناموجود"} | پایانی: ${item!.close ?? "ناموجود"} | حجم: ${item!.volume ?? "ناموجود"} | ارزش: ${item!.value ?? "ناموجود"} | معاملات: ${item!.count ?? "ناموجود"}`,
  );
  const notes = [
    `از ${rows.length} رکورد، ${valid.length} رکورد نام نماد و حداقل یک قیمت عددی دارند.`,
    "این پاسخ تاریخ/زمان معامله را در فیلدهای بررسی‌شده نشان نمی‌دهد؛ تازگی داده تأیید نشده است.",
    "قیمت‌های تو در تو به مقدار عددی تبدیل شده‌اند؛ وضعیت اصلی فیلدها برای بررسی خام در نمونه JSON حفظ می‌شود.",
  ];
  const symbolKeys = normalized.filter((item) => item !== null && item.name.length > 0).map((item) => item!.name);
  return { validCount: valid.length, notes, samples, timestamp: null as string | null, symbolKeys };
}

function inspectMarketWatchFields(rows: unknown[]): string[] {
  const candidateFields = [
    "zTotTran", "qTotTran5J", "qTotCap", "ztt", "qtj", "qtc", "vc", "yVal",
    "pDrCotVal", "pClosing", "pf", "py", "pmn", "pmx", "pcl", "pdv", "pmo",
  ];
  const diagnostics = candidateFields.map((key) => {
    let positive = 0;
    let zero = 0;
    let missing = 0;
    let nonNumeric = 0;
    const samples: string[] = [];
    rows.forEach((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        missing += 1;
        return;
      }
      const raw = (row as Record<string, unknown>)[key];
      if (raw === null || raw === undefined || raw === "") {
        missing += 1;
        return;
      }
      const value = numericValue(raw);
      if (value === null) {
        nonNumeric += 1;
        return;
      }
      if (value > 0) positive += 1;
      else if (value === 0) zero += 1;
      if (samples.length < 3) samples.push(String(raw));
    });
    return `${key}: مثبت=${positive} | صفر=${zero} | خالی=${missing} | غیرعددی=${nonNumeric} | نمونه=${samples.join("، ") || "ندارد"}`;
  });
  const identityRows = rows.filter((row) => row && typeof row === "object" && !Array.isArray(row)) as Record<string, unknown>[];
  const instrumentCodeCount = identityRows.filter((row) => String(row.insCode ?? row.inscode ?? "").trim()).length;
  const instrumentIdCount = identityRows.filter((row) => String(row.insID ?? row.instrumentID ?? row.instrumentId ?? "").trim()).length;
  const companyIsinCount = identityRows.filter((row) => String(row.cIsin ?? "").trim()).length;
  const eventTimeCount = identityRows.filter((row) => String(row.dEven ?? "").trim() && String(row.hEven ?? "").trim()).length;
  const orderBookKeys = [...new Set(identityRows.flatMap((row) =>
    Object.keys(row).filter((key) => /(best.?limit|bid|ask|buy|sell|order|dem|meof)/i.test(key)),
  ))].sort();
  return [
    ...inspectTemporalFields(rows),
    `شناسه‌های خام: insCode=${instrumentCodeCount}، شناسه ابزار insID/instrumentID=${instrumentIdCount}، cIsin شرکت=${companyIsinCount}، ردیف دارای dEven+hEven=${eventTimeCount}.`,
    `کلیدهای احتمالی دفتر سفارش (صرفاً نام فیلد، بدون تأیید معنا): ${orderBookKeys.join("، ") || "در payload مشاهده نشد"}.`,
    "زمان dEven/hEven فقط candidate_unverified است و به‌تنهایی تازگی معتبر را اثبات نمی‌کند.",
    "شمارش زیر فقط مشاهده خام فیلدهاست؛ معنای حجم/ارزش/تعداد معامله هنوز مستقل تأیید نشده است.",
    ...diagnostics,
  ];
}

function analyzeMarketWatchRows(rows: unknown[]) {
  const inspected = normalizeMarketWatchRows(rows).map((item) => ({
    ...item,
    category: classifyMarketWatchInstrument(item.description, item.isin),
  }));
  const named = inspected.filter((item) => item.symbol.length > 0);
  const withCurrentPrice = named.filter((item) => item.hasCurrentPrice);
  const withAnyPrice = named.filter((item) => item.hasAnyPrice);
  const withPositiveActivity = named.filter((item) => item.hasPositiveActivity);
  const priceWithoutActivity = named.filter((item) => item.hasAnyPrice && !item.hasPositiveActivity);
  const activityUnknown = named.filter((item) => item.activityStatus === "unknown");
  const categories = new Map<string, typeof named>();
  named.forEach((item) => {
    const group = categories.get(item.category) ?? [];
    group.push(item);
    categories.set(item.category, group);
  });
  const categoryNotes = [...categories.entries()].map(([category, items]) =>
    `${category}: ${items.length} ردیف؛ نمونه: ${items.slice(0, 2).map((item) => item.symbol).join("، ") || "ندارد"}`,
  );
  const isinClassified = named.filter((item) => /^(IRO[15]|IRT1|IRO9|IRS4|IROF|IRB3TR)/i.test(item.isin ?? "")).length;
  const dEvenValues = [...new Set(rows
    .filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row))
    .map((row) => String(row.dEven ?? "").replace(/\D/g, ""))
    .filter((value) => /^\d{8}$/.test(value)))];

  const notes = [
    `از ${rows.length} ردیف، ${named.length} ردیف دارای نماد قابل‌خواندن در فیلد lva هستند.`,
    `طبقه‌بندی: ${categoryNotes.join("؛ ") || "دسته‌ای شناسایی نشد"}. تعداد ${isinClassified} ردیف دارای پیشوند ISIN قابل‌شناسایی‌اند؛ بقیه فقط بر اساس متن شرح ابزار (lvc) به‌صورت مقدماتی دسته‌بندی شده‌اند. گروه «سایر/نامشخص» هرگز سهام عادی فرض نمی‌شود.`,
    `${withCurrentPrice.length} ردیف نماد دارای آخرین قیمت یا پایانی مثبت هستند؛ اولویت با pdv و pcl است و pDrCotVal/pClosing فقط جایگزین پشتیبان‌اند.`,
    `${withAnyPrice.length} ردیف دارای حداقل یک قیمت مثبت از آخرین، پایانی، اولین، روز قبل، کمینه یا بیشینه هستند؛ قیمت مرجع به‌جای آخرین معامله نمایش داده نمی‌شود.`,
    `${withPositiveActivity.length} ردیف دارای فعالیت مثبت بر اساس نگاشت نامزد ztt/qtj/qtc هستند؛ این شاخص هنوز از منبع رسمی مستقل تأیید نشده است.`,
    `${priceWithoutActivity.length} ردیف قیمت دارند اما فیلدهای فعالیت نامزد آن‌ها مثبت نیست؛ ${activityUnknown.length} ردیف نیز وضعیت فعالیت نامشخص دارند. وجود قیمت مرجع به‌تنهایی به معنی معامله امروز نیست.`,
    "نگاشت فشرده: pdv=آخرین قیمت، pcl=پایانی، pf=اولین، py=روز قبل، ztt=تعداد معامله، qtj=حجم، qtc=ارزش؛ نگاشت جامعه‌محور است و در این نسخه به‌عنوان فرضیه مستندشده نمایش داده می‌شود.",
    "مقادیر خام و منبع هر فیلد انتخاب‌شده در نمونه‌ها حفظ می‌شوند؛ pmo و pmd عمداً به‌عنوان بهترین خرید/فروش تفسیر نمی‌شوند.",
    dEvenValues.length
      ? `مقادیر معتبر تاریخ dEven در پاسخ: ${dEvenValues.slice(0, 5).join(", ")}؛ تازگی snapshot هنوز اعتبارسنجی نشده است.`
      : "در رکوردهای این پاسخ، dEven تاریخ معتبر YYYYMMDD ارائه نکرده است؛ hEven فقط فیلد زمانی خام است و به‌تنهایی timestamp کامل نیست.",
    "این endpoint آزمایشی است؛ شمارش رکوردها به معنی کامل‌بودن بازار یا قابل‌معامله‌بودن همه نمادها نیست.",
  ];

  const samples = (withCurrentPrice.length ? withCurrentPrice : named).slice(0, 8).map((item) =>
    `${item.category} | ${item.symbol} | آخرین: ${item.last ?? "ناموجود"} [${item.lastSource}] | پایانی: ${item.close ?? "ناموجود"} [${item.closeSource}] | اولین: ${item.first ?? "ناموجود"} | دیروز: ${item.yesterday ?? "ناموجود"} | تعداد: ${item.tradeCount ?? "ناموجود"} | حجم: ${item.volume ?? "ناموجود"} | ارزش: ${item.turnover ?? "ناموجود"} | فعالیت: ${item.activityStatus}`,
  );
  return {
    validCount: withCurrentPrice.length,
    notes,
    samples,
    timestamp: null as string | null,
    symbolKeys: named.map((item) => item.symbol),
  };
}
function analyzeIndexRows(rows: unknown[]) {
  const valid: Array<{ name: string; value: number | null; change: number | null; date: string | null; time: string | null }> = [];
  let missingDate = 0;
  rows.forEach((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return;
    const item = row as Record<string, unknown>;
    const rawDate = String(item.dEven ?? "").replace(/\D/g, "");
    const dateOk = /^\d{8}$/.test(rawDate) && Number(rawDate.slice(4, 6)) >= 1 && Number(rawDate.slice(4, 6)) <= 12 && Number(rawDate.slice(6, 8)) >= 1 && Number(rawDate.slice(6, 8)) <= 31;
    const rawTime = String(item.hEven ?? "").replace(/\D/g, "").padStart(6, "0");
    const timeOk = /^\d{6}$/.test(rawTime) && Number(rawTime.slice(0, 2)) <= 23 && Number(rawTime.slice(2, 4)) <= 59 && Number(rawTime.slice(4, 6)) <= 59;
    if (!dateOk) missingDate += 1;
    valid.push({
      name: String(item.lVal30 ?? item.insCode ?? "شاخص"),
      value: numericValue(item.xDrNivJIdx004),
      change: numericValue(item.xVarIdxJRfV),
      date: dateOk ? `${rawDate.slice(0, 4)}/${rawDate.slice(4, 6)}/${rawDate.slice(6, 8)}` : null,
      time: timeOk ? `${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}:${rawTime.slice(4, 6)}` : null,
    });
  });
  const samples = valid.slice(0, 7).map((item) =>
    `${item.name} | مقدار: ${item.value ?? "ناموجود"} | تغییر: ${item.change ?? "ناموجود"}٪ | تاریخ: ${item.date ?? "ناموجود"} | ساعت: ${item.time ?? "ناموجود"}`,
  );
  const notes = [
    `${valid.length} ردیف شاخص بررسی شد؛ این منبع، فهرست شاخص‌هاست و جایگزین فهرست نمادها نیست.`,
    missingDate > 0 ? `برای ${missingDate} ردیف، تاریخ dEven ناموجود یا نامعتبر است؛ در گزارش ارسالی مقدار صفر دیده شد.` : "فیلد تاریخ از نظر قالب قابل خواندن است؛ زنده‌بودن آن هنوز اثبات نشده است.",
    "فیلد last به‌تنهایی به‌عنوان نشانگر تازگی تفسیر نشده است؛ معنای آن بدون مستندات قطعی فرض نمی‌شود.",
  ];
  return {
    validCount: valid.filter((item) => item.value !== null).length,
    notes,
    samples,
    timestamp: valid.find((item) => item.date)?.date ?? null,
  };
}

async function probeIndexHistory(indexCode: string): Promise<{
  status: string;
  httpStatus: number | null;
  recordCount: number;
  sourceDate: string | null;
  error: string | null;
}> {
  const endpoint = `https://cdn.tsetmc.com/api/Index/GetIndexB2History/${encodeURIComponent(indexCode)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": "Mozilla/5.0",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      return { status: "http_error", httpStatus: response.status, recordCount: 0, sourceDate: null, error: `HTTP ${response.status}` };
    }
    const body = await response.text();
    if (!body.trim()) {
      return { status: "empty", httpStatus: response.status, recordCount: 0, sourceDate: null, error: "پاسخ تاریخچه خالی است" };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return { status: "invalid_payload", httpStatus: response.status, recordCount: 0, sourceDate: null, error: "پاسخ تاریخچه JSON معتبر نیست" };
    }
    const objectPayload =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : null;
    const historyRows = Array.isArray(payload)
      ? payload
      : objectPayload && Array.isArray(objectPayload.indexB2)
        ? objectPayload.indexB2
        : objectPayload
          ? Object.values(objectPayload).find(Array.isArray) ?? []
          : [];
    const dates = historyRows
      .map((row) => {
        if (!row || typeof row !== "object" || Array.isArray(row)) return null;
        const raw = String((row as Record<string, unknown>).dEven ?? "").replace(/\D/g, "");
        return /^\d{8}$/.test(raw) ? raw : null;
      })
      .filter((date): date is string => date !== null)
      .sort((a, b) => b.localeCompare(a));
    const sourceDate = dates[0]
      ? `${dates[0].slice(0, 4)}/${dates[0].slice(4, 6)}/${dates[0].slice(6, 8)}`
      : null;
    return {
      status: sourceDate ? "date_found" : "date_missing",
      httpStatus: response.status,
      recordCount: historyRows.length,
      sourceDate,
      error: sourceDate ? null : "در پاسخ تاریخچه، تاریخ معتبر dEven پیدا نشد",
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "مهلت پاسخ تاریخچه تمام شد"
        : error instanceof Error
          ? error.message
          : "خطای ناشناخته در دریافت تاریخچه";
    return { status: "unavailable", httpStatus: null, recordCount: 0, sourceDate: null, error: message };
  } finally {
    clearTimeout(timer);
  }
}


async function probeIndexLastDay(
  indexCode: string,
  referenceTime: string | null,
  referenceValue: number | null,
): Promise<{
  status: string;
  httpStatus: number | null;
  recordCount: number;
  sourceDate: string | null;
  sourceTime: string | null;
  indexValue: number | null;
  error: string | null;
}> {
  const endpoint = `https://cdn.tsetmc.com/api/Index/GetIndexB1LastDay/${encodeURIComponent(indexCode)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": "Mozilla/5.0",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      return { status: "http_error", httpStatus: response.status, recordCount: 0, sourceDate: null, sourceTime: null, indexValue: null, error: `HTTP ${response.status}` };
    }
    const body = await response.text();
    if (!body.trim()) {
      return { status: "empty", httpStatus: response.status, recordCount: 0, sourceDate: null, sourceTime: null, indexValue: null, error: "پاسخ شاخص روز خالی است" };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return { status: "invalid_payload", httpStatus: response.status, recordCount: 0, sourceDate: null, sourceTime: null, indexValue: null, error: "پاسخ شاخص روز JSON معتبر نیست" };
    }
    const objectPayload =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? (payload as Record<string, unknown>)
        : null;
    const rows = Array.isArray(payload)
      ? payload
      : objectPayload && Array.isArray(objectPayload.indexB1)
        ? objectPayload.indexB1
        : objectPayload
          ? Object.values(objectPayload).find(Array.isArray) ?? []
          : [];
    const datedRows = rows
      .filter((row) => row && typeof row === "object" && !Array.isArray(row))
      .map((row) => {
        const item = row as Record<string, unknown>;
        const date = String(item.dEven ?? "").replace(/\D/g, "");
        const time = String(item.hEven ?? "").replace(/\D/g, "").padStart(6, "0");
        const validDate = /^\d{8}$/.test(date) &&
          Number(date.slice(4, 6)) >= 1 && Number(date.slice(4, 6)) <= 12 &&
          Number(date.slice(6, 8)) >= 1 && Number(date.slice(6, 8)) <= 31;
        const validTime = /^\d{6}$/.test(time) &&
          Number(time.slice(0, 2)) <= 23 &&
          Number(time.slice(2, 4)) <= 59 &&
          Number(time.slice(4, 6)) <= 59;
        return { item, date, time, validDate, validTime };
      })
      .filter((entry) => entry.validDate && entry.validTime)
      .sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));
    const latest = datedRows[0];
    if (!latest) {
      return { status: "date_missing", httpStatus: response.status, recordCount: rows.length, sourceDate: null, sourceTime: null, indexValue: null, error: "هیچ رکوردی با تاریخ و ساعت معتبر در پاسخ شاخص روز پیدا نشد" };
    }
    const indexValue = numericValue(latest.item.xDrNivJIdx004);
    const timeNumber = Number(latest.time);
    const referenceTimeNumber = referenceTime ? Number(referenceTime.replace(/\D/g, "").padStart(6, "0")) : NaN;
    const toSeconds = (hhmmss: number) => Math.floor(hhmmss / 10000) * 3600 + Math.floor((hhmmss % 10000) / 100) * 60 + (hhmmss % 100);
    const hasReference = Number.isFinite(referenceTimeNumber) && referenceValue !== null && indexValue !== null;
    const timeLagSeconds = hasReference ? toSeconds(referenceTimeNumber) - toSeconds(timeNumber) : null;
    const valueTolerance = referenceValue === null ? null : Math.max(1, Math.abs(referenceValue) * 0.0005);
    const valueDifference = referenceValue === null || indexValue === null ? null : Math.abs(referenceValue - indexValue);
    const timeMatches = hasReference && timeLagSeconds !== null && Math.abs(timeLagSeconds) <= 300;
    const valueMatches = hasReference && valueDifference !== null && valueTolerance !== null && valueDifference <= valueTolerance;
    const verified = timeMatches && valueMatches;
    let error: string | null = null;
    if (!hasReference) {
      error = "برای تأیید تازگی، مقدار و ساعت شاخص مرجع از فهرست شاخص‌ها در دسترس نبود";
    } else if (!timeMatches) {
      error = `رکورد روزانه از شاخص مرجع عقب‌تر است (اختلاف زمانی: ${timeLagSeconds} ثانیه)`;
    } else if (!valueMatches) {
      error = `مقدار شاخص روزانه با فهرست شاخص‌ها تطبیق ندارد (اختلاف: ${valueDifference})`;
    }
    return {
      status: verified ? "matched" : "stale_or_mismatched",
      httpStatus: response.status,
      recordCount: rows.length,
      sourceDate: `${latest.date.slice(0, 4)}/${latest.date.slice(4, 6)}/${latest.date.slice(6, 8)}`,
      sourceTime: `${latest.time.slice(0, 2)}:${latest.time.slice(2, 4)}:${latest.time.slice(4, 6)}`,
      indexValue,
      error,
    };
  } catch (error) {
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "مهلت پاسخ شاخص روز تمام شد"
        : error instanceof Error
          ? error.message
          : "خطای ناشناخته در دریافت شاخص روز";
    return { status: "unavailable", httpStatus: null, recordCount: 0, sourceDate: null, sourceTime: null, indexValue: null, error: message };
  } finally {
    clearTimeout(timer);
  }
}

async function probeAuxiliaryTimeEndpoints(): Promise<string[]> {
  const endpoints: Array<{ name: string; url: string; headers: Record<string, string> }> = [
    {
      name: "TSETMC StaticData/GetTime (ساعت سرور؛ متن خام)",
      url: "https://cdn.tsetmc.com/api/StaticData/GetTime",
      headers: {
        Accept: "text/plain, application/json, */*",
        "User-Agent": "Mozilla/5.0",
      },
    },
    {
      name: "TSE TradingView/time (ساعت سرور؛ Unix خام)",
      url: "https://webgw.tse.ir/InstrumentProvider/api/v1/TradingView/time",
      headers: { Accept: "text/plain, application/json, */*" },
    },
    {
      name: "TSE PublicData/MarketDate (وضعیت/برنامه بازار)",
      url: "https://webgw.tse.ir/api/v1/PublicData/MarketDate/fa",
      headers: { Accept: "application/json, text/plain, */*" },
    },
  ];
  return Promise.all(endpoints.map(async (item) => {
    const startedAt = Date.now();
    const receivedAt = new Date().toISOString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(item.url, {
        method: "GET",
        headers: item.headers,
        signal: controller.signal,
      });
      const body = await response.text();
      const compactBody = body.trim().replace(/\s+/g, " ").slice(0, 1200) || "(empty)";
      return item.name + " | HTTP=" + response.status +
        " | ms=" + (Date.now() - startedAt) +
        " | receivedUTC=" + receivedAt +
        " | raw=" + compactBody;
    } catch (error) {
      const message = error instanceof Error && error.name === "AbortError"
        ? "timeout"
        : error instanceof Error ? error.message : "unknown error";
      return item.name + " | unavailable | ms=" + (Date.now() - startedAt) +
        " | receivedUTC=" + receivedAt + " | error=" + message;
    } finally {
      clearTimeout(timer);
    }
  }));
}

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
    const quality = item.endpoint.includes("MarketWatchCash")
      ? analyzeTseRows(rows)
      : item.endpoint.includes("GetMarketWatch")
        ? analyzeMarketWatchRows(rows)
        : analyzeIndexRows(rows);
    const sampleRows = rows.slice(0, 3);
    const firstRecord = sampleRows.find(
      (row) => row && typeof row === "object" && !Array.isArray(row),
    ) as Record<string, unknown> | undefined;
    const keySet = new Set<string>();
    rows.slice(0, 25).forEach((row) => {
      if (row && typeof row === "object" && !Array.isArray(row)) {
        Object.keys(row as Record<string, unknown>).forEach((key) => keySet.add(key));
      }
    });
    const keys = keySet.size > 0
      ? [...keySet].slice(0, 60)
      : objectPayload
        ? Object.keys(objectPayload).slice(0, 60)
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
      valid_record_count: quality.validCount,
      source_timestamp: quality.timestamp,
      quality_notes: quality.notes,
      normalized_samples: quality.samples,
      field_diagnostics: item.endpoint.includes("GetMarketWatch") ? inspectMarketWatchFields(rows) : inspectTemporalFields(rows),
      symbol_keys: (quality as typeof quality & { symbolKeys?: string[] }).symbolKeys ?? null,
      payload_keys: keys,
      index_code: item.endpoint.includes("SelectedIndexes") && firstRecord?.insCode != null
        ? String(firstRecord.insCode)
        : null,
      comparison_rows: item.endpoint.includes("MarketWatchCash") || item.endpoint.includes("GetMarketWatch") ? rows : undefined,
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


async function probeInstrumentIdentity(
  candidate: ReturnType<typeof buildIdentityCandidates>["candidates"][number],
): Promise<string> {
  const endpoint = `https://cdn.tsetmc.com/api/Instrument/GetInstrumentIdentity/${encodeURIComponent(candidate.marketInsCode)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "User-Agent": "Mozilla/5.0",
      },
      signal: controller.signal,
    });
    if (!response.ok) return `${candidate.symbol} | InsCode=${candidate.marketInsCode} | HTTP ${response.status}؛ هویت تأیید نشد.`;
    const body = await response.text();
    if (!body.trim()) return `${candidate.symbol} | InsCode=${candidate.marketInsCode} | پاسخ هویت خالی بود.`;
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return `${candidate.symbol} | InsCode=${candidate.marketInsCode} | پاسخ هویت JSON معتبر نبود.`;
    }
    const result = verifyInstrumentIdentity(candidate, payload);
    return `${candidate.symbol} | InsCode درخواستی=${candidate.marketInsCode} | InsCode پاسخ=${result.actualInsCode ?? "ناموجود"} | نماد پاسخ فارسی=${result.actualSymbol ?? "ناموجود"} | instrumentID پاسخ=${result.actualInstrumentId ?? "ناموجود"} | cIsin شرکت=${result.actualCompanyIsin ?? "ناموجود"} | insID دیده‌بان=${candidate.marketInstrumentId ?? "ناموجود"} | instrumentId درگاه TSE=${candidate.tseIsin} | وضعیت=${result.status}`;
  } catch (error) {
    const message = error instanceof Error && error.name === "AbortError"
      ? "مهلت پاسخ هویت تمام شد"
      : error instanceof Error
        ? error.message
        : "خطای ناشناخته";
    return `${candidate.symbol} | InsCode=${candidate.marketInsCode} | ${message}`;
  } finally {
    clearTimeout(timer);
  }
}


type SamplingFetch = {
  source: string;
  endpoint: string;
  request_started_at_utc: string;
  fetched_at_utc: string;
  response_ms: number;
  status: string;
  http_status?: number;
  record_count?: number;
  error?: string;
  rows: Record<string, unknown>[];
};

function samplingRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) {
    return payload.filter((row): row is Record<string, unknown> =>
      Boolean(row) && typeof row === "object" && !Array.isArray(row),
    );
  }
  if (payload && typeof payload === "object") {
    const objectPayload = payload as Record<string, unknown>;
    const nestedRows = Object.values(objectPayload).find(Array.isArray);
    if (Array.isArray(nestedRows)) {
      return nestedRows.filter((row): row is Record<string, unknown> =>
        Boolean(row) && typeof row === "object" && !Array.isArray(row),
      );
    }
    return [objectPayload];
  }
  return [];
}

async function fetchSamplingSource(
  item: (typeof SOURCES)[number],
): Promise<SamplingFetch> {
  const started = Date.now();
  const requestStartedAt = new Date(started).toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const base: SamplingFetch = {
    source: item.source,
    endpoint: item.endpoint,
    request_started_at_utc: requestStartedAt,
    fetched_at_utc: new Date().toISOString(),
    response_ms: 0,
    status: "unknown",
    rows: [],
  };
  try {
    const response = await fetch(item.endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json, text/plain, */*",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
      signal: controller.signal,
    });
    const body = await response.text();
    const fetchedAt = new Date().toISOString();
    if (!response.ok) {
      return {
        ...base,
        fetched_at_utc: fetchedAt,
        response_ms: Date.now() - started,
        status: "http_error",
        http_status: response.status,
        error: `HTTP ${response.status}`,
      };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return {
        ...base,
        fetched_at_utc: fetchedAt,
        response_ms: Date.now() - started,
        status: "invalid_json",
        http_status: response.status,
        error: "Response was not valid JSON",
      };
    }
    const rows = samplingRows(payload);
    return {
      ...base,
      fetched_at_utc: fetchedAt,
      response_ms: Date.now() - started,
      status: rows.length ? "ok" : "empty",
      http_status: response.status,
      record_count: rows.length,
      rows,
    };
  } catch (error) {
    return {
      ...base,
      fetched_at_utc: new Date().toISOString(),
      response_ms: Date.now() - started,
      status: error instanceof Error && error.name === "AbortError" ? "timeout" : "network_error",
      error: error instanceof Error ? error.message : "Unknown network error",
    };
  } finally {
    clearTimeout(timer);
  }
}

function uniqueSamplingRows(
  rows: Record<string, unknown>[],
  field: string,
): Map<string, Record<string, unknown>> {
  const groups = new Map<string, Record<string, unknown>[]>();
  rows.forEach((row) => {
    const symbol = normalizeTickerSymbol(row[field]);
    if (!symbol) return;
    const group = groups.get(symbol) ?? [];
    group.push(row);
    groups.set(symbol, group);
  });
  const unique = new Map<string, Record<string, unknown>>();
  groups.forEach((group, symbol) => {
    if (group.length === 1) unique.set(symbol, group[0]);
  });
  return unique;
}

function samplingField(row: Record<string, unknown> | undefined, field: string) {
  if (!row) return null;
  const raw = row[field];
  return { raw: raw ?? null, value: numericValue(raw) };
}


function buildCompactSamplingSummary(report: Record<string, unknown>): string {
  const status = String(report.status ?? "نامشخص");
  const snapshots = Array.isArray(report.snapshots) ? report.snapshots as Array<Record<string, unknown>> : [];
  const symbols = Array.isArray(report.symbols_fixed_for_entire_run) ? report.symbols_fixed_for_entire_run as string[] : [];
  const generated = report.generated_at_utc ? new Date(String(report.generated_at_utc)).toLocaleString("fa-IR") : "نامشخص";
  const session = report.market_session_assessment as Record<string, unknown> | undefined;
  const sessionLabel = session
    ? "وضعیت ساعت بازار: " + String(session.status_label ?? "نامشخص") + " · " + String(session.tehran_time ?? "زمان نامشخص")
    : "";
  if (status !== "completed") {
    const failed = Array.isArray(report.failed_sources) ? (report.failed_sources as Array<Record<string, unknown>>).map((item) => String(item.source ?? "منبع") + ": " + String(item.status ?? "خطا") + " / HTTP " + String(item.http_status ?? "—")).join("؛ ") : "";
    const selection = report.selection_diagnostics as Record<string, unknown> | undefined;
    const stopReason = status === "source_unavailable"
      ? "متوقف؛ منبع ناموفق"
      : status === "selection_failed"
        ? "متوقف؛ نماد مشترک کافی نبود"
        : status === "symbol_set_changed"
          ? "متوقف؛ مجموعه نمادهای ثابت تغییر کرد"
          : status;
    return ["SADI TRADER AI | خلاصه آزمون ۵ دقیقه‌ای", "وضعیت: " + stopReason + " · " + snapshots.length + " دور ثبت‌شده از ۶", "نمادهای ثابت مشترک: " + symbols.length, sessionLabel, selection ? "نماد مشترک: " + String(selection.common_unambiguous_symbols ?? 0) + " از ۲۰" : "", failed, "نتیجه: آزمون کامل نشد؛ از داده ناقص برای نتیجه‌گیری درباره تغییر یا اختلاف منابع استفاده نکنید.", "زمان: " + generated].filter(Boolean).join("\n");
  }
  const changed = { TSE: new Set<string>(), TSETMC: new Set<string>() };
  const changedFields = { TSE: 0, TSETMC: 0 };
  const metricKeys = ["last", "close", "volume", "turnover", "trade_count"];
  for (let index = 1; index < snapshots.length; index += 1) {
    const previous = Array.isArray(snapshots[index - 1].symbols) ? snapshots[index - 1].symbols as Array<Record<string, unknown>> : [];
    const current = Array.isArray(snapshots[index].symbols) ? snapshots[index].symbols as Array<Record<string, unknown>> : [];
    const previousMap = new Map<string, Record<string, unknown>>(previous.map((item) => [String(item.normalized_symbol), item] as const));
    current.forEach((item) => {
      const symbol = String(item.normalized_symbol ?? "");
      const before = previousMap.get(symbol);
      if (!before) return;
      (["TSE", "TSETMC"] as const).forEach((source) => {
        const key = source.toLowerCase();
        const a = before[key] as Record<string, { value?: number | null } | null> | null;
        const b = item[key] as Record<string, { value?: number | null } | null> | null;
        if (!a || !b) return;
        let symbolChanged = false;
        metricKeys.forEach((metric) => {
          const av = a[metric]?.value ?? null;
          const bv = b[metric]?.value ?? null;
          if (av !== bv && (av !== null || bv !== null)) { changedFields[source] += 1; symbolChanged = true; }
        });
        if (symbolChanged) changed[source].add(symbol);
      });
    });
  }
  const timestampEvidence = summarizeSamplingTimestampEvidence(snapshots);
  const tseTime = timestampEvidence.sources.TSE;
  const tsetmcTime = timestampEvidence.sources.TSETMC;
  const errors = snapshots.flatMap((snapshot) => Array.isArray(snapshot.sources) ? snapshot.sources as Array<Record<string, unknown>> : []).filter((source) => source.status !== "ok");
  const anyChanges = changedFields.TSE + changedFields.TSETMC > 0;
  const resultLine = anyChanges
    ? "نتیجه: در داده‌های نمونه طی آزمون تغییر مشاهده شد؛ این به‌تنهایی صحت قیمت یا timestamp رسمی را ثابت نمی‌کند."
    : "نتیجه: در ۶ دور هیچ تغییر قابل‌مشاهده‌ای در فیلدهای نمونه ثبت نشد؛ این نه اثبات تازگی است و نه اثبات کهنگی داده.";
  return [
    "SADI TRADER AI | خلاصه آزمون ۵ دقیقه‌ای",
    "وضعیت: کامل؛ " + snapshots.length + " دور از ۶",
    "نمادهای ثابت مشترک: " + symbols.length,
    "تغییر مشاهده‌شده TSE: " + changed.TSE.size + " نماد / " + changedFields.TSE + " مورد",
    "تغییر مشاهده‌شده TSETMC: " + changed.TSETMC.size + " نماد / " + changedFields.TSETMC + " مورد",
    "شواهد زمان منبع در کل دورها (تأییدنشده): TSE " + tseTime.candidate_unverified + "/" + tseTime.symbol_observations + " نامزد، " + tseTime.missing + " فاقد زمان؛ TSETMC " + tsetmcTime.candidate_unverified + "/" + tsetmcTime.symbol_observations + " نامزد، " + tsetmcTime.invalid + " نامعتبر/مفقود.",
    "تغییر زمان نامزد در طول آزمون: TSE " + tseTime.symbols_with_advancing_candidate + " نماد؛ TSETMC " + tsetmcTime.symbols_with_advancing_candidate + " نماد. این تغییر نیز به‌تنهایی تازگی معتبر را ثابت نمی‌کند.",
    sessionLabel,
    "خطاهای منبع در دورها: " + errors.length,
    resultLine,
    "زمان: " + generated,
  ].filter(Boolean).join("\n");
}

function samplingValues(row: Record<string, unknown> | undefined, source: "TSE" | "TSETMC") {
  if (!row) return null;
  const fields = source === "TSE"
    ? {
        last: "lastPrice",
        close: "closingPrice",
        volume: "tradeVolume",
        turnover: "tradeValue",
        trade_count: "tradeCount",
      }
    : {
        last: "pdv",
        close: "pcl",
        volume: "qtj",
        turnover: "qtc",
        trade_count: "ztt",
      };
  const values = Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, samplingField(row, field)]),
  );
  let sourceTimestamp: { value: string | null; status: string } = { value: null, status: "not_provided" };
  if (source === "TSETMC") {
    const rawDate = String(row.dEven ?? "").replace(/\D/g, "");
    const rawTime = String(row.hEven ?? "").replace(/\D/g, "").padStart(6, "0");
    const year = Number(rawDate.slice(0, 4));
    const month = Number(rawDate.slice(4, 6));
    const day = Number(rawDate.slice(6, 8));
    const hour = Number(rawTime.slice(0, 2));
    const minute = Number(rawTime.slice(2, 4));
    const second = Number(rawTime.slice(4, 6));
    const date = new Date(Date.UTC(year, month - 1, day));
    const validDate = /^\d{8}$/.test(rawDate) && month >= 1 && month <= 12 && day >= 1 &&
      date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    const validTime = /^\d{6}$/.test(rawTime) && hour <= 23 && minute <= 59 && second <= 59;
    if (validDate && validTime) {
      sourceTimestamp = {
        value: rawDate + "T" + rawTime + "+03:30",
        status: "candidate_unverified",
      };
    } else {
      sourceTimestamp = { value: null, status: "invalid_or_missing" };
    }
  }
  return { ...values, source_timestamp: sourceTimestamp };
}

type LagFrameStats = {
  frameCount: number;
  droppedFrames: number;
  severeFrames: number;
  stalls: number;
  maxFrameMs: number;
  samples: number[];
  sampleDetails: { at: string; intervalMs: number; tab: AppTab }[];
};

type LagTabEvent = {
  from: AppTab;
  to: AppTab;
  latencyMs: number;
  at: string;
};

type LagPageEvent = {
  screen: AppTab;
  from: AppTab;
  requestedAt: string;
  committedAt: string;
  layoutAt: string | null;
  firstFrameAt: string | null;
  requestToCommitMs: number;
  requestToLayoutMs: number | null;
  requestToFirstFrameMs: number | null;
};

const EMPTY_LAG_STATS: LagFrameStats = {
  frameCount: 0,
  droppedFrames: 0,
  severeFrames: 0,
  stalls: 0,
  maxFrameMs: 0,
  samples: [],
  sampleDetails: [],
};

export default function App() {
  useEffect(() => {
    void configureMarketNotificationChannels();
  }, []);
  const [results, setResults] = useState<Probe[]>([]);
  const [loading, setLoading] = useState(false);
  const [testedAt, setTestedAt] = useState("");
  const [feedback, setFeedback] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [sampling, setSampling] = useState(false);
  const [samplingStatus, setSamplingStatus] = useState("");
  const [samplingReport, setSamplingReport] = useState("");
  const [samplingSummary, setSamplingSummary] = useState("");
  const [activeTab, setActiveTab] = useState<AppTab>("dashboard");
  const [agahPageSnapshots, setAgahPageSnapshots] = useState<AgahPageSnapshot[]>([]);
  const [orderFlowSnapshots, setOrderFlowSnapshots] = useState<OrderFlowSnapshot[]>([]);
  const [orderFlowLoaded, setOrderFlowLoaded] = useState(false);
  const [orderFlowStorageSafe, setOrderFlowStorageSafe] = useState(false);
  const ORDER_FLOW_STORAGE_KEY = "sadi.trader.ai.order-flow.snapshots.v1";
  const [versionChecks, setVersionChecks] = useState<VersionCheckResult[] | null>(null);
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(ORDER_FLOW_STORAGE_KEY).then((raw) => {
      if (!active) return;
      if (raw) {
        try {
          const saved = JSON.parse(raw) as OrderFlowSnapshot[];
          if (Array.isArray(saved)) {
            setOrderFlowSnapshots((current) => {
              let merged = [...saved];
              for (const item of current) merged = appendOrderFlowSnapshot(merged, item);
              return merged;
            });
          }
        } catch {
          // Invalid persisted order-flow history is ignored; do not overwrite it automatically.
        }
      }
      setOrderFlowStorageSafe(true);
    }).catch(() => {
      if (active) setOrderFlowStorageSafe(false);
    }).finally(() => {
      if (active) setOrderFlowLoaded(true);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!orderFlowLoaded || !orderFlowStorageSafe) return;
    void AsyncStorage.setItem(ORDER_FLOW_STORAGE_KEY, JSON.stringify(orderFlowSnapshots)).catch(() => undefined);
  }, [orderFlowLoaded, orderFlowStorageSafe, orderFlowSnapshots]);
  const handleAgahSnapshotCaptured = useCallback((page: AgahPageSnapshot) => {
    const parsed = parseAgahOrderFlowSnapshot(page);
    if (parsed) setOrderFlowSnapshots((current) => appendOrderFlowSnapshot(current, parsed));
  }, []);
  const [versionReportStatus, setVersionReportStatus] = useState("");
  const [marketRows, setMarketRows] = useState<ReturnType<typeof normalizeMarketWatchRows>>([]);
  const [symbolsLoading, setSymbolsLoading] = useState(false);
  const [symbolsLoadError, setSymbolsLoadError] = useState("");
  const [symbolsReloadKey, setSymbolsReloadKey] = useState(0);
  const [symbolQuery, setSymbolQuery] = useState("");
  const [symbolFilter, setSymbolFilter] = useState<"all" | "active" | "gainers" | "losers" | "inactive">("all");
  const [radarMode, setRadarMode] = useState<"intraday" | "swing">("intraday");
  const [selectedSymbol, setSelectedSymbol] = useState<ReturnType<typeof normalizeMarketWatchRows>[number] | null>(null);
  const [visibleSymbolCount, setVisibleSymbolCount] = useState(10);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [watchlistInput, setWatchlistInput] = useState("");
  const [watchlistStatus, setWatchlistStatus] = useState("در حال بارگذاری واچ‌لیست...");
  const [watchlistLoaded, setWatchlistLoaded] = useState(false);
  const [watchlistRefreshing, setWatchlistRefreshing] = useState(false);
  const [monitoringEnabled, setMonitoringEnabled] = useState(false);
  const [monitorSymbol, setMonitorSymbol] = useState(FMLI_SYMBOL);
  const [monitorSymbolInput, setMonitorSymbolInput] = useState(FMLI_SYMBOL);
  const [monitorHistories, setMonitorHistories] = useState<Record<string, SymbolObservation[]>>({});
  const [monitorHistoryLoaded, setMonitorHistoryLoaded] = useState(false);
  const [monitorStatus, setMonitorStatus] = useState("پایش نماد خاموش است.");
  const monitorSymbolKey = normalizeTickerSymbol(monitorSymbol);
  const monitorHistory = monitorHistories[monitorSymbolKey] ?? [];
  const monitorTargetSymbols = useMemo(() => {
    const unique = new Map<string, string>();
    [monitorSymbol, ...watchlist].forEach((symbol) => {
      const key = normalizeTickerSymbol(symbol);
      if (key && !unique.has(key)) unique.set(key, symbol);
    });
    return [...unique.values()];
  }, [monitorSymbol, watchlist]);
  const [offlineModelStatus, setOfflineModelStatus] = useState<OfflineModelStatus | null>(null);
  const [offlineModelBusy, setOfflineModelBusy] = useState(false);
  const [offlineModelProgress, setOfflineModelProgress] = useState(0);
  const [offlineModelError, setOfflineModelError] = useState("");
  const [assistantQuestion, setAssistantQuestion] = useState("");
  const [assistantAnswer, setAssistantAnswer] = useState("");
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [aiPerformanceEvents, setAiPerformanceEvents] = useState<AiPerformanceEvent[]>([]);
  const [aiPerformanceStatus, setAiPerformanceStatus] = useState("گزارشی ثبت نشده است.");
  const [codalSymbolInput, setCodalSymbolInput] = useState("");
  const [codalSearchResult, setCodalSearchResult] = useState<CodalSearchResult | null>(null);
  const [codalLetterDetail, setCodalLetterDetail] = useState<CodalLetterDetail | null>(null);
  const [codalBusy, setCodalBusy] = useState(false);
  const [codalError, setCodalError] = useState("");
  const [tsetmcInsCode, setTsetmcInsCode] = useState("");
  const [tsetmcEvidence, setTsetmcEvidence] = useState<TsetmcEvidence | null>(null);
  const [tsetmcBusy, setTsetmcBusy] = useState(false);
  const [tsetmcError, setTsetmcError] = useState("");
  const [instrumentIntelligence, setInstrumentIntelligence] = useState<InstrumentIntelligence | null>(null);
  const [watchlistRefreshError, setWatchlistRefreshError] = useState("");
  const [marketSnapshotReceivedAt, setMarketSnapshotReceivedAt] = useState("");
  const [lagMonitoring, setLagMonitoring] = useState(false);
  const [lagReport, setLagReport] = useState("");
  const [lagReportSummary, setLagReportSummary] = useState("");
  const [lagStatus, setLagStatus] = useState("");
  const lagStartedAtRef = useRef<number | null>(null);
  const lagFrameStatsRef = useRef<LagFrameStats>({ ...EMPTY_LAG_STATS, samples: [] });
  const lagTabEventsRef = useRef<LagTabEvent[]>([]);
  const lagPageEventsRef = useRef<LagPageEvent[]>([]);
  const pendingTabRef = useRef<{ from: AppTab; to: AppTab; at: number } | null>(null);
  const pendingPageRef = useRef<{ from: AppTab; to: AppTab; at: number; eventIndex: number | null; layoutAt: number | null } | null>(null);
  const activeTabRef = useRef<AppTab>(activeTab);
  const refreshWatchlistSnapshotRef = useRef<() => Promise<void>>(async () => {});
  activeTabRef.current = activeTab;

  const recordAiPerformanceEvent = useCallback((event: Omit<AiPerformanceEvent, "id" | "at">) => {
    const entry: AiPerformanceEvent = {
      ...event,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: new Date().toISOString(),
    };
    setAiPerformanceEvents((previous) => {
      const next = [entry, ...previous].slice(0, 40);
      void AsyncStorage.setItem(AI_PERFORMANCE_STORAGE_KEY, JSON.stringify(next))
        .then(() => setAiPerformanceStatus("گزارش عملکرد در حافظه گوشی ذخیره شد."))
        .catch(() => setAiPerformanceStatus("ذخیره گزارش ناموفق بود؛ گزارش فعلی همچنان قابل کپی است."));
      return next;
    });
  }, []);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(AI_PERFORMANCE_STORAGE_KEY).then((raw) => {
      if (!mounted || !raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) setAiPerformanceEvents(parsed.slice(0, 40));
    }).catch(() => {
      if (mounted) setAiPerformanceStatus("خواندن گزارش‌های قبلی ناموفق بود.");
    });
    return () => { mounted = false; };
  }, []);

  const copyAiPerformanceReport = async () => {
    const report = {
      app: "SADI TRADER AI",
      appVersion: APP_VERSION,
      platform: Platform.OS,
      platformVersion: String(Platform.Version),
      model: OFFLINE_MODEL.filename,
      capturedAt: new Date().toISOString(),
      eventCount: aiPerformanceEvents.length,
      events: aiPerformanceEvents,
      privacy: "متن سؤال و پاسخ کاربر در این گزارش ذخیره نمی‌شود.",
    };
    await Clipboard.setStringAsync(JSON.stringify(report, null, 2));
    setAiPerformanceStatus("گزارش کامل کپی شد؛ آن را برای بررسی ارسال کنید.");
  };

  const refreshOfflineModelStatus = useCallback(async () => {
    try {
      setOfflineModelStatus(await getOfflineModelStatus());
    } catch (error) {
      setOfflineModelError(error instanceof Error ? error.message : "وضعیت مدل قابل دریافت نیست.");
    }
  }, []);

  useEffect(() => {
    if (activeTab !== "radar") return;
    let mounted = true;
    getOfflineModelStatus().then((status) => {
      if (mounted) setOfflineModelStatus(status);
    }).catch((error) => {
      if (mounted) setOfflineModelError(error instanceof Error ? error.message : "وضعیت مدل قابل دریافت نیست.");
    });
    return () => { mounted = false; };
  }, [activeTab]);

  const handleDownloadOfflineModel = async () => {
    if (offlineModelBusy) return;
    setOfflineModelBusy(true);
    setOfflineModelProgress(0);
    setOfflineModelError("");
    try {
      await downloadOfflineModel(setOfflineModelProgress);
      await refreshOfflineModelStatus();
    } catch (error) {
      setOfflineModelError(error instanceof Error ? error.message : "دانلود مدل ناموفق بود.");
    } finally {
      setOfflineModelBusy(false);
    }
  };

  const handleLoadOfflineModel = async () => {
    if (offlineModelBusy) return;
    const startedAt = Date.now();
    recordAiPerformanceEvent({ type: "model_load", status: "started" });
    setOfflineModelBusy(true);
    setOfflineModelError("");
    try {
      await loadOfflineModel();
      recordAiPerformanceEvent({ type: "model_load", status: "success", durationMs: Date.now() - startedAt });
      await refreshOfflineModelStatus();
    } catch (error) {
      const message = error instanceof Error ? error.message : "بارگذاری مدل ناموفق بود.";
      recordAiPerformanceEvent({ type: "model_load", status: "error", durationMs: Date.now() - startedAt, error: message.slice(0, 500) });
      setOfflineModelError(message);
    } finally {
      setOfflineModelBusy(false);
    }
  };

  const handleUnloadOfflineModel = async () => {
    if (offlineModelBusy) return;
    setOfflineModelBusy(true);
    try {
      await unloadOfflineModel();
      await refreshOfflineModelStatus();
    } catch (error) {
      setOfflineModelError(error instanceof Error ? error.message : "آزادسازی حافظه مدل ناموفق بود.");
    } finally {
      setOfflineModelBusy(false);
    }
  };

  const handleTsetmcFetch = async () => {
    if (tsetmcBusy) return;
    const inferredCode = marketRows.find((row) => row.symbol === watchlist[0])?.instrumentCode ?? "";
    const code = tsetmcInsCode.trim() || inferredCode;
    if (!code) {
      setTsetmcError("کد عددی ابزار TSETMC را وارد کنید؛ کد نماد از داده رادار نیز در صورت وجود استفاده می‌شود.");
      return;
    }
    setTsetmcBusy(true);
    setTsetmcError("");
    try {
      const evidence = await tsetmcClient.fetchEvidence(code, 120);
      setTsetmcEvidence(evidence);
      if (evidence.status === "blocked") setTsetmcError("هویت ابزار با پاسخ منبع تطبیق ندارد؛ این داده برای تحلیل مسدود شد.");
      else if (evidence.status !== "ready") setTsetmcError("بخشی از شواهد TSETMC در دسترس نیست؛ نتیجه فقط برای بررسی خام است.");
    } catch (error) {
      setTsetmcError(error instanceof Error ? error.message : "دریافت داده TSETMC ناموفق بود.");
    } finally {
      setTsetmcBusy(false);
    }
  };

  const handleCodalSearch = async () => {
    const symbol = codalSymbolInput.trim() || watchlist[0] || "";
    if (!symbol || codalBusy) return;
    setCodalBusy(true);
    setCodalError("");
    setCodalLetterDetail(null);
    try {
      const result = await codalClient.searchLetters({ symbol, page: 1 });
      setCodalSearchResult(result);
      if (result.status !== "ok") setCodalError(result.error || "جستجوی کدال موفق نبود.");
      else if (!result.letters.length) setCodalError("برای این نماد اطلاعیه‌ای در صفحه اول پیدا نشد.");
    } catch (error) {
      setCodalError(error instanceof Error ? error.message : "خطا در جستجوی کدال.");
    } finally {
      setCodalBusy(false);
    }
  };

  const handleReadCodalLetter = async (tracingNo: number) => {
    if (codalBusy) return;
    setCodalBusy(true);
    setCodalError("");
    try {
      const detail = await codalClient.readLetter(tracingNo);
      setCodalLetterDetail(detail);
      if (!detail) setCodalError("متن این اطلاعیه پیدا نشد.");
      else if (detail.status !== "ok") setCodalError(detail.error || "متن کامل گزارش در دسترس نیست.");
    } catch (error) {
      setCodalError(error instanceof Error ? error.message : "خطا در خواندن اطلاعیه.");
    } finally {
      setCodalBusy(false);
    }
  };

  const handleAskOfflineAssistant = async (questionOverride?: string, agahPagesOverride?: AgahPageSnapshot[]) => {
    const questionToAsk = (questionOverride ?? assistantQuestion).trim();
    const capturedAgahPages = agahPagesOverride ?? agahPageSnapshots;
    const agahAnalysisPayload = prepareAgahPagesForAnalysis(capturedAgahPages);
    const agahPortfolioAnalysis = analyzeAgahPortfolio(capturedAgahPages);
    if (!questionToAsk || assistantBusy) return;
    setAssistantBusy(true);
    setAssistantAnswer("");
    setOfflineModelError("");
    const evidence: AssistantEvidence = {
      generatedAt: new Date().toISOString(),
      marketDataStatus: marketRows.length > 0 || capturedAgahPages.length > 0 ? "partial" : "unavailable",
      sourceObservations: [
        ...results.map((item) => ({
          source: item.source,
          receivedAt: item.received_at ?? null,
          sourceTimestamp: item.source_timestamp ?? null,
          identityVerified: false,
          status: item.status,
        })),
        ...capturedAgahPages.map((page, index) => ({
          source: `Agah visible page ${index + 1}: ${page.title}`,
          receivedAt: page.capturedAt,
          sourceTimestamp: null,
          identityVerified: false,
          status: "visible_page_read_unverified_user_guided",
        })),
        ...(tsetmcEvidence ? [{
          source: "TSETMC public CDN",
          receivedAt: tsetmcEvidence.receivedAt,
          sourceTimestamp: tsetmcEvidence.quote.sourceTimestampCandidate,
          identityVerified: tsetmcEvidence.quote.identityStatus === "matched",
          status: tsetmcEvidence.status,
        }] : []),
        ...(instrumentIntelligence ? [{
          source: "TSETMC instrument profile + InsCode-scoped Codal",
          receivedAt: instrumentIntelligence.receivedAt,
          sourceTimestamp: instrumentIntelligence.quoteEvidence?.quote.sourceTimestampCandidate ?? null,
          identityVerified: instrumentIntelligence.identityStatus === "matched",
          status: instrumentIntelligence.status,
        }] : []),
      ],
      marketRegime: { regime: "unknown", riskPosture: "defensive", allowNewCandidates: false },
      marketFeatures: [
        ...marketRows.filter((row) => watchlist.includes(row.symbol)).slice(0, 20).map((row) => ({
          symbol: row.symbol, last: row.last, close: row.close, yesterday: row.yesterday,
          volume: row.volume, turnover: row.turnover, tradeCount: row.tradeCount,
          sourceTimestampCandidate: row.sourceTimestampCandidate,
          sourceTimestampStatus: row.sourceTimestampStatus,
          instrumentCode: row.instrumentCode,
        })),
        ...(capturedAgahPages.length ? [{
          agahVisiblePageCollection: {
            pageCount: agahAnalysisPayload.totalPages,
            includedPages: agahAnalysisPayload.includedPages,
            evidenceTruncated: agahAnalysisPayload.truncated,
            coverage: { mode: "user_guided_visible_pages_only", completeAccountScan: false },
            completeAccountScan: false,
            portfolioAnalysis: agahPortfolioAnalysis,
            pages: agahAnalysisPayload.pages,
          },
        }] : []),
        ...(tsetmcEvidence ? [{
          tsetmcQuote: tsetmcEvidence.quote,
          orderBook: tsetmcEvidence.orderBook,
          history: tsetmcEvidence.history.candles.slice(-60),
          clientType: tsetmcEvidence.clientType,
          adjustedHistoryVerified: tsetmcEvidence.history.adjustedHistoryVerified,
          notes: tsetmcEvidence.notes,
        }] : []),
        ...(instrumentIntelligence ? [{
          instrumentIntelligence: {
            status: instrumentIntelligence.status,
            insCode: instrumentIntelligence.insCode,
            identityStatus: instrumentIntelligence.identityStatus,
            identity: instrumentIntelligence.identity,
            identityChecks: instrumentIntelligence.identityChecks,
            sourceStatus: instrumentIntelligence.sourceStatus,
            quoteEvidence: instrumentIntelligence.quoteEvidence ? {
              quote: instrumentIntelligence.quoteEvidence.quote,
              orderBook: instrumentIntelligence.quoteEvidence.orderBook,
              history: instrumentIntelligence.quoteEvidence.history.candles.slice(-30),
              clientType: instrumentIntelligence.quoteEvidence.clientType,
            } : null,
            announcements: instrumentIntelligence.announcements.slice(0, 20),
            messages: instrumentIntelligence.messages.slice(0, 10),
            notes: instrumentIntelligence.notes,
            tradeSignalsAllowed: false,
          },
        }] : []),
      ],
      buyAnalyses: [],
      positionReviews: [],
      codalReports: codalLetterDetail ? [{
        symbol: codalSearchResult?.symbol ?? codalLetterDetail.letter.symbol,
        tracingNo: codalLetterDetail.letter.tracingNo,
        title: codalLetterDetail.letter.title,
        sentAt: codalLetterDetail.letter.sentAt,
        reportTitle: codalLetterDetail.reportTitle,
        periodMonths: codalLetterDetail.periodMonths,
        periodEnd: codalLetterDetail.periodEnd,
        audited: codalLetterDetail.audited,
        unitNote: codalLetterDetail.unitNote,
        tables: codalLetterDetail.tables.slice(0, 8).map((table) => ({
          title: table.title, rows: table.rows.slice(0, 25),
        })),
        text: codalLetterDetail.text?.slice(0, 12000) ?? null,
      }] : [],
      limitations: [
        ...(capturedAgahPages.length ? [`${capturedAgahPages.length} صفحه آگاه با اقدام کاربر ثبت شده‌اند؛ این پیمایش راهنمایی‌شده است و اسکن کامل حساب محسوب نمی‌شود. زمان منبع، هویت و کامل‌بودن داده‌ها مستقل تأیید نشده‌اند.`, ...(agahAnalysisPayload.truncated ? ["برای رعایت محدودیت حافظه مدل آفلاین، بخشی از متن/جدول‌ها در payload تحلیل کوتاه شده است."] : []), ...agahPortfolioAnalysis.warnings] : []),
        "قیمت و فعالیت واچ‌لیست از snapshot فعلی است؛ زمان منبع هر نماد هنوز مستقل تأیید نشده است.",
        ...(tsetmcEvidence ? tsetmcEvidence.notes : ["شواهد جزئی TSETMC هنوز از گوشی دریافت نشده‌اند."]),
        ...(instrumentIntelligence ? instrumentIntelligence.notes : ["پرونده اختصاصی InsCode هنوز دریافت نشده است."]),
        "کندل‌های ۱، ۵ و ۱۵ دقیقه‌ای و تاریخچه تعدیل‌شده هنوز به این گفت‌وگو متصل نشده‌اند.",
        "رژیم شاخص بازار، دفتر سفارش معتبر و داده جریان نقدینگی هنوز کامل نیستند.",
        "اطلاعات کدال فقط در صورت اتصال مستقیم موفق گوشی به دامنه‌های کدال در دسترس است؛ نبود دسترسی به معنی نبود اطلاعیه نیست.",
        "این پاسخ توضیحی است و اجازه تولید سیگنال خرید/فروش یا اجرای سفارش ندارد.",
      ],
    };
    const startedAt = Date.now();
    let firstTokenAt: number | null = null;
    let tokenCount = 0;
    recordAiPerformanceEvent({ type: "inference", status: "started", questionLength: questionToAsk.length });
    const slowRequestTimer = setTimeout(() => {
      recordAiPerformanceEvent({
        type: "warning",
        status: "timeout",
        durationMs: Date.now() - startedAt,
        error: "درخواست بیش از ۹۰ ثانیه باز مانده است؛ این هشدار درخواست را متوقف نمی‌کند.",
      });
    }, 90_000);
    try {
      const answer = await askOfflineAssistant(questionToAsk, evidence, () => {
        tokenCount += 1;
        if (firstTokenAt === null) firstTokenAt = Date.now();
      });
      const durationMs = Date.now() - startedAt;
      const firstTokenMs = firstTokenAt === null ? undefined : firstTokenAt - startedAt;
      recordAiPerformanceEvent({
        type: "inference",
        status: "success",
        durationMs,
        firstTokenMs,
        tokenCount,
        tokensPerSecond: durationMs > 0 ? Number((tokenCount / (durationMs / 1000)).toFixed(2)) : 0,
      });
      setAssistantAnswer(answer || "مدل پاسخی تولید نکرد.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "پاسخ‌گویی آفلاین ناموفق بود.";
      recordAiPerformanceEvent({
        type: "inference",
        status: "error",
        durationMs: Date.now() - startedAt,
        firstTokenMs: firstTokenAt === null ? undefined : firstTokenAt - startedAt,
        tokenCount,
        error: message.slice(0, 500),
      });
      setOfflineModelError(message);
    } finally {
      clearTimeout(slowRequestTimer);
      setAssistantBusy(false);
    }
  };

  const handleTabSelect = useCallback((nextTab: AppTab) => {
    if (lagMonitoring && nextTab !== activeTab) {
      const requestedAt = Date.now();
      pendingTabRef.current = { from: activeTab, to: nextTab, at: requestedAt };
      pendingPageRef.current = { from: activeTab, to: nextTab, at: requestedAt, eventIndex: null, layoutAt: null };
    }
    setActiveTab(nextTab);
  }, [activeTab, lagMonitoring]);

  useEffect(() => {
    if (!lagMonitoring) return;
    let previousFrameAt: number | null = null;
    let animationFrameId = 0;
    const measureFrame = (timestamp: number) => {
      if (previousFrameAt !== null) {
        const duration = timestamp - previousFrameAt;
        const stats = lagFrameStatsRef.current;
        stats.frameCount += 1;
        stats.maxFrameMs = Math.max(stats.maxFrameMs, duration);
        if (duration > 34) {
          stats.droppedFrames += 1;
          if (duration > 50) stats.severeFrames += 1;
          if (duration > 100) stats.stalls += 1;
          if (stats.samples.length < 120) {
            const intervalMs = Math.round(duration * 10) / 10;
            stats.samples.push(intervalMs);
            stats.sampleDetails.push({
              at: new Date(Date.now()).toISOString(),
              intervalMs,
              tab: activeTabRef.current,
            });
          }
        }
      }
      previousFrameAt = timestamp;
      animationFrameId = requestAnimationFrame(measureFrame);
    };
    animationFrameId = requestAnimationFrame(measureFrame);
    return () => cancelAnimationFrame(animationFrameId);
  }, [lagMonitoring]);

  useEffect(() => {
    const pending = pendingTabRef.current;
    if (!lagMonitoring || !pending || pending.to !== activeTab) return;
    const committedAt = Date.now();
    lagTabEventsRef.current.push({
      from: pending.from,
      to: pending.to,
      latencyMs: committedAt - pending.at,
      at: new Date(pending.at).toISOString(),
    });
    const pagePending = pendingPageRef.current;
    if (pagePending && pagePending.to === activeTab) {
      const pageEvent: LagPageEvent = {
        screen: activeTab,
        from: pagePending.from,
        requestedAt: new Date(pagePending.at).toISOString(),
        committedAt: new Date(committedAt).toISOString(),
        layoutAt: pagePending.layoutAt === null ? null : new Date(pagePending.layoutAt).toISOString(),
        firstFrameAt: null,
        requestToCommitMs: committedAt - pagePending.at,
        requestToLayoutMs: pagePending.layoutAt === null ? null : pagePending.layoutAt - pagePending.at,
        requestToFirstFrameMs: null,
      };
      lagPageEventsRef.current.push(pageEvent);
      pagePending.eventIndex = lagPageEventsRef.current.length - 1;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const firstFrameAt = Date.now();
          pageEvent.firstFrameAt = new Date(firstFrameAt).toISOString();
          pageEvent.requestToFirstFrameMs = firstFrameAt - pagePending.at;
        });
      });
    }
    pendingTabRef.current = null;
  }, [activeTab, lagMonitoring]);

  const handleSymbolsLayout = () => {
    const pending = pendingPageRef.current;
    if (!lagMonitoring || !pending || pending.to !== "symbols" || pending.layoutAt !== null) return;
    const layoutAt = Date.now();
    pending.layoutAt = layoutAt;
    if (pending.eventIndex !== null) {
      const event = lagPageEventsRef.current[pending.eventIndex];
      if (event) {
        event.layoutAt = new Date(layoutAt).toISOString();
        event.requestToLayoutMs = layoutAt - pending.at;
      }
    }
  };

  const startLagMonitoring = () => {
    lagFrameStatsRef.current = { ...EMPTY_LAG_STATS, samples: [], sampleDetails: [] };
    lagTabEventsRef.current = [];
    lagPageEventsRef.current = [];
    pendingTabRef.current = null;
    pendingPageRef.current = null;
    lagStartedAtRef.current = Date.now();
    setLagReport("");
    setLagReportSummary("");
    setLagStatus("پایش فعال شد؛ بین تب‌ها جابه‌جا شوید و صفحه‌های کند را باز کنید، سپس توقف را بزنید.");
    setLagMonitoring(true);
  };

  const stopLagMonitoring = () => {
    const startedAt = lagStartedAtRef.current;
    const endedAt = Date.now();
    const stats = lagFrameStatsRef.current;
    const events = [...lagTabEventsRef.current];
    const durationMs = startedAt === null ? 0 : endedAt - startedAt;
    const windowSize = Dimensions.get("window");
    const report = {
      report_type: "SADI_TRADER_AI_LAG_DIAGNOSTIC",
      report_version: 1,
      app_version: APP_VERSION,
      build: {
        branch: BUILD_INFO.branch,
        commit: BUILD_INFO.commit,
        run_id: BUILD_INFO.runId,
      },
      device: {
        platform: Platform.OS,
        platform_version: Platform.Version,
        window_width: windowSize.width,
        window_height: windowSize.height,
        pixel_ratio: windowSize.scale,
      },
      session: {
        started_at: startedAt === null ? null : new Date(startedAt).toISOString(),
        ended_at: new Date(endedAt).toISOString(),
        duration_ms: durationMs,
      },
      frame_metrics: {
        measured_frame_intervals: stats.frameCount,
        intervals_over_34ms: stats.droppedFrames,
        intervals_over_50ms: stats.severeFrames,
        intervals_over_100ms: stats.stalls,
        maximum_interval_ms: Math.round(stats.maxFrameMs * 10) / 10,
        sampled_slow_intervals_ms: stats.samples,
        sampled_slow_interval_details: stats.sampleDetails,
        note: "JavaScript requestAnimationFrame intervals; this is a JS-thread responsiveness indicator, not a native GPU frame profiler. Each slow sample includes its wall-clock timestamp and active tab.",
      },
      tab_navigation: {
        transition_count: events.length,
        average_commit_latency_ms: events.length
          ? Math.round(events.reduce((sum, item) => sum + item.latencyMs, 0) / events.length)
          : null,
        transitions: events,
      },
      page_render_events: [...lagPageEventsRef.current],
      current_tab_at_stop: activeTab,
    };
    const reportText = JSON.stringify(report, null, 2);
    setLagReport(reportText);
    setLagReportSummary(
      `مدت پایش: ${(durationMs / 1000).toFixed(1)} ثانیه · مکث بالای ۳۴ms: ${stats.droppedFrames} · بالای ۱۰۰ms: ${stats.stalls} · جابه‌جایی تب ثبت‌شده: ${events.length}`,
    );
    setLagStatus("گزارش آماده است؛ آن را کپی کنید و برای تحلیل بفرستید.");
    setLagMonitoring(false);
    pendingTabRef.current = null;
    pendingPageRef.current = null;
  };

  const copyLagReport = async () => {
    if (!lagReport) {
      setLagStatus("ابتدا پایش را اجرا و متوقف کنید تا گزارش ساخته شود.");
      return;
    }
    try {
      await Clipboard.setStringAsync(lagReport);
      setLagStatus("گزارش کامل عیب‌یابی لگ کپی شد؛ آن را در همین گفتگو ارسال کنید.");
    } catch {
      setLagStatus("کپی خودکار انجام نشد؛ دوباره تلاش کنید.");
    }
  };

  useEffect(() => {
    if ((activeTab !== "symbols" && activeTab !== "radar") || marketRows.length > 0) return;
    let cancelled = false;
    setSymbolsLoading(true);
    setSymbolsLoadError("");
    fetchMarketSnapshot().then((snapshot) => {
      if (cancelled) return;
      const rows = snapshot.rows;
      setMarketRows(rows);
      if (rows.some((row) => row.symbol)) {
        setMarketSnapshotReceivedAt(new Date(snapshot.receivedAt).toLocaleString("fa-IR"));
      }
      if (snapshot.status !== "ready" || !rows.some((row) => row.symbol)) {
        setSymbolsLoadError(`کیفیت snapshot بازار: ${snapshot.status} · HTTP: ${snapshot.httpStatus ?? "نامشخص"} · ${snapshot.error ?? snapshot.qualityNotes[3]}`);
      }
    }).catch((error) => {
      if (!cancelled) setSymbolsLoadError(error instanceof Error ? error.message : "خطای نامشخص هنگام دریافت نمادها");
    }).finally(() => {
      if (!cancelled) setSymbolsLoading(false);
    });
    return () => { cancelled = true; };
  }, [activeTab, marketRows.length, symbolsReloadKey]);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem("sadi-trader-ai.watchlist.v1")
      .then((raw) => {
        if (!mounted) return;
        if (raw) {
          try {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              const normalized = parsed
                .filter((item): item is string => typeof item === "string")
                .map(normalizeWatchlistSymbol)
                .filter((item): item is string => item !== null);
              setWatchlist([...new Set(normalized)]);
            }
          } catch {
            setWatchlistStatus("اطلاعات ذخیره‌شده واچ‌لیست قابل خواندن نبود؛ پس از افزودن نماد جدید، فهرست تازه ذخیره می‌شود.");
          }
        }
        setWatchlistLoaded(true);
      })
      .catch(() => {
        if (mounted) setWatchlistStatus("خواندن حافظه محلی ناموفق بود؛ امکان ذخیره‌سازی تا رفع مشکل فعال نمی‌شود.");
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!watchlistLoaded) return;
    AsyncStorage.setItem("sadi-trader-ai.watchlist.v1", JSON.stringify(watchlist))
      .then(() => setWatchlistStatus("واچ‌لیست روی همین دستگاه ذخیره شد."))
      .catch(() => setWatchlistStatus("ذخیره واچ‌لیست ناموفق بود؛ فضای ذخیره‌سازی دستگاه را بررسی کنید."));
  }, [watchlist, watchlistLoaded]);

  const handleAddWatchlistSymbol = () => {
    const result = addWatchlistSymbol(watchlist, watchlistInput);
    if (result.status === "added") {
      setWatchlist(result.symbols);
      setWatchlistInput("");
    } else if (result.status === "duplicate") {
      setWatchlistStatus("این نماد از قبل در واچ‌لیست وجود دارد.");
    } else {
      setWatchlistStatus("نماد واردشده معتبر نیست؛ فقط حروف، عدد، فاصله، نقطه، خط تیره و زیرخط مجاز است.");
    }
  };

  const handleRemoveWatchlistSymbol = (symbol: string) => {
    setWatchlist((current) => removeWatchlistSymbol(current, symbol));
  };

  const refreshWatchlistSnapshot = async () => {
    if (watchlistRefreshing) return;
    setWatchlistRefreshing(true);
    setWatchlistRefreshError("");
    try {
      const snapshot = await fetchMarketSnapshot();
      const rows = snapshot.rows;
      if (snapshot.status === "unavailable" || rows.length === 0 || !rows.some((row) => row.symbol)) {
        setWatchlistRefreshError(
          `دریافت snapshot ناموفق بود؛ وضعیت منبع: ${snapshot.status} · HTTP: ${snapshot.httpStatus ?? "نامشخص"} · ${snapshot.error ?? "نماد قابل‌خواندن دریافت نشد"}`,
        );
        return;
      }
      setMarketRows(rows);
      setMarketSnapshotReceivedAt(new Date(snapshot.receivedAt).toLocaleString("fa-IR"));
      const observations = monitorTargetSymbols.map((symbol) => ({
        symbol,
        key: normalizeTickerSymbol(symbol),
        observation: buildSymbolObservation(rows, symbol, snapshot.receivedAt),
      }));
      const recorded = observations.filter((item) => item.observation !== null);
      const missing = observations.filter((item) => item.observation === null).map((item) => item.symbol);
      const duplicateCount = recorded.filter(({ key, observation }) =>
        observation !== null && appendUniqueObservation(monitorHistories[key] ?? [], observation).duplicate,
      ).length;
      if (recorded.length) {
        setMonitorHistories((previous) => {
          const next = { ...previous };
          recorded.forEach(({ key, observation }) => {
            if (!observation) return;
            next[key] = appendUniqueObservation(next[key] ?? [], observation).history;
          });
          return next;
        });
      }
      setMonitorStatus(
        `نمونه ${recorded.length - duplicateCount} از ${monitorTargetSymbols.length} نماد جدید ثبت شد؛ ${duplicateCount} تکراری کنار گذاشته شد: ${new Date(snapshot.receivedAt).toLocaleTimeString("fa-IR")}${missing.length ? ` · ناموجود/مبهم: ${missing.join("، ")}` : ""}`,
      );
      setWatchlistStatus(
        `داده ${rows.length} ردیف مستقیماً روی گوشی دریافت و پردازش شد؛ وضعیت کیفیت: ${snapshot.status}؛ تازگی منبع هنوز تأیید نشده است.`,
      );
    } catch (error) {
      setWatchlistRefreshError(error instanceof Error ? error.message : "خطای نامشخص هنگام دریافت snapshot بازار");
    } finally {
      setWatchlistRefreshing(false);
    }
  };

  refreshWatchlistSnapshotRef.current = refreshWatchlistSnapshot;

  useEffect(() => {
    let mounted = true;
    const loadHistory = async () => {
      const current = await AsyncStorage.getItem(MONITOR_HISTORY_STORAGE_KEY);
      const raw = current ?? await AsyncStorage.getItem(LEGACY_FMLI_HISTORY_STORAGE_KEY);
      if (!mounted) return;
      if (raw) {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const legacy = parsed.filter((item): item is SymbolObservation =>
              Boolean(item) && typeof item === "object" && typeof (item as SymbolObservation).receivedAt === "string" &&
              normalizeTickerSymbol((item as SymbolObservation).symbol) === normalizeTickerSymbol(FMLI_SYMBOL));
            setMonitorHistories({ [normalizeTickerSymbol(FMLI_SYMBOL)]: deduplicateObservationHistory(legacy).slice(-MONITOR_HISTORY_LIMIT) });
          } else if (parsed && typeof parsed === "object") {
            const restored: Record<string, SymbolObservation[]> = {};
            Object.entries(parsed as Record<string, unknown>).forEach(([key, value]) => {
              if (!Array.isArray(value)) return;
              const valid = value.filter((item): item is SymbolObservation =>
                Boolean(item) && typeof item === "object" && typeof (item as SymbolObservation).receivedAt === "string" &&
                typeof (item as SymbolObservation).symbol === "string");
              if (valid.length) restored[normalizeTickerSymbol(key)] = deduplicateObservationHistory(valid).slice(-MONITOR_HISTORY_LIMIT);
            });
            setMonitorHistories(restored);
          }
        } catch { setMonitorStatus("تاریخچه ذخیره‌شده قابل خواندن نبود؛ پایش با نمونه جدید آغاز می‌شود."); }
      }
      setMonitorHistoryLoaded(true);
    };
    void loadHistory().catch(() => { if (mounted) { setMonitorStatus("خواندن تاریخچه پایش ناموفق بود."); setMonitorHistoryLoaded(true); } });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!monitorHistoryLoaded) return;
    void AsyncStorage.setItem(MONITOR_HISTORY_STORAGE_KEY, JSON.stringify(monitorHistories))
      .catch(() => setMonitorStatus("ذخیره تاریخچه نمادها ناموفق بود."));
  }, [monitorHistories, monitorHistoryLoaded]);

  useEffect(() => {
    if (!monitoringEnabled) return;
    const run = () => { if (AppState.currentState === "active") void refreshWatchlistSnapshotRef.current(); };
    run();
    const timer = setInterval(run, MONITOR_INTERVAL_MS);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") run(); });
    setMonitorStatus(`پایش ${monitorTargetSymbols.length} نماد انتخاب‌شده فعال است؛ هر ۵ دقیقه هنگام بازبودن برنامه نمونه دریافت می‌شود.`);
    return () => { clearInterval(timer); subscription.remove(); };
  }, [monitoringEnabled, monitorTargetSymbols.join("|")]);

  const monitorAssessment = useMemo(() => {
    const current = monitorHistory.length ? monitorHistory[monitorHistory.length - 1] : null;
    return assessSymbolMonitor(current, monitorHistory.slice(0, -1));
  }, [monitorHistory]);

  const applyMonitorSymbol = () => {
    const normalized = normalizeWatchlistSymbol(monitorSymbolInput);
    if (!normalized) {
      setMonitorStatus("نماد واردشده معتبر نیست.");
      return;
    }
    setMonitorSymbol(normalized);
    setMonitorSymbolInput(normalized);
    setMonitorStatus(`نماد پایش به ${normalized} تغییر کرد؛ تاریخچه قبلی هر نماد جداگانه حفظ می‌شود.`);
  };

  const copyMonitorReport = async () => {
    const report = monitorTargetSymbols.map((symbol) => {
      const key = normalizeTickerSymbol(symbol);
      const history = monitorHistories[key] ?? [];
      const current = history.length ? history[history.length - 1] : null;
      const assessment = assessSymbolMonitor(current, history.slice(0, -1));
      return buildSymbolMonitorReport(symbol, history, assessment);
    }).join("\n\n" + "=".repeat(48) + "\n\n");
    try {
      await Clipboard.setStringAsync(report);
      const sampleCount = monitorTargetSymbols.reduce((sum, symbol) => sum + (monitorHistories[normalizeTickerSymbol(symbol)] ?? []).length, 0);
      setMonitorStatus(`گزارش ${monitorTargetSymbols.length} نماد و ${sampleCount} نمونه کپی شد.`);
    } catch {
      setMonitorStatus("کپی گزارش ناموفق بود؛ دوباره تلاش کنید.");
    }
  };

  const runPairedSampling = async () => {
    setSampling(true);
    setSamplingStatus("در حال دریافت داده اولیه و انتخاب ۲۰ نماد مشترک...");
    setSamplingReport("");
    setSamplingSummary("");
    const tseSource = SOURCES[0];
    const marketSource = SOURCES[2];
    const firstStartedAt = Date.now();
    const firstPair = await Promise.all([
      fetchSamplingSource(tseSource),
      fetchSamplingSource(marketSource),
    ]);
    const [firstTse, firstMarket] = firstPair;
    const sessionAssessment = assessIranMarketSession(new Date());
    const report: Record<string, unknown> = {
      test: "paired_marketwatch_sampling",
      market_session_assessment: sessionAssessment,
      app_version: APP_VERSION,
      generated_at_utc: new Date().toISOString(),
      duration_seconds: 300,
      interval_seconds: 60,
      planned_rounds: 6,
      symbols_fixed_for_entire_run: [],
      interpretation:
        "Phone retrieval timestamps are not source-provided per-instrument timestamps. Differences alone do not prove either source is wrong.",
      snapshots: [],
      initial_sources: firstPair.map(({ rows, ...summary }) => summary),
    };

    const unavailableSources = firstPair.filter(
      (source) => source.status !== "ok" || source.rows.length === 0,
    );
    if (unavailableSources.length > 0) {
      report.status = "source_unavailable";
      report.error = "Paired sampling did not start because one or both sources failed to return usable rows.";
      report.failed_sources = unavailableSources.map((source) => ({
        source: source.source,
        status: source.status,
        http_status: source.http_status ?? null,
        error: source.error ?? null,
        record_count: source.record_count ?? 0,
      }));
      const serialized = JSON.stringify(report, null, 2);
      setSamplingReport(serialized);
      setSamplingSummary(buildCompactSamplingSummary(report));
      setSamplingStatus("نمونه‌برداری شروع نشد؛ علت در خلاصه و گزارش فنی ثبت شد.");
      setSampling(false);
      return;
    }

    const tseMap = uniqueSamplingRows(firstTse.rows, "instrumentName");
    const marketMap = uniqueSamplingRows(firstMarket.rows, "lva");
    const symbols = [...tseMap.keys()]
      .filter((symbol) => marketMap.has(symbol))
      .sort()
      .slice(0, 20);

    report.symbols_fixed_for_entire_run = symbols;

    if (symbols.length !== 20) {
      report.status = "selection_failed";
      report.error = `Both sources returned usable rows, but only ${symbols.length} unambiguous common symbols were available; 20 required.`;
      report.selection_diagnostics = {
        unique_tse_symbols: tseMap.size,
        unique_tsetmc_symbols: marketMap.size,
        common_unambiguous_symbols: symbols.length,
        required_symbols: 20,
      };
      const serialized = JSON.stringify(report, null, 2);
      setSamplingReport(serialized);
      setSamplingSummary(buildCompactSamplingSummary(report));
      setSamplingStatus(`نمونه‌برداری شروع نشد؛ فقط ${symbols.length} نماد مشترک یکتا پیدا شد.`);
      setSampling(false);
      return;
    }

    const snapshots: Record<string, unknown>[] = [];
    let currentPair = firstPair;
    for (let round = 0; round < 6; round += 1) {
      if (round > 0) {
        const target = firstStartedAt + round * 60000;
        const waitMs = Math.max(0, target - Date.now());
        setSamplingStatus(`نمونه‌برداری ${round + 1} از ۶؛ در حال انتظار/دریافت...`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        currentPair = await Promise.all([
          fetchSamplingSource(tseSource),
          fetchSamplingSource(marketSource),
        ]);
      }
      const [tseResult, marketResult] = currentPair;
      const failedRoundSources = currentPair.filter((source) => source.status !== "ok" || source.rows.length === 0);
      if (failedRoundSources.length > 0) {
        report.status = "source_unavailable";
        report.error = "A source failed during paired sampling; incomplete rounds must not be interpreted as zero changes.";
        report.failed_sources = failedRoundSources.map((source) => ({
          source: source.source,
          status: source.status,
          http_status: source.http_status ?? null,
          error: source.error ?? null,
          record_count: source.record_count ?? 0,
          failed_round: round + 1,
        }));
        report.snapshots = snapshots;
        report.stopped_after_round = round;
        report.completed_at_utc = new Date().toISOString();
        const serialized = JSON.stringify(report, null, 2);
        setSamplingReport(serialized);
        setSamplingSummary(buildCompactSamplingSummary(report));
        setSamplingStatus("آزمون متوقف شد؛ خطای منبع در یکی از دورها ثبت شد.");
        setSampling(false);
        return;
      }
      const currentTseMap = uniqueSamplingRows(tseResult.rows, "instrumentName");
      const currentMarketMap = uniqueSamplingRows(marketResult.rows, "lva");
      const missingSymbols = symbols.filter((symbol) => !currentTseMap.has(symbol) || !currentMarketMap.has(symbol));
      if (missingSymbols.length > 0) {
        report.status = "symbol_set_changed";
        report.error = "One or more fixed symbols disappeared from a source during sampling.";
        report.missing_symbols = missingSymbols;
        report.snapshots = snapshots;
        report.stopped_after_round = round;
        report.completed_at_utc = new Date().toISOString();
        const serialized = JSON.stringify(report, null, 2);
        setSamplingReport(serialized);
        setSamplingSummary(buildCompactSamplingSummary(report));
        setSamplingStatus("آزمون متوقف شد؛ نمادهای ثابت در هر دو منبع حاضر نبودند.");
        setSampling(false);
        return;
      }
      const symbolRows = symbols.map((symbol) => {
        const tseRow = currentTseMap.get(symbol);
        const marketRow = currentMarketMap.get(symbol);
        return {
          normalized_symbol: symbol,
          present_in_tse: Boolean(tseRow),
          present_in_tsetmc: Boolean(marketRow),
          tse: samplingValues(tseRow, "TSE"),
          tsetmc: samplingValues(marketRow, "TSETMC"),
        };
      });
      snapshots.push({
        round: round + 1,
        scheduled_offset_seconds: round * 60,
        pair_collected_at_utc: new Date().toISOString(),
        sources: [
          (({ rows, ...summary }) => summary)(tseResult),
          (({ rows, ...summary }) => summary)(marketResult),
        ],
        symbols: symbolRows,
      });
      setSamplingStatus(`نمونه‌برداری ${round + 1} از ۶ انجام شد.`);
    }

    report.status = "completed";
    report.snapshots = snapshots;
    report.timestamp_evidence = summarizeSamplingTimestampEvidence(snapshots);
    report.completed_at_utc = new Date().toISOString();
    const serialized = JSON.stringify(report, null, 2);
    setSamplingReport(serialized);
    setSamplingSummary(buildCompactSamplingSummary(report));
    setSamplingStatus("آزمایش ۵ دقیقه‌ای کامل شد؛ خلاصه و گزارش فنی آماده کپی‌اند.");
    setSampling(false);
  };

  const copySamplingSummary = async () => {
    if (!samplingSummary) return;
    await Clipboard.setStringAsync(samplingSummary);
    setCopyStatus("خلاصه کوتاه کپی شد؛ برای ارسال در چت آماده است.");
  };

  const copySamplingReport = async () => {
    if (!samplingReport) return;
    await Clipboard.setStringAsync(samplingReport);
    setCopyStatus("گزارش کامل فنی کپی شد.");
  };

  const runProbe = async () => {
    setLoading(true);
    setResults([]);
    const checked = await Promise.all(SOURCES.map(probeSource));
    const marketWatchSnapshot = checked.find((item) => item.endpoint.includes("GetMarketWatch"));
    const normalizedSymbolRows = marketWatchSnapshot?.status === "reachable" && Array.isArray(marketWatchSnapshot.comparison_rows)
      ? normalizeMarketWatchRows(marketWatchSnapshot.comparison_rows)
      : [];
    setMarketRows(normalizedSymbolRows);
    if (normalizedSymbolRows.some((row) => row.symbol)) setMarketSnapshotReceivedAt(new Date().toLocaleString("fa-IR"));
    setSelectedSymbol(null);
    const auxiliaryTimeDiagnostics = await probeAuxiliaryTimeEndpoints();
    const tseProbe = checked.find((item) => item.endpoint.includes("MarketWatchCash"));
    if (tseProbe) {
      tseProbe.quality_notes = [
        ...(tseProbe.quality_notes ?? []),
        ...auxiliaryTimeDiagnostics,
        "هشدار: این endpointها ساعت سرور یا وضعیت جلسه بازار را نشان می‌دهند؛ timestamp اختصاصی هر ردیف MarketWatch نیستند و به‌تنهایی تازگی قیمت نمادها را اثبات نمی‌کنند.",
      ];
    }
    const marketWatchProbe = checked.find((item) => item.endpoint.includes("GetMarketWatch"));
    if (
      tseProbe &&
      marketWatchProbe &&
      tseProbe.status === "reachable" &&
      marketWatchProbe.status === "reachable" &&
      Array.isArray(tseProbe.comparison_rows) &&
      tseProbe.comparison_rows.length > 0 &&
      Array.isArray(marketWatchProbe.comparison_rows) &&
      marketWatchProbe.comparison_rows.length > 0
    ) {
      const match = matchMarketSymbols(tseProbe.symbol_keys ?? [], marketWatchProbe.symbol_keys ?? []);
      marketWatchProbe.symbol_match_diagnostics = match.notes;
      const parity = compareTseMarketWatch(tseProbe.comparison_rows ?? [], marketWatchProbe.comparison_rows ?? []);
      const identityCheck = buildIdentityCandidates(
        tseProbe.comparison_rows ?? [],
        marketWatchProbe.comparison_rows ?? [],
        5,
      );
      const identityResults = await Promise.all(identityCheck.candidates.map(probeInstrumentIdentity));
      marketWatchProbe.identity_diagnostics = [
        ...identityCheck.notes,
        ...identityResults,
      ];
      marketWatchProbe.quality_notes = [
        ...(marketWatchProbe.quality_notes ?? []),
        ...match.notes,
        ...identityCheck.notes,
        ...identityResults,
        "مقایسه بین‌منبعی فیلدها:",
        ...parity,
      ];
      delete tseProbe.comparison_rows;
      delete marketWatchProbe.comparison_rows;
    } else if (marketWatchProbe) {
      const reason =
        tseProbe?.status !== "reachable"
          ? "مقایسه بین‌منبعی انجام نشد؛ منبع TSE داده معتبر برنگرداند."
          : marketWatchProbe.status !== "reachable"
            ? "مقایسه بین‌منبعی انجام نشد؛ دیده‌بان کامل TSETMC در این نوبت در دسترس نبود (وضعیت: " + marketWatchProbe.status + "، HTTP: " + (marketWatchProbe.http_status ?? "نامشخص") + ")."
            : "مقایسه بین‌منبعی انجام نشد؛ یکی از دو منبع ردیف قابل‌مقایسه نداشت.";
      marketWatchProbe.symbol_match_diagnostics = [reason];
      marketWatchProbe.quality_notes = [...(marketWatchProbe.quality_notes ?? []), reason];
    }
    const indexProbe = checked.find((item) => item.endpoint.includes("SelectedIndexes"));
    if (indexProbe?.index_code) {
      const dateCheck = await probeIndexHistory(indexProbe.index_code);
      let referenceTime: string | null = null;
      let referenceValue: number | null = null;
      try {
        const referenceRow = indexProbe.sample_records?.[0]
          ? JSON.parse(indexProbe.sample_records[0]) as Record<string, unknown>
          : null;
        if (referenceRow) {
          referenceTime = String(referenceRow.hEven ?? "").replace(/\D/g, "").padStart(6, "0");
          referenceValue = numericValue(referenceRow.xDrNivJIdx004);
        }
      } catch {
        referenceTime = null;
        referenceValue = null;
      }
      const liveCheck = await probeIndexLastDay(indexProbe.index_code, referenceTime, referenceValue);
      indexProbe.live_index_status = liveCheck.status;
      indexProbe.live_index_http_status = liveCheck.httpStatus;
      indexProbe.live_index_records = liveCheck.recordCount;
      indexProbe.live_index_date = liveCheck.sourceDate;
      indexProbe.live_index_time = liveCheck.sourceTime;
      indexProbe.live_index_value = liveCheck.indexValue;
      indexProbe.live_index_error = liveCheck.error;
      const snapshotRecency = assessSnapshotRecency(liveCheck.sourceDate, liveCheck.sourceTime, Date.now());
      indexProbe.snapshot_recency_status = snapshotRecency.status;
      indexProbe.snapshot_age_seconds = snapshotRecency.ageSeconds;
      const recencyText = snapshotRecency.status === "recent"
        ? "snapshot شاخص در زمان دریافت حداکثر ۱۵ دقیقه عمر داشت"
        : snapshotRecency.status === "older"
          ? "snapshot شاخص هنگام دریافت بیش از ۱۵ دقیقه عمر داشت"
          : snapshotRecency.status === "future"
            ? "زمان snapshot شاخص نسبت به ساعت دستگاه در آینده قرار دارد؛ ساعت دستگاه یا منبع باید بررسی شود"
            : "تازگی snapshot شاخص قابل محاسبه نیست؛ تاریخ/ساعت معتبر در دسترس نبود";
      indexProbe.quality_notes = [
        ...(indexProbe.quality_notes ?? []),
        `${recencyText}. این فقط سن snapshot شاخص را می‌سنجد و به معنی زنده‌بودن کل بازار یا نمادها نیست.`,
      ];
      indexProbe.date_check_status = dateCheck.status;
      indexProbe.date_check_http_status = dateCheck.httpStatus;
      indexProbe.date_check_records = dateCheck.recordCount;
      indexProbe.date_check_timestamp = dateCheck.sourceDate;
      indexProbe.date_check_error = dateCheck.error;
      if (dateCheck.status === "date_found" && dateCheck.sourceDate) {
        indexProbe.quality_notes = [
          ...(indexProbe.quality_notes ?? []).filter((note) => !note.includes("تاریخ dEven ناموجود")),
          `آخرین تاریخ موجود در endpoint تاریخچه: ${dateCheck.sourceDate}؛ این فقط وجود رکورد تاریخی را نشان می‌دهد و تازگی شاخص را تأیید نمی‌کند.`,
        ];
      } else {
        indexProbe.quality_notes = [
          ...(indexProbe.quality_notes ?? []),
          `تاریخ معتبر در endpoint تاریخچه پیدا نشد: ${dateCheck.error ?? dateCheck.status}. تازگی داده همچنان تأییدنشده است.`,
        ];
      }
      if (liveCheck.status === "matched") {
        indexProbe.quality_notes = [
          ...(indexProbe.quality_notes ?? []),
          "مقدار و ساعت دو endpoint شاخص با هم تطبیق دارند؛ این تطبیق به‌تنهایی تازگی واقعی بازار یا زنده‌بودن داده را ثابت نمی‌کند.",
        ];
      }
    } else if (indexProbe) {
      indexProbe.quality_notes = [
        ...(indexProbe.quality_notes ?? []),
        "کد شاخص برای بررسی تاریخچه روزانه پیدا نشد؛ تازگی داده تأییدنشده است.",
      ];
    }
    setResults(checked);
    setTestedAt(new Date().toLocaleString("fa-IR"));
    setLoading(false);
  };

  const reachable = results.filter((item) => item.status === "reachable").length;

  const copyDiagnosticReport = async () => {
    const lines = [
      "SADI TRADER AI - Diagnostic Report",
      `App version: ${APP_VERSION}`,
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
      lines.push(`Valid normalized records: ${item.valid_record_count ?? "N/A"}`);
      lines.push(`Source date: ${item.source_timestamp ?? "Not provided / not validated"}`);
      if (item.date_check_status) {
        lines.push(`Index history date check: ${item.date_check_status}`);
        lines.push(`Index history HTTP: ${item.date_check_http_status ?? "N/A"}`);
        lines.push(`Index history records: ${item.date_check_records ?? "N/A"}`);
        lines.push(`Index history source date: ${item.date_check_timestamp ?? "Not verified"}`);
        lines.push(`Live index endpoint status: ${item.live_index_status ?? "Not checked"}`);
        lines.push(`Live index HTTP: ${item.live_index_http_status ?? "N/A"}`);
        lines.push(`Live index records: ${item.live_index_records ?? "N/A"}`);
        lines.push(`Live index source date/time: ${item.live_index_date ?? "Not verified"} ${item.live_index_time ?? ""}`);
        lines.push(`Live index value: ${item.live_index_value ?? "N/A"}`);
        lines.push(`Index snapshot recency: ${item.snapshot_recency_status ?? "unknown"}`);
        lines.push(`Index snapshot age: ${item.snapshot_age_seconds ?? "unknown"} seconds`);
        if (item.live_index_error) lines.push(`Live index error: ${item.live_index_error}`);
        if (item.date_check_error) lines.push(`Index history error: ${item.date_check_error}`);
      }
      item.quality_notes?.forEach((note) => lines.push(`Data quality: ${note}`));
      item.field_diagnostics?.forEach((field) => lines.push(`Raw field diagnostics: ${field}`));
      item.symbol_match_diagnostics?.forEach((line) => lines.push(`TSE / MarketWatch symbol match: ${line}`));
      item.identity_diagnostics?.forEach((line) => lines.push(`Instrument identity: ${line}`));
      if (item.normalized_samples?.length) {
        lines.push("Normalized preview:");
        item.normalized_samples.forEach((sample) => lines.push(sample));
      }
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
    const userNote = feedback.trim();
    const looksLikePastedReport =
      userNote.startsWith("SADI TRADER AI - Diagnostic Report") ||
      userNote.includes("Diagnostic Report") ||
      userNote.includes("Summary:") && userNote.includes("Endpoint:");
    lines.push(
      "User feedback:",
      looksLikePastedReport
        ? "A full diagnostic report was pasted into this field; duplicate report text omitted."
        : userNote || "Not provided",
    );
    lines.push("", "Note: Network response does not prove market-data freshness or tradability. No orders are placed.");
    await Clipboard.setStringAsync(lines.join("\n"));
    setCopyStatus("گزارش کپی شد؛ آن را همین‌جا برای تحلیل ارسال کنید.");
  };

  const attentionItems = useMemo(
    () => rankMarketAttention(marketRows),
    [marketRows],
  );
  const opportunityResearchItems = useMemo(
    () => buildOpportunityResearch(
      monitorTargetSymbols.map((symbol) => ({
        symbol,
        row: null,
        history: monitorHistories[normalizeTickerSymbol(symbol)] ?? [],
      })),
      marketRows,
    ),
    [monitorTargetSymbols, monitorHistories, marketRows],
  );
  const copyOpportunityResearchReport = async () => {
    try {
      await Clipboard.setStringAsync(buildOpportunityResearchReport(opportunityResearchItems));
      setMonitorStatus(`گزارش ارزیابی ${opportunityResearchItems.length} نماد کپی شد؛ امتیازها اولویت بررسی هستند، نه سیگنال معامله.`);
    } catch {
      setMonitorStatus("کپی گزارش ارزیابی فرصت ناموفق بود؛ دوباره تلاش کنید.");
    }
  };
  const watchlistInsights = useMemo(
    () => buildWatchlistInsights(watchlist, marketRows),
    [watchlist, marketRows],
  );
  const normalizedSymbolQuery = useMemo(
    () => normalizeTickerSymbol(symbolQuery),
    [symbolQuery],
  );
  const visibleAttentionItems = useMemo(
    () => filterMarketAttention(attentionItems, symbolFilter)
      .filter(({ row }) => row.symbol && (!normalizedSymbolQuery ||
        normalizeTickerSymbol(row.symbol).includes(normalizedSymbolQuery)))
      .slice(0, 150),
    [attentionItems, symbolFilter, normalizedSymbolQuery],
  );

  useEffect(() => {
    setVisibleSymbolCount(10);
  }, [symbolFilter, normalizedSymbolQuery]);

  useEffect(() => {
    if (activeTab !== "symbols" || visibleSymbolCount >= visibleAttentionItems.length) return;
    const timer = setTimeout(() => {
      setVisibleSymbolCount((count) => Math.min(count + 10, visibleAttentionItems.length));
    }, 80);
    return () => clearTimeout(timer);
  }, [activeTab, visibleSymbolCount, visibleAttentionItems.length]);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.container, (activeTab === "agah" || activeTab === "sources") && styles.agahContainer]}>
        <TabNavigation activeTab={activeTab} onSelect={handleTabSelect} onResetSelectedSymbol={setSelectedSymbol} />

        <ScrollView contentContainerStyle={styles.pageContainer} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {activeTab === "sources" ? (
          <PublicMarketSourcesBrowser />
        ) : activeTab === "agah" ? (
          <AgahBrowser
            initialPages={agahPageSnapshots}
            onPageRead={setAgahPageSnapshots}
            onSnapshotCaptured={handleAgahSnapshotCaptured}
            orderFlowSnapshots={orderFlowSnapshots}
            onAnalyze={(question, pages) => { void handleAskOfflineAssistant(question, pages); }}
            canAnalyze={Boolean(offlineModelStatus?.loaded) && !assistantBusy}
            analysisBusy={assistantBusy}
            analysisResult={assistantAnswer || offlineModelError}
            onClear={() => { setAgahPageSnapshots([]); setOrderFlowSnapshots([]); setAssistantAnswer(""); setOfflineModelError(""); }}
          />
        ) : activeTab === "radar" ? (
          <View style={styles.screen}>
            <Text style={styles.eyebrow}>SADI / QUANTITATIVE MARKET RADAR</Text>
            <Text style={styles.sectionTitle}>رادار هوشمند بازار</Text>
            <Text style={styles.subtitle}>پایش چندمنبعی، تحلیل چندافقی و مدیریت ریسک</Text>

            <View style={styles.dashboardHero}>
              <Text style={styles.dashboardHeroLabel}>وضعیت موتور هوشمند</Text>
              <Text style={styles.dashboardHeroValue}>حالت توسعه ایمن</Text>
              <Text style={styles.dashboardHeroHint}>
                موتورهای محاسباتی و کنترل کیفیت در حال تکمیل‌اند. تا تأیید داده زنده، هویت نماد و تاریخچه، هیچ پیشنهاد معاملاتی قطعی نمایش داده نمی‌شود.
              </Text>
              <View style={styles.radarStatusPill}>
                <View style={styles.radarStatusDot} />
                <Text style={styles.radarStatusText}>بدون ارسال سفارش · فقط تحلیل و هشدار دستی</Text>
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>موتور ارزیابی فرصت نمادهای منتخب</Text>
                <Text style={styles.radarStatusText}>{opportunityResearchItems.filter((item) => item.researchPriorityScore !== null).length} از {opportunityResearchItems.length} رتبه‌پذیر</Text>
              </View>
              <Text style={styles.detail}>امتیاز ۰ تا ۱۰۰ فقط اولویت بررسی نسبی در میان نمادهای منتخب است؛ پیش‌بینی سود یا توصیه خرید/فروش نیست.</Text>
              {marketRows.length === 0 ? (
                <Text style={styles.warningText}>{symbolsLoading ? "در حال دریافت snapshot بازار برای ارزیابی نمادها..." : symbolsLoadError || "برای محاسبه رتبه، snapshot بازار هنوز دریافت نشده است."}</Text>
              ) : null}
              <TouchableOpacity accessibilityRole="button" disabled={symbolsLoading} onPress={() => { setSymbolsLoadError(""); setSymbolsReloadKey((current) => current + 1); }} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>{symbolsLoading ? "در حال دریافت داده..." : "به‌روزرسانی داده ارزیابی"}</Text>
              </TouchableOpacity>
              {opportunityResearchItems.map((item) => (
                <View key={normalizeTickerSymbol(item.symbol)} style={styles.watchlistInsightCard}>
                  <View style={styles.watchlistInsightHeader}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={styles.watchlistSymbol}>{item.symbol}</Text>
                      <Text style={styles.watchlistMeta}>
                        {item.researchPriorityScore === null
                          ? item.status === "ambiguous" ? "هویت مبهم · امتیاز مسدود" : item.status === "missing" ? "در snapshot پیدا نشد" : "داده ناکافی"
                          : `اولویت بررسی ${formatMarketNumber(item.researchPriorityScore)} از ۱۰۰ · رتبه ${item.rank}`}
                      </Text>
                    </View>
                    <Text style={styles.symbolMetricValue}>{item.researchPriorityScore === null ? "—" : `${formatMarketNumber(item.researchPriorityScore)}٪`}</Text>
                  </View>
                  <View style={{ height: 6, backgroundColor: "#292929", borderRadius: 4, overflow: "hidden" }}>
                    <View style={{ height: 6, width: item.researchPriorityScore === null ? "0%" : `${item.researchPriorityScore}%`, backgroundColor: "#d4af37" }} />
                  </View>
                  <Text style={styles.watchlistMeta}>سطح اطمینان: {item.confidence === "limited" ? "محدود" : item.confidence === "low" ? "پایین" : "ناکافی"} · پوشش وزن شواهد: {item.evidenceCoveragePct}٪</Text>
                  {item.reasons.map((reason, index) => <Text key={index} style={styles.detail}>• {reason}</Text>)}
                  <Text style={styles.warningText}>معامله: مسدود؛ timestamp معتبر، کندل‌های درون‌روزی و دفتر سفارش تأییدشده برای این ارزیابی کامل نیست.</Text>
                </View>
              ))}
              <Text style={styles.warningText}>این رتبه‌بندی با داده همین snapshot تغییر می‌کند. تا وقتی تازگی منبع و هویت ابزار مستقل تأیید نشده، امتیاز نباید مبنای سفارش قرار گیرد.</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => { void copyOpportunityResearchReport(); }} style={styles.copyButton}>
                <Text style={styles.copyButtonText}>کپی گزارش کامل ارزیابی همه نمادها</Text>
              </TouchableOpacity>
            </View>

            <InstrumentIntelligencePanel
              symbol={selectedSymbol?.symbol ?? watchlist[0] ?? ""}
              insCode={selectedSymbol?.instrumentCode ?? marketRows.find((row) => normalizeTickerSymbol(row.symbol) === normalizeTickerSymbol(selectedSymbol?.symbol ?? watchlist[0] ?? ""))?.instrumentCode ?? null}
              expectedInstrumentId={selectedSymbol?.isin ?? marketRows.find((row) => normalizeTickerSymbol(row.symbol) === normalizeTickerSymbol(selectedSymbol?.symbol ?? watchlist[0] ?? ""))?.isin ?? null}
              onEvidence={setInstrumentIntelligence}
            />

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>دستیار هوشمند آفلاین</Text>
                <Text style={styles.radarStatusText}>{offlineModelStatus?.loaded ? "در حافظه" : offlineModelStatus?.downloaded ? "دانلود شده" : "نصب نشده"}</Text>
              </View>
              <Text style={styles.detail}>مدل Qwen3 1.7B · نسخه فشرده Q4_K_M · حجم حدود {OFFLINE_MODEL.sizeLabel}</Text>
              <Text style={styles.warningText}>دانلود فقط با لمس دکمه شما آغاز می‌شود. پس از دانلود، برای پاسخ‌گویی آفلاین باید مدل در حافظه بارگذاری شود.</Text>
              {offlineModelBusy ? (
                <Text style={styles.radarStatusText}>{offlineModelProgress > 0 ? `دانلود: ${offlineModelProgress}٪` : "در حال آماده‌سازی مدل..."}</Text>
              ) : null}
              {offlineModelStatus?.loaded ? (
                <TouchableOpacity accessibilityRole="button" onPress={handleUnloadOfflineModel} style={styles.secondaryButton} disabled={offlineModelBusy}>
                  <Text style={styles.secondaryButtonText}>آزادسازی حافظه مدل</Text>
                </TouchableOpacity>
              ) : offlineModelStatus?.downloaded ? (
                <TouchableOpacity accessibilityRole="button" onPress={handleLoadOfflineModel} style={[styles.button, offlineModelBusy && styles.buttonDisabled]} disabled={offlineModelBusy}>
                  <Text style={styles.buttonText}>بارگذاری مدل روی گوشی</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity accessibilityRole="button" onPress={handleDownloadOfflineModel} style={[styles.button, offlineModelBusy && styles.buttonDisabled]} disabled={offlineModelBusy}>
                  <Text style={styles.buttonText}>دانلود مدل آفلاین · {OFFLINE_MODEL.sizeLabel}</Text>
                </TouchableOpacity>
              )}
              {offlineModelError ? <Text style={styles.error}>{offlineModelError}</Text> : null}
              <Text style={styles.watchlistMeta}>مجوز: {OFFLINE_MODEL.license} · بررسی رمزنگاری SHA-256 فایل هنوز انجام نمی‌شود.</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>پرسش از دستیار</Text>
              <TextInput
                value={assistantQuestion}
                onChangeText={setAssistantQuestion}
                placeholder="مثلاً وضعیت واچ‌لیست من را توضیح بده."
                placeholderTextColor="#77736a"
                multiline
                style={styles.feedbackInput}
              />
              <TouchableOpacity accessibilityRole="button" onPress={() => { void handleAskOfflineAssistant(); }} disabled={!offlineModelStatus?.loaded || assistantBusy || !assistantQuestion.trim()} style={[styles.button, (!offlineModelStatus?.loaded || assistantBusy || !assistantQuestion.trim()) && styles.buttonDisabled]}>
                <Text style={styles.buttonText}>{assistantBusy ? "در حال تحلیل..." : "پرسش آفلاین"}</Text>
              </TouchableOpacity>
              {assistantAnswer ? <Text style={styles.noticeText}>{assistantAnswer}</Text> : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>گزارش‌گر عملکرد رادار AI</Text>
              <Text style={styles.detail}>ثبت زمان بارگذاری مدل، زمان اولین توکن، مدت پاسخ‌گویی، تعداد و سرعت توکن‌ها و خطاهای موتور. متن سؤال و پاسخ ذخیره نمی‌شود.</Text>
              <Text style={styles.radarEvidenceState}>رویدادهای ذخیره‌شده: {aiPerformanceEvents.length}</Text>
              {aiPerformanceEvents.slice(0, 4).map((event) => (
                <View key={event.id} style={styles.radarEvidenceRow}>
                  <Text style={styles.detail}>{event.error ?? (event.durationMs !== undefined ? `${event.durationMs} ms` : event.status)}</Text>
                  <Text style={styles.radarEvidenceState}>{event.type === "model_load" ? "بارگذاری مدل" : event.type === "inference" ? "پاسخ‌گویی AI" : "هشدار عملکرد"} · {event.status}</Text>
                </View>
              ))}
              <Text style={styles.watchlistMeta}>{aiPerformanceStatus}</Text>
              <TouchableOpacity accessibilityRole="button" onPress={copyAiPerformanceReport} style={styles.copyButton}>
                <Text style={styles.copyButtonText}>کپی گزارش کامل عملکرد (JSON)</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>داده مستقیم TSETMC</Text>
              <Text style={styles.detail}>قیمت، بهترین سفارش‌های خرید/فروش، تاریخچه روزانه و حجم خرید/فروش حقیقی و حقوقی</Text>
              <TextInput
                value={tsetmcInsCode}
                onChangeText={setTsetmcInsCode}
                placeholder={marketRows.find((row) => row.symbol === watchlist[0])?.instrumentCode ? `کد ابزار واچ‌لیست: ${marketRows.find((row) => row.symbol === watchlist[0])?.instrumentCode}` : "کد عددی ابزار TSETMC"}
                placeholderTextColor="#77736a"
                style={styles.watchlistInput}
                keyboardType="number-pad"
              />
              <TouchableOpacity accessibilityRole="button" onPress={handleTsetmcFetch} disabled={tsetmcBusy} style={[styles.button, tsetmcBusy && styles.buttonDisabled]}>
                <Text style={styles.buttonText}>{tsetmcBusy ? "در حال دریافت چهار مجموعه داده..." : "دریافت شواهد TSETMC"}</Text>
              </TouchableOpacity>
              {tsetmcEvidence ? (
                <View style={styles.notice}>
                  <Text style={styles.noticeTitle}>{tsetmcEvidence.quote.symbol || "نماد نامشخص"} · {tsetmcEvidence.status === "ready" ? "شواهد اولیه دریافت شد" : tsetmcEvidence.status === "blocked" ? "هویت نامعتبر" : "داده ناقص"}</Text>
                  <Text style={styles.noticeText}>آخرین قیمت: {tsetmcEvidence.quote.last?.toLocaleString("fa-IR") ?? "ناموجود"} · قیمت پایانی: {tsetmcEvidence.quote.close?.toLocaleString("fa-IR") ?? "ناموجود"}</Text>
                  <Text style={styles.noticeText}>بهترین خرید: {tsetmcEvidence.orderBook.bestBid?.toLocaleString("fa-IR") ?? "—"} · بهترین فروش: {tsetmcEvidence.orderBook.bestAsk?.toLocaleString("fa-IR") ?? "—"}</Text>
                  <Text style={styles.noticeText}>عمق خرید: {tsetmcEvidence.orderBook.bidDepth?.toLocaleString("fa-IR") ?? "—"} · عمق فروش: {tsetmcEvidence.orderBook.askDepth?.toLocaleString("fa-IR") ?? "—"}</Text>
                  <Text style={styles.noticeText}>کندل روزانه: {tsetmcEvidence.history.candles.length} · خالص حجم حقیقی: {tsetmcEvidence.clientType.individualNetVolume?.toLocaleString("fa-IR") ?? "ناموجود"}</Text>
                  <Text style={styles.watchlistMeta}>زمان منبع: {tsetmcEvidence.quote.sourceTimestampCandidate ?? "ناموجود"} · {tsetmcEvidence.quote.sourceTimestampStatus} · تاریخچه تعدیل‌شده نیست.</Text>
                </View>
              ) : null}
              {tsetmcError ? <Text style={styles.error}>{tsetmcError}</Text> : null}
              <Text style={styles.warningText}>دریافت مستقیم از CDN عمومی است؛ زمان منبع هنوز تأیید نشده و خروجی خام به‌تنهایی سیگنال خرید یا فروش نیست.</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>اطلاعیه‌ها و گزارش‌های کدال</Text>
              <Text style={styles.detail}>جستجوی مستقیم و فقط‌خواندنی از اتصال اینترنت گوشی؛ بدون دور زدن محدودیت یا کپچا.</Text>
              <TextInput
                value={codalSymbolInput}
                onChangeText={setCodalSymbolInput}
                placeholder={watchlist[0] ? `نماد، مثلاً ${watchlist[0]}` : "نماد بورسی، مثلاً فولاد"}
                placeholderTextColor="#77736a"
                style={styles.watchlistInput}
                autoCapitalize="none"
              />
              <TouchableOpacity accessibilityRole="button" onPress={handleCodalSearch} disabled={codalBusy} style={[styles.button, codalBusy && styles.buttonDisabled]}>
                <Text style={styles.buttonText}>{codalBusy ? "در حال دریافت..." : "جستجوی اطلاعیه‌های کدال"}</Text>
              </TouchableOpacity>
              {codalSearchResult ? (
                <Text style={styles.watchlistMeta}>نماد {codalSearchResult.symbol} · {codalSearchResult.total} اطلاعیه · دریافت {codalSearchResult.receivedAt}</Text>
              ) : null}
              {codalSearchResult?.letters.slice(0, 6).map((letter) => (
                <TouchableOpacity key={letter.tracingNo} accessibilityRole="button" onPress={() => handleReadCodalLetter(letter.tracingNo)} style={styles.radarHorizonRow}>
                  <View style={styles.radarHorizonCopy}>
                    <Text style={styles.cardTitle}>{letter.title || "اطلاعیه بدون عنوان"}</Text>
                    <Text style={styles.detail}>{letter.sentAt} · پیگیری {letter.tracingNo}</Text>
                  </View>
                  <View style={styles.radarHorizonPeriod}>
                    <Text style={styles.radarHorizonPeriodText}>خواندن</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {codalLetterDetail ? (
                <View style={styles.notice}>
                  <Text style={styles.noticeTitle}>{codalLetterDetail.reportTitle || codalLetterDetail.letter.title}</Text>
                  <Text style={styles.noticeText}>
                    دوره: {codalLetterDetail.periodMonths ?? "نامشخص"} ماه · پایان دوره: {codalLetterDetail.periodEnd || "نامشخص"} · {codalLetterDetail.audited === null ? "وضعیت حسابرسی نامشخص" : codalLetterDetail.audited ? "حسابرسی‌شده" : "حسابرسی‌نشده"}
                  </Text>
                  {codalLetterDetail.unitNote ? <Text style={styles.detail}>واحد ارقام: {codalLetterDetail.unitNote}</Text> : null}
                  {codalLetterDetail.tables.slice(0, 5).map((table, index) => (
                    <View key={`${codalLetterDetail.letter.tracingNo}-${index}`} style={styles.radarCodalTable}>
                      <Text style={styles.cardTitle}>{table.title}</Text>
                      {table.rows.slice(0, 8).map((line, rowIndex) => (
                        <Text key={rowIndex} style={styles.detail}>{line}</Text>
                      ))}
                    </View>
                  ))}
                  <Text style={styles.watchlistMeta}>برای پرسش از دستیار آفلاین، گزارش خوانده‌شده به زمینه تحلیل اضافه می‌شود.</Text>
                </View>
              ) : null}
              {codalError ? <Text style={styles.error}>{codalError}</Text> : null}
              <Text style={styles.warningText}>کدال ممکن است خارج از ایران یا هنگام استفاده از VPN غیرایرانی در دسترس نباشد. پاسخ ۴۲۹ باعث توقف درخواست‌های خودکار می‌شود.</Text>
            </View>

            <View style={styles.metricRow}>
              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>موتور تحلیل</Text>
                <Text style={styles.metricValue}>چندلایه</Text>
                <Text style={styles.detail}>روند، مومنتوم، نقدشوندگی و ریسک</Text>
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>سه افق نوسان‌گیری</Text>
                <Text style={styles.radarStatusText}>تحلیل مشروط به داده</Text>
              </View>
              {[
                { title: "کوتاه‌مدت", period: "۱ تا ۲ روز", detail: "کندل‌های ۱، ۵ و ۱۵ دقیقه‌ای + دفتر سفارش" },
                { title: "میان‌مدت", period: "۳ تا ۷ روز", detail: "روند روزانه، قدرت نسبی و حجم نسبی" },
                { title: "موجی", period: "۱ تا ۴ هفته", detail: "تاریخچه تعدیل‌شده، رژیم بازار و رویدادهای شرکتی" },
              ].map((item) => (
                <View key={item.title} style={styles.radarHorizonRow}>
                  <View style={styles.radarHorizonPeriod}>
                    <Text style={styles.radarHorizonPeriodText}>{item.period}</Text>
                  </View>
                  <View style={styles.radarHorizonCopy}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    <Text style={styles.detail}>{item.detail}</Text>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>کنترل کیفیت داده بازار</Text>
              <View style={styles.radarEvidenceRow}>
                <Text style={styles.radarEvidenceState}>در حال اعتبارسنجی</Text>
                <Text style={styles.detail}>قیمت نماد و timestamp منبع</Text>
              </View>
              <View style={styles.radarEvidenceRow}>
                <Text style={styles.radarEvidenceState}>آزمایشی</Text>
                <Text style={styles.detail}>دفتر سفارش و عمق خرید/فروش</Text>
              </View>
              <View style={styles.radarEvidenceRow}>
                <Text style={styles.radarEvidenceState}>در انتظار تاریخچه</Text>
                <Text style={styles.detail}>کندل‌ها و پهنای کل بازار</Text>
              </View>
              <Text style={styles.warningText}>
                داده کهنه، متناقض یا با شناسه نامطمئن از محاسبه فرصت حذف می‌شود؛ قیمت دریافت‌شده در گوشی جای timestamp واقعی منبع را نمی‌گیرد.
              </Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>لایه ریسک بازارهای جهانی</Text>
              <Text style={styles.detail}>S&P 500 · Nasdaq 100 · VIX · نفت برنت · طلا · USD/IRR · بازده اوراق ۱۰ساله آمریکا</Text>
              <Text style={styles.warningText}>موتور سنجش ریسک بین‌بازاری اضافه شده است؛ اتصال زنده این شاخص‌ها هنوز انجام نشده و فعلاً هیچ اثر زنده‌ای بر رتبه نمادها ندارد.</Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>هشدارهای خرید و فروش</Text>
              <View style={styles.radarEvidenceRow}>
                <Text style={styles.radarEvidenceState}>صدای مجزا آماده</Text>
                <Text style={styles.detail}>هشدار فرصت خرید</Text>
              </View>
              <View style={styles.radarEvidenceRow}>
                <Text style={styles.radarEvidenceState}>صدای مجزا آماده</Text>
                <Text style={styles.detail}>هشدار خروج و افزایش ریسک</Text>
              </View>
              <Text style={styles.warningText}>
                کانال‌ها و صداها تعریف شده‌اند؛ اتصال به سیگنال زنده و اعلان سروری هنگام بسته بودن برنامه هنوز تکمیل نشده است.
              </Text>
            </View>

            <View style={styles.notice}>
              <Text style={styles.noticeTitle}>اصل طراحی رادار</Text>
              <Text style={styles.noticeText}>
                اول صحت داده، بعد تحلیل، سپس ارزیابی ریسک و در نهایت هشدار. هوش مصنوعی فقط نتایج محاسبات قابل‌ردیابی را توضیح می‌دهد و اجازه ساختن قیمت یا سیگنال ندارد.
              </Text>
            </View>
          </View>
        ) : activeTab === "dashboard" ? (
          <View style={styles.screen}>
            <Text style={styles.eyebrow}>SADI / MARKET INTELLIGENCE</Text>
            <Text style={styles.title}>SADI TRADER AI</Text>
            <Text style={styles.subtitle}>مرکز کنترل و پایش شخصی بازار</Text>

            <View style={styles.dashboardHero}>
              <Text style={styles.dashboardHeroLabel}>وضعیت داده‌های بازار</Text>
              <Text style={styles.dashboardHeroValue}>
                {results.length === 0 ? "هنوز بررسی نشده" : reachable === results.length ? "اتصال منابع برقرار" : "نیازمند بررسی"}
              </Text>
              <Text style={styles.dashboardHeroHint}>
                تازگی قیمت نمادها همچنان نامشخص است؛ اتصال موفق به‌تنهایی به معنی داده زنده نیست.
              </Text>
            </View>

            <View style={styles.metricRow}>
              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>منابع پاسخ‌گو</Text>
                <Text style={styles.metricValue}>{results.length > 0 ? `${reachable} از ${results.length}` : "—"}</Text>
              </View>
              <View style={styles.metricCard}>
                <Text style={styles.metricLabel}>نمادهای منتخب</Text>
                <Text style={styles.metricValue}>{watchlist.length}</Text>
              </View>
            </View>

            <UnifiedWatchlistIntelligence
              watchlist={watchlist}
              histories={monitorHistories}
              agahPages={agahPageSnapshots}
              instrumentIntelligence={instrumentIntelligence}
              orderFlowSnapshots={orderFlowSnapshots}
              onSnapshot={(nextSnapshot) => {
                setMarketRows(nextSnapshot.rows);
                setMarketSnapshotReceivedAt(new Date(nextSnapshot.receivedAt).toLocaleString("fa-IR"));
                setSymbolsLoadError(nextSnapshot.status === "unavailable"
                  ? nextSnapshot.error || "داده آنلاین و cache در دسترس نیست."
                  : "");
              }}
            />

            <View style={styles.card}>
              <Text style={styles.cardTitle}>آخرین بررسی منابع</Text>
              <Text style={styles.detail}>{testedAt || "هنوز بررسی اتصال اجرا نشده است."}</Text>
              <Text style={styles.detail}>
                {results.length > 0
                  ? `${reachable} منبع از ${results.length} منبع در آخرین بررسی پاسخ معتبر داده‌اند.`
                  : "برای مشاهده وضعیت اتصال، بررسی منابع را از بخش عیب‌یابی اجرا کنید."}
              </Text>
              <Text style={styles.warningText}>
                این داشبورد قیمت لحظه‌ای یا سیگنال ساختگی نمایش نمی‌دهد و منطق دریافت داده بازار را اجرا یا تغییر نمی‌دهد.
              </Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => setActiveTab("diagnostics")} style={styles.button}>
                <Text style={styles.buttonText}>رفتن به بخش عیب‌یابی</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>واچ‌لیست من</Text>
              <Text style={styles.detail}>
                {watchlist.length > 0 ? `${watchlist.length} نماد در فهرست شخصی شما ذخیره شده است.` : "هنوز نمادی اضافه نکرده‌اید."}
              </Text>
              {watchlist.slice(0, 5).map((symbol) => (
                <View key={symbol} style={styles.watchlistPreviewRow}>
                  <Text style={styles.watchlistSymbol}>{symbol}</Text>
                  <Text style={styles.watchlistMeta}>منتخب شما</Text>
                </View>
              ))}
              <TouchableOpacity accessibilityRole="button" onPress={() => setActiveTab("watchlist")} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>مدیریت واچ‌لیست</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : activeTab === "watchlist" ? (
          <View style={styles.screen}>
            <Text style={styles.eyebrow}>PERSONAL MARKET LIST</Text>
            <Text style={styles.sectionTitle}>واچ‌لیست من</Text>
            <Text style={styles.subtitle}>نمادهای موردنظر را برای دسترسی سریع ذخیره کنید.</Text>

            <View style={styles.card}>
              <Text style={styles.feedbackLabel}>افزودن نماد</Text>
              <TextInput
                value={watchlistInput}
                onChangeText={setWatchlistInput}
                placeholder="مثلاً فملی یا فولاد"
                placeholderTextColor="#77736a"
                autoCapitalize="characters"
                autoCorrect={false}
                textAlign="right"
                returnKeyType="done"
                onSubmitEditing={handleAddWatchlistSymbol}
                style={styles.watchlistInput}
                editable={watchlistLoaded}
              />
              <TouchableOpacity
                accessibilityRole="button"
                disabled={!watchlistLoaded || !watchlistInput.trim()}
                onPress={handleAddWatchlistSymbol}
                style={[styles.button, (!watchlistLoaded || !watchlistInput.trim()) && styles.buttonDisabled]}
              >
                <Text style={styles.buttonText}>افزودن به واچ‌لیست</Text>
              </TouchableOpacity>
              <Text style={styles.detail}>{watchlistLoaded ? watchlistStatus : "در حال بارگذاری فهرست..."}</Text>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>رادار پایش نماد</Text>
                <Text style={styles.status}>{monitorTargetSymbols.length} نماد · {monitorHistory.length} نمونه نماد فعال</Text>
              </View>
              <Text style={styles.feedbackLabel}>نماد فعال برای مشاهده جزئیات (همراه با تمام نمادهای واچ‌لیست پایش می‌شود)</Text>
              <View style={styles.watchlistInputRow}>
                <TextInput
                  value={monitorSymbolInput}
                  onChangeText={setMonitorSymbolInput}
                  placeholder="نماد؛ مثلاً فملی یا فولاد"
                  placeholderTextColor="#77736a"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  textAlign="right"
                  returnKeyType="done"
                  onSubmitEditing={applyMonitorSymbol}
                  style={[styles.watchlistInput, { flex: 1 }]}
                />
                <TouchableOpacity accessibilityRole="button" onPress={applyMonitorSymbol} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>اعمال</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", gap: 6 }}>
                {[...new Set([FMLI_SYMBOL, ...watchlist, ...marketRows.slice(0, 14).map((row) => row.symbol)])].slice(0, 16).map((symbol) => (
                  <TouchableOpacity key={symbol} accessibilityRole="button" onPress={() => { setMonitorSymbol(symbol); setMonitorSymbolInput(symbol); }} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>{symbol}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.detail}>نمادهای تحت پایش: {monitorTargetSymbols.join("، ")} · تاریخچه هر نماد مستقل نگهداری می‌شود.</Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setMonitoringEnabled((enabled) => !enabled)}
                style={[styles.button, monitoringEnabled && styles.buttonDisabled]}
              >
                <Text style={styles.buttonText}>{monitoringEnabled ? `توقف پایش همه نمادها (${monitorTargetSymbols.length})` : `شروع پایش همه نمادهای انتخاب‌شده (${monitorTargetSymbols.length})`}</Text>
              </TouchableOpacity>
              <Text style={styles.detail}>{monitorStatus}</Text>
              <Text style={styles.detail}>
                تغییر قیمت: {monitorAssessment.priceChangePct === null ? "ناموجود" : `${formatMarketNumber(monitorAssessment.priceChangePct)}٪`}
                {" · "}فاصله نمونه‌ها: {monitorAssessment.elapsedMs === null ? "ناموجود" : `${formatMarketNumber(monitorAssessment.elapsedMs / 60000)} دقیقه`}
                {" · "}نرخ حجم/دقیقه: {monitorAssessment.volumePerMinute === null ? "ناموجود" : formatMarketNumber(monitorAssessment.volumePerMinute)}
                {" · "}نرخ ارزش/دقیقه: {monitorAssessment.turnoverPerMinute === null ? "ناموجود" : formatMarketNumber(monitorAssessment.turnoverPerMinute)}
              </Text>
              <Text style={styles.warningText}>
                طبقه‌بندی {monitorSymbol}: {monitorAssessment.classification === "possible_accumulation" ? "انباشت احتمالی" : monitorAssessment.classification === "possible_distribution" ? "توزیع احتمالی" : monitorAssessment.classification === "normal_turnover" ? "گردش عادی معاملات" : "داده ناکافی"}
                {" · "}{monitorAssessment.classificationReason}
              </Text>
              <Text style={styles.feedbackLabel}>وضعیت رفتاری تمام نمادهای منتخب</Text>
              {monitorTargetSymbols.map((symbol) => {
                const key = normalizeTickerSymbol(symbol);
                const history = monitorHistories[key] ?? [];
                const current = history.length ? history[history.length - 1] : null;
                const assessment = assessSymbolMonitor(current, history.slice(0, -1));
                const label = assessment.classification === "possible_accumulation" ? "انباشت احتمالی"
                  : assessment.classification === "possible_distribution" ? "توزیع احتمالی"
                    : assessment.classification === "normal_turnover" ? "گردش عادی" : "داده ناکافی";
                return (
                  <View key={key} style={styles.watchlistRow}>
                    <Text style={styles.watchlistSymbol}>{symbol}</Text>
                    <Text style={styles.watchlistMeta}>{label} · نسبت فعالیت: {assessment.activityRatio === null ? "ناموجود" : `${formatMarketNumber(assessment.activityRatio)}×`}</Text>
                  </View>
                );
              })}
              {monitorAssessment.alerts.length ? monitorAssessment.alerts.map((alert, index) => (
                <Text key={index} style={styles.warningText}>• {alert}</Text>
              )) : <Text style={styles.detail}>در نمونه‌های ذخیره‌شده هشدار آستانه‌ای تازه‌ای شناسایی نشده است.</Text>}
              <Text style={styles.warningText}>
                دریافت هر ۵ دقیقه فقط هنگام فعال‌بودن برنامه انجام می‌شود. منبع فعلی تفکیک حقیقی/حقوقی ندارد و timestamp منبع تأیید نشده است. هشدارها سیگنال معامله نیستند.
              </Text>
              <TouchableOpacity accessibilityRole="button" onPress={copyMonitorReport} style={styles.button}>
                <Text style={styles.buttonText}>کپی گزارش کامل همه نمادهای تحت پایش</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" onPress={() => setMonitorHistories((previous) => ({ ...previous, [monitorSymbolKey]: [] }))} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>پاک‌کردن تاریخچه {monitorSymbol}</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>نمادهای ذخیره‌شده</Text>
                <Text style={styles.status}>{watchlist.length} نماد</Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={watchlistRefreshing}
                onPress={refreshWatchlistSnapshot}
                style={[styles.button, watchlistRefreshing && styles.buttonDisabled]}
              >
                {watchlistRefreshing
                  ? <ActivityIndicator color="#101010" />
                  : <Text style={styles.buttonText}>به‌روزرسانی قیمت نمادهای واچ‌لیست</Text>}
              </TouchableOpacity>
              <Text style={styles.detail}>
                آخرین دریافت روی دستگاه: {marketSnapshotReceivedAt || "هنوز دریافت نشده"} · {watchlistInsights.filter((item) => item.status === "matched").length} نماد تطبیق‌یافته
              </Text>
              {watchlistRefreshError ? <Text style={styles.error}>{watchlistRefreshError}</Text> : null}
              {watchlist.length === 0 ? (
                <Text style={styles.emptyText}>واچ‌لیست خالی است. نماد اول را اضافه کنید.</Text>
              ) : (
                watchlistInsights.map((item) => {
                  const row = item.row;
                  const price = row ? row.last ?? row.close : null;
                  const change = item.changePct;
                  const statusText = item.status === "matched"
                    ? "تطبیق دقیق نماد"
                    : item.status === "ambiguous"
                      ? "تطبیق مبهم؛ قیمت نمایش داده نمی‌شود"
                      : "در snapshot فعلی پیدا نشد";
                  return (
                    <View key={item.symbol} style={styles.watchlistInsightCard}>
                      <View style={styles.watchlistInsightHeader}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={styles.watchlistSymbol}>{item.symbol}</Text>
                          <Text style={styles.watchlistMeta}>{statusText}</Text>
                          {row?.description ? <Text style={styles.watchlistMeta}>{row.description}</Text> : null}
                        </View>
                        <View style={{ alignItems: "flex-start", gap: 4 }}>
                          <Text style={styles.symbolMetricValue}>{formatMarketNumber(price)}</Text>
                          <Text style={[
                            styles.watchlistMeta,
                            change === null ? null : change >= 0 ? styles.good : styles.bad,
                          ]}>
                            {change === null ? "تغییر: ناموجود" : `${formatMarketNumber(change)}٪`}
                          </Text>
                        </View>
                      </View>
                      {row ? (
                        <Text style={styles.watchlistMeta}>
                          حجم: {formatMarketNumber(row.volume)} · ارزش: {formatMarketNumber(row.turnover)} · معاملات: {formatMarketNumber(row.tradeCount)}
                        </Text>
                      ) : null}
                      <View style={styles.watchlistInsightActions}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          disabled={!row}
                          onPress={() => {
                            if (!row) return;
                            setSelectedSymbol(row);
                            setActiveTab("symbols");
                          }}
                          style={[styles.secondaryButton, !row && styles.buttonDisabled]}
                        >
                          <Text style={styles.secondaryButtonText}>جزئیات نماد</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`حذف ${item.symbol} از واچ‌لیست`}
                          onPress={() => handleRemoveWatchlistSymbol(item.symbol)}
                          style={styles.removeButton}
                        >
                          <Text style={styles.removeButtonText}>حذف</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
              <Text style={styles.warningText}>
                زمان بالا فقط زمان دریافت روی گوشی است، نه timestamp منبع. تازگی قیمت اختصاصی نمادها همچنان نامشخص است؛ این snapshot سیگنال خرید یا فروش تولید نمی‌کند.
              </Text>
            </View>
          </View>
        ) : activeTab === "symbols" ? (
          <View style={styles.screen} onLayout={handleSymbolsLayout}>
            <Text style={styles.eyebrow}>MARKET SYMBOL EXPLORER</Text>
            <Text style={styles.sectionTitle}>بررسی نمادها</Text>
            {selectedSymbol ? (
              <>
                <TouchableOpacity accessibilityRole="button" onPress={() => setSelectedSymbol(null)} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>بازگشت به فهرست نمادها</Text>
                </TouchableOpacity>
                <View style={styles.dashboardHero}>
                  <Text style={styles.dashboardHeroLabel}>نماد انتخاب‌شده</Text>
                  <Text style={styles.dashboardHeroValue}>{selectedSymbol.symbol}</Text>
                  <Text style={styles.dashboardHeroHint}>{selectedSymbol.description || "شرح ابزار در منبع موجود نیست"}</Text>
                  <Text style={styles.dashboardHeroHint}>منبع: دیده‌بان آزمایشی TSETMC · تازگی داده: نامشخص</Text>
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>قیمت‌ها</Text>
                  <View style={styles.symbolMetricRow}>
                    <Text style={styles.symbolMetricValue}>{formatMarketNumber(selectedSymbol.last)}</Text>
                    <Text style={styles.symbolMetricLabel}>آخرین معامله</Text>
                  </View>
                  <View style={styles.symbolMetricRow}>
                    <Text style={styles.symbolMetricValue}>{formatMarketNumber(selectedSymbol.close)}</Text>
                    <Text style={styles.symbolMetricLabel}>قیمت پایانی</Text>
                  </View>
                  <View style={styles.symbolMetricRow}>
                    <Text style={styles.symbolMetricValue}>{formatMarketNumber(selectedSymbol.yesterday)}</Text>
                    <Text style={styles.symbolMetricLabel}>قیمت روز قبل</Text>
                  </View>
                  <View style={styles.symbolMetricRow}>
                    <Text style={[styles.symbolMetricValue, calculateSymbolChange(selectedSymbol) === null ? styles.detail : calculateSymbolChange(selectedSymbol)! >= 0 ? styles.good : styles.bad]}>
                      {calculateSymbolChange(selectedSymbol) === null ? "ناموجود" : `${formatMarketNumber(calculateSymbolChange(selectedSymbol))}٪`}
                    </Text>
                    <Text style={styles.symbolMetricLabel}>تغییر محاسبه‌شده نسبت به روز قبل</Text>
                  </View>
                </View>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>دامنه و فعالیت</Text>
                  {[
                    ["اولین قیمت", selectedSymbol.first],
                    ["کمترین قیمت", selectedSymbol.low],
                    ["بیشترین قیمت", selectedSymbol.high],
                    ["تعداد معاملات", selectedSymbol.tradeCount],
                    ["حجم معاملات", selectedSymbol.volume],
                    ["ارزش معاملات", selectedSymbol.turnover],
                  ].map(([label, value]) => (
                    <View key={String(label)} style={styles.symbolMetricRow}>
                      <Text style={styles.symbolMetricValue}>{formatMarketNumber(typeof value === "number" ? value : null)}</Text>
                      <Text style={styles.symbolMetricLabel}>{String(label)}</Text>
                    </View>
                  ))}
                  {selectedSymbol.isin ? <Text style={styles.detail}>شناسه ISIN: {selectedSymbol.isin}</Text> : null}
                </View>
                <View style={styles.notice}>
                  <Text style={styles.noticeTitle}>محدودیت اعتبار داده</Text>
                  <Text style={styles.noticeText}>
                    زمان دریافت گزارش، زمان منبع هر نماد نیست. برای این نماد timestamp معتبر و مستقل ثبت نشده؛ بنابراین تازگی داده نامشخص است. این صفحه توصیه خرید یا فروش تولید نمی‌کند.
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    const added = addWatchlistSymbol(watchlist, selectedSymbol.symbol);
                    if (added.status === "added") { setWatchlist(added.symbols); setWatchlistStatus("نماد به واچ‌لیست اضافه شد."); }
                    else if (added.status === "duplicate") setWatchlistStatus("این نماد از قبل در واچ‌لیست وجود دارد.");
                    else setWatchlistStatus("نماد قابل افزودن نیست.");
                    setActiveTab("watchlist");
                  }}
                  style={styles.button}
                >
                  <Text style={styles.buttonText}>افزودن نماد به واچ‌لیست</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.subtitle}>فقط داده موجود در آخرین گزارش عیب‌یابی نمایش داده می‌شود؛ این صفحه دریافت تازه‌ای انجام نمی‌دهد.</Text>
                <TextInput
                  value={symbolQuery}
                  onChangeText={setSymbolQuery}
                  placeholder="جست‌وجوی نماد یا شرح ابزار"
                  placeholderTextColor="#77736a"
                  autoCorrect={false}
                  textAlign="right"
                  style={styles.watchlistInput}
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={symbolsLoading}
                  onPress={() => {
                    setMarketRows([]);
                    setSymbolsLoadError("");
                    setSymbolsReloadKey((current) => current + 1);
                  }}
                  style={[styles.secondaryButton, symbolsLoading && styles.buttonDisabled]}
                >
                  <Text style={styles.secondaryButtonText}>{symbolsLoading ? "در حال دریافت نمادها..." : "به‌روزرسانی فهرست نمادها"}</Text>
                </TouchableOpacity>
                {marketRows.length === 0 ? (
                  <View style={styles.card}>
                    {symbolsLoading ? (
                      <ActivityIndicator color="#d4af37" />
                    ) : (
                      <Text style={styles.emptyText}>{symbolsLoadError || "برای دریافت خودکار فهرست، کمی صبر کنید یا دوباره تلاش کنید."}</Text>
                    )}
                    <TouchableOpacity accessibilityRole="button" disabled={symbolsLoading} onPress={() => { setSymbolsLoadError(""); setSymbolsReloadKey((current) => current + 1); }} style={styles.button}>
                      <Text style={styles.buttonText}>تلاش دوباره برای دریافت نمادها</Text>
                    </TouchableOpacity>
                    <TouchableOpacity accessibilityRole="button" onPress={() => setActiveTab("diagnostics")} style={styles.secondaryButton}>
                      <Text style={styles.secondaryButtonText}>رفتن به عیب‌یابی منابع</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <Text style={styles.detail}>{marketRows.length} ردیف از دیده‌بان TSETMC · تازگی همه نمادها نامشخص</Text>
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>رادار توجه بازار</Text>
                      <Text style={styles.detail}>مرتب‌سازی پیش‌فرض بر اساس رتبه نسبی فعالیت در همین snapshot؛ این امتیاز آزمایشی است و سیگنال خرید یا فروش نیست.</Text>
                      <View style={styles.radarFilterRow}>
                        {[
                          ["all", "همه"],
                          ["active", "دارای فعالیت"],
                          ["gainers", "مثبت"],
                          ["losers", "منفی"],
                          ["inactive", "بدون فعالیت تأییدشده"],
                        ].map(([value, label]) => (
                          <TouchableOpacity key={value} accessibilityRole="button" onPress={() => setSymbolFilter(value as typeof symbolFilter)} style={[styles.radarFilter, symbolFilter === value && styles.radarFilterActive]}>
                            <Text style={[styles.radarFilterText, symbolFilter === value && styles.radarFilterTextActive]}>{label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <View style={styles.radarFilterRow}>
                        <TouchableOpacity accessibilityRole="button" onPress={() => setRadarMode("intraday")} style={[styles.radarMode, radarMode === "intraday" && styles.radarFilterActive]}>
                          <Text style={[styles.radarFilterText, radarMode === "intraday" && styles.radarFilterTextActive]}>درون‌روزی</Text>
                        </TouchableOpacity>
                        <TouchableOpacity accessibilityRole="button" onPress={() => setRadarMode("swing")} style={[styles.radarMode, radarMode === "swing" && styles.radarFilterActive]}>
                          <Text style={[styles.radarFilterText, radarMode === "swing" && styles.radarFilterTextActive]}>چندروزه</Text>
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.warningText}>امتیاز فرصت معاملاتی فعلاً مسدود است: تازگی اختصاصی نماد، تاریخچه کندل، دفتر سفارش و فاصله خرید/فروش هنوز در داده‌های تأییدشده موجود نیست.</Text>
                      <Text style={styles.detail}>{radarMode === "intraday"
                        ? "برای رتبه‌بندی درون‌روزی کامل، داده معتبر ۱، ۵ و ۱۵ دقیقه‌ای، VWAP و دفتر سفارش لازم است."
                        : "برای رتبه‌بندی چندروزه، تاریخچه روزانه معتبر، ATR، حمایت/مقاومت و داده تعدیل‌شده لازم است."}</Text>
                    </View>
                    {visibleSymbolCount < visibleAttentionItems.length ? (
                      <Text style={styles.detail}>در حال آماده‌سازی فهرست: {Math.min(visibleSymbolCount, visibleAttentionItems.length)} از {visibleAttentionItems.length} نماد</Text>
                    ) : null}
                    {visibleAttentionItems.slice(0, visibleSymbolCount).map((item, index) => (
                      <SymbolAttentionRow key={`${item.row.normalizedSymbol}-${index}`} item={item} onSelect={setSelectedSymbol} />
                    ))}
                    {visibleSymbolCount < visibleAttentionItems.length ? (
                      <TouchableOpacity
                        accessibilityRole="button"
                        onPress={() => setVisibleSymbolCount((count) => Math.min(count + 10, visibleAttentionItems.length))}
                        style={styles.secondaryButton}
                      >
                        <Text style={styles.secondaryButtonText}>
                          نمایش ۱۰ نماد دیگر ({visibleAttentionItems.length - visibleSymbolCount} باقی‌مانده)
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </>
                )}
              </>
            )}
          </View>
        ) : activeTab === "version" ? (
          <View style={styles.screen}>
            <Text style={styles.eyebrow}>BUILD IDENTITY / RELEASE VERIFICATION</Text>
            <Text style={styles.sectionTitle}>گزارش نسخه و تأیید تغییرات</Text>
            <View style={styles.dashboardHero}>
              <Text style={styles.dashboardHeroLabel}>نسخه نصب‌شده در این برنامه</Text>
              <Text style={styles.dashboardHeroValue}>{APP_VERSION}</Text>
              <Text style={styles.dashboardHeroHint}>Android versionCode: {BUILD_INFO.versionCode}</Text>
              <Text style={styles.dashboardHeroHint}>شاخه: {BUILD_INFO.branch}</Text>
              <Text style={styles.dashboardHeroHint}>Commit: {BUILD_INFO.commit}</Text>
              <Text style={styles.dashboardHeroHint}>Build run: {BUILD_INFO.runId} · تلاش: {BUILD_INFO.runAttempt}</Text>
              <Text style={styles.dashboardHeroHint}>زمان ساخت (UTC): {BUILD_INFO.builtAt}</Text>
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>تغییرات ثبت‌شده در این نسخه</Text>
              {BUILD_INFO.features.map((feature) => (
                <View key={feature} style={styles.symbolMetricRow}>
                  <Text style={styles.symbolMetricLabel}>{feature}</Text>
                  <Text style={styles.good}>•</Text>
                </View>
              ))}
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>نتیجه کنترل‌های زمان تولید APK</Text>
              <Text style={[styles.status, BUILD_INFO.ciChecks === "passed" ? styles.good : styles.bad]}>
                {BUILD_INFO.ciChecks === "passed" ? "TypeScript و آزمون‌های ماژول پیش از بسته‌بندی موفق بوده‌اند" : "تأیید CI در اطلاعات این ساخت ثبت نشده است"}
              </Text>
              <Text style={styles.detail}>این نتیجه فقط وقتی معتبر است که شناسه Build بالا با اجرای GitHub Actions همین APK مطابقت داشته باشد.</Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                const checks = runVersionSelfChecks(APP_VERSION, BUILD_INFO);
                setVersionChecks(checks);
                setVersionReportStatus(checks.every((item) => item.status === "passed") ? "تمام کنترل‌های داخلی موفق شدند." : "حداقل یک کنترل داخلی ناموفق بود؛ گزارش را بررسی کنید.");
              }}
              style={styles.button}
            >
              <Text style={styles.buttonText}>اجرای کنترل داخلی همین نسخه</Text>
            </TouchableOpacity>
            {versionChecks ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>نتیجه کنترل داخلی روی گوشی</Text>
                {versionChecks.map((item) => (
                  <View key={item.id} style={styles.symbolMetricRow}>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={styles.symbolMetricLabel}>{item.title}</Text>
                      <Text style={styles.watchlistMeta}>{item.details}</Text>
                    </View>
                    <Text style={[styles.status, item.status === "passed" ? styles.good : styles.bad]}>{item.status === "passed" ? "موفق" : "ناموفق"}</Text>
                  </View>
                ))}
                <Text style={styles.detail}>{versionReportStatus}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={async () => {
                    await Clipboard.setStringAsync(formatVersionReport(APP_VERSION, BUILD_INFO, versionChecks));
                    setVersionReportStatus("گزارش نسخه کپی شد؛ می‌توانید آن را برای بررسی ارسال کنید.");
                  }}
                  style={styles.copyButton}
                >
                  <Text style={styles.copyButtonText}>کپی گزارش کامل نسخه</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.notice}>
                <Text style={styles.noticeTitle}>آزمون گوشی هنوز اجرا نشده است</Text>
                <Text style={styles.noticeText}>برای دیدن نتیجه واقعی، دکمه «اجرای کنترل داخلی همین نسخه» را بزنید. موفقیت CI جای آزمایش روی گوشی را نمی‌گیرد.</Text>
              </View>
            )}
            <View style={styles.notice}>
              <Text style={styles.noticeTitle}>موارد نیازمند تأیید انسانی</Text>
              <Text style={styles.noticeText}>باز شدن صفحه نمادها، جست‌وجو، بازگشت از جزئیات و افزودن نماد به واچ‌لیست باید پس از نصب APK روی گوشی نیز بررسی شوند. این موارد تا دریافت گزارش کاربر «تأییدنشده» هستند.</Text>
            </View>
            <Text style={styles.footer}>این گزارش هویت ساخت و کنترل‌های نرم‌افزاری را نشان می‌دهد؛ به‌تنهایی تضمین نمی‌کند همه رفتارهای رابط کاربری روی همه گوشی‌ها درست باشند.</Text>
          </View>
        ) : (
          <>
        <Text style={styles.eyebrow}>SADI / MARKET INTELLIGENCE</Text>
        <Text style={styles.title}>SADI TRADER AI</Text>
        <Text style={styles.subtitle}>آزمایش مستقیم اتصال بازار از اینترنت گوشی</Text>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>عیب‌یاب لگ و مکث رابط کاربری</Text>
          <Text style={styles.detail}>
            پایش را شروع کنید، چند بار بین تب‌ها جابه‌جا شوید و صفحه نمادها را باز کنید؛ سپس توقف را بزنید.
            گزارش شامل مکث‌های JavaScript و زمان ثبت‌شده جابه‌جایی تب‌هاست.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={lagMonitoring ? stopLagMonitoring : startLagMonitoring}
            style={styles.button}
          >
            <Text style={styles.buttonText}>{lagMonitoring ? "توقف پایش و ساخت گزارش" : "شروع پایش لگ"}</Text>
          </TouchableOpacity>
          {lagMonitoring ? <Text style={styles.copyStatus}>پایش فعال است؛ اکنون در تب‌ها حرکت کنید.</Text> : null}
          {lagReportSummary ? <Text style={styles.detail}>{lagReportSummary}</Text> : null}
          {lagReport ? (
            <TouchableOpacity accessibilityRole="button" onPress={copyLagReport} style={styles.copyButton}>
              <Text style={styles.copyButtonText}>کپی گزارش کامل عیب‌یابی لگ (JSON)</Text>
            </TouchableOpacity>
          ) : null}
          {lagStatus ? <Text style={styles.copyStatus}>{lagStatus}</Text> : null}
        </View>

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

        <TouchableOpacity
          accessibilityRole="button"
          disabled={sampling || loading}
          onPress={runPairedSampling}
          style={[styles.button, (sampling || loading) && styles.buttonDisabled]}
        >
          {sampling ? (
            <ActivityIndicator color="#101010" />
          ) : (
            <Text style={styles.buttonText}>آزمایش هم‌زمانی داده‌ها (۵ دقیقه)</Text>
          )}
        </TouchableOpacity>
        {samplingStatus ? <Text style={styles.timestamp}>{samplingStatus}</Text> : null}
        {samplingReport ? (
          <TouchableOpacity
            accessibilityRole="button"
            onPress={copySamplingSummary}
            style={styles.copyButton}
          >
            <Text style={styles.copyButtonText}>کپی خلاصه کوتاه برای چت</Text>
          </TouchableOpacity>
        ) : null}
        {samplingReport ? (
          <TouchableOpacity accessibilityRole="button" onPress={copySamplingReport} style={styles.copyButton}>
            <Text style={styles.copyButtonText}>کپی گزارش کامل فنی (JSON)</Text>
          </TouchableOpacity>
        ) : null}
        {testedAt ? <Text style={styles.timestamp}>آخرین بررسی: {testedAt}</Text> : null}

        {results.length > 0 ? (
          <View style={styles.summary}>
            <Text style={styles.summaryTitle}>
              {reachable === results.length
                ? "هر سه منبع پاسخ داده‌اند"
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
            <Text style={styles.detail}>رکوردهای نرمال‌شده و معتبر: {item.valid_record_count ?? "در دسترس نیست"}</Text>
            <Text style={styles.detail}>تاریخ منبع: {item.source_timestamp ?? "ناموجود / تأییدنشده"}</Text>
            {item.date_check_status ? (
              <Text style={styles.detail}>
                بررسی تاریخچه شاخص: {item.date_check_status === "date_found" ? "تاریخ پیدا شد" : item.date_check_status} · تاریخ: {item.date_check_timestamp ?? "تأیید نشد"} · رکورد: {item.date_check_records ?? 0}
              </Text>
            ) : null}
            {item.date_check_error ? <Text style={styles.error}>{item.date_check_error}</Text> : null}
            {item.live_index_status ? (
              <Text style={styles.detail}>
                بررسی همخوانی شاخص (B1LastDay): {item.live_index_status === "matched" ? "دو پاسخ همخوان" : item.live_index_status} · تاریخ: {item.live_index_date ?? "نامشخص"} · ساعت: {item.live_index_time ?? "نامشخص"} · مقدار: {item.live_index_value ?? "ناموجود"}
              </Text>
            ) : null}
            {item.live_index_error ? <Text style={styles.error}>{item.live_index_error}</Text> : null}
            {item.quality_notes?.map((note, index) => (
              <Text key={index} style={styles.detail}>{note}</Text>
            ))}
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
          نسخه آزمایشی {APP_VERSION} · گزارش فقط برای عیب‌یابی است و هیچ سفارش معاملاتی ثبت نمی‌کند.
        </Text>
          </>
        )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row-reverse", backgroundColor: "#151515", borderRadius: 14, padding: 4, borderWidth: 1, borderColor: "#38332a", gap: 4, alignItems: "center" },
  tab: { flex: 1, minWidth: 0, paddingVertical: 12, borderRadius: 10, alignItems: "center", paddingHorizontal: 3 },
  moreTabButton: { minWidth: 64, paddingVertical: 12, paddingHorizontal: 7, borderRadius: 10, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#51452b" },
  drawerRoot: { flex: 1, flexDirection: "row", justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.58)" },
  drawerBackdrop: { ...StyleSheet.absoluteFillObject },
  drawerPanel: { width: 286, maxWidth: "84%", height: "100%", backgroundColor: "#101010", borderLeftWidth: 1, borderLeftColor: "#806a32", paddingTop: 48, paddingHorizontal: 16, paddingBottom: 24, gap: 12, elevation: 18 },
  drawerHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: "#393225" },
  drawerTitle: { color: "#f0d47a", fontSize: 18, fontWeight: "800", textAlign: "right" },
  drawerClose: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "#211b0d", borderWidth: 1, borderColor: "#66552b" },
  drawerCloseText: { color: "#e5c76c", fontSize: 16, fontWeight: "800" },
  drawerItem: { borderWidth: 1, borderColor: "#373126", borderRadius: 13, backgroundColor: "#171717", padding: 14, gap: 5, alignItems: "flex-end" },
  drawerItemActive: { borderColor: "#d4af37", backgroundColor: "#211b0d" },
  drawerItemTitle: { color: "#eee7d5", fontSize: 14, fontWeight: "800", textAlign: "right" },
  drawerItemTitleActive: { color: "#f0d47a" },
  drawerItemDescription: { color: "#999386", fontSize: 11, textAlign: "right", lineHeight: 18 },
  drawerFooter: { marginTop: "auto", color: "#6f6652", textAlign: "center", fontSize: 10, letterSpacing: 2 },
  activeTab: { backgroundColor: "#d4af37" },
  tabText: { color: "#aaa391", fontSize: 12, fontWeight: "700" },
  activeTabText: { color: "#111111" },
  screen: { gap: 16 },
  dashboardHero: { backgroundColor: "#17140d", borderWidth: 1, borderColor: "#7b642b", borderRadius: 18, padding: 18, gap: 8 },
  dashboardHeroLabel: { color: "#b9a36b", textAlign: "right", fontSize: 12 },
  dashboardHeroValue: { color: "#f0d47a", textAlign: "right", fontSize: 23, fontWeight: "800" },
  dashboardHeroHint: { color: "#c9c2ad", textAlign: "right", fontSize: 12, lineHeight: 21 },
  metricRow: { flexDirection: "row-reverse", gap: 10 },
  metricCard: { flex: 1, backgroundColor: "#151515", borderWidth: 1, borderColor: "#34312a", borderRadius: 15, padding: 15, gap: 8 },
  metricLabel: { color: "#aaa69b", textAlign: "right", fontSize: 12 },
  metricValue: { color: "#f0d47a", textAlign: "right", fontSize: 20, fontWeight: "800" },
  warningText: { color: "#d4b96d", textAlign: "right", fontSize: 11, lineHeight: 19 },
  sectionTitle: { color: "#f0d47a", fontSize: 24, fontWeight: "800", textAlign: "right" },
  watchlistInput: { minHeight: 50, borderWidth: 1, borderColor: "#5a4a27", borderRadius: 11, paddingHorizontal: 13, color: "#f0eadb", backgroundColor: "#0b0b0b", textAlign: "right" },
  watchlistInputRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  watchlistRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#302d26" },
  watchlistInsightCard: { backgroundColor: "#101010", borderWidth: 1, borderColor: "#51452b", borderRadius: 13, padding: 12, gap: 9 },
  watchlistInsightHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 12 },
  watchlistInsightActions: { flexDirection: "row-reverse", alignItems: "center", gap: 9 },
  watchlistPreviewRow: { flexDirection: "row-reverse", justifyContent: "space-between", paddingVertical: 7 },
  watchlistSymbol: { color: "#f0eadb", fontSize: 16, fontWeight: "800", textAlign: "right" },
  watchlistMeta: { color: "#8e8a80", fontSize: 11 },
  symbolListRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 13, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: "#302d26", backgroundColor: "#111111", gap: 12 },
  symbolListNameBlock: { flex: 1, alignItems: "flex-end", gap: 4 },
  symbolListPriceBlock: { minWidth: 92, alignItems: "flex-start", gap: 3 },
  symbolListPrice: { color: "#e5c76c", fontSize: 15, fontWeight: "800" },
  radarFilterRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 7 },
  radarFilter: { borderWidth: 1, borderColor: "#51452b", borderRadius: 18, paddingVertical: 7, paddingHorizontal: 10 },
  radarMode: { flex: 1, borderWidth: 1, borderColor: "#51452b", borderRadius: 10, paddingVertical: 10, alignItems: "center" },
  radarFilterActive: { backgroundColor: "#d4af37", borderColor: "#d4af37" },
  radarFilterText: { color: "#c9c2ad", fontSize: 11, fontWeight: "700" },
  radarFilterTextActive: { color: "#111111" },
  radarScore: { color: "#d4af37", fontSize: 11, fontWeight: "700" },
  radarStatusPill: { alignSelf: "flex-end", flexDirection: "row-reverse", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#51452b", borderRadius: 18, paddingVertical: 7, paddingHorizontal: 11, marginTop: 4 },
  radarStatusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#d4af37" },
  radarStatusText: { color: "#c9c2ad", fontSize: 10, fontWeight: "700", textAlign: "right" },
  radarHorizonRow: { flexDirection: "row-reverse", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: "#302d26", paddingVertical: 12 },
  radarHorizonPeriod: { minWidth: 82, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 8, backgroundColor: "#211b0d", borderWidth: 1, borderColor: "#6d5827" },
  radarHorizonPeriodText: { color: "#e5c76c", fontWeight: "800", textAlign: "center", fontSize: 12 },
  radarHorizonCopy: { flex: 1, alignItems: "flex-end", gap: 4 },
  radarEvidenceRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: "#302d26" },
  radarEvidenceState: { color: "#d4af37", fontSize: 11, fontWeight: "700", textAlign: "left" },
  radarCodalTable: { borderTopWidth: 1, borderTopColor: "#51452b", paddingTop: 9, gap: 5 },
  symbolMetricRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#302d26", gap: 12 },
  symbolMetricLabel: { color: "#aaa69b", fontSize: 12, textAlign: "right", flex: 1 },
  symbolMetricValue: { color: "#eee7d5", fontSize: 13, fontWeight: "700", textAlign: "left" },
  removeButton: { borderWidth: 1, borderColor: "#74493f", borderRadius: 8, paddingVertical: 7, paddingHorizontal: 12 },
  removeButtonText: { color: "#e28b79", fontSize: 12, fontWeight: "700" },
  secondaryButton: { borderWidth: 1, borderColor: "#9b7e36", borderRadius: 11, padding: 13, alignItems: "center", marginTop: 5 },
  secondaryButtonText: { color: "#e5c76c", fontWeight: "800" },
  emptyText: { color: "#aaa69b", textAlign: "right", paddingVertical: 18 },
  safe: { flex: 1, backgroundColor: "#090909" },
  container: { flex: 1, paddingHorizontal: 22, paddingTop: 20, gap: 16 },
  agahContainer: { paddingHorizontal: 8, paddingTop: 6, gap: 8 },
  pageContainer: { paddingTop: 2, paddingBottom: 34, gap: 16 },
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
