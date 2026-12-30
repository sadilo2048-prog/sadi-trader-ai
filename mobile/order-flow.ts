export type OrderFlowSide = "bid" | "ask" | "at_last" | "unknown";
export type OrderFlowLevel = {
  price: number;
  volume: number;
  orderCount: number;
  side: OrderFlowSide;
};
export type OrderFlowSnapshot = {
  id: string;
  symbol: string;
  instrumentId: string | null;
  capturedAt: string;
  lastTrade: number | null;
  closingPrice: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  upperLimit: number | null;
  lowerLimit: number | null;
  levels: OrderFlowLevel[];
  sideInference: "price_vs_last_trade_heuristic" | "unknown";
  source: "agah_visible_depth";
  warnings: string[];
};
export type OrderFlowLevelChange = {
  price: number;
  side: OrderFlowSide;
  previousVolume: number | null;
  currentVolume: number | null;
  deltaVolume: number | null;
  status: "new" | "increased" | "decreased" | "unchanged" | "not_visible";
};
export type OrderFlowPressure = {
  bidVolume: number;
  askVolume: number;
  bidToAskRatio: number | null;
  confidence: "heuristic" | "insufficient";
};

const STORAGE_LIMIT = 120;

function asciiDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬،]/g, ",");
}

function numeric(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Number(asciiDigits(value).replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function readValue(text: string, expression: RegExp): number | null {
  const match = text.match(expression);
  return match ? numeric(match[1]) : null;
}

function cleanSymbol(value: string): string {
  return value.replace(/[،,:؛]/g, "").trim();
}

function classifySide(price: number, lastTrade: number | null): OrderFlowSide {
  if (lastTrade === null) return "unknown";
  if (price > lastTrade) return "ask";
  if (price < lastTrade) return "bid";
  return "at_last";
}

/**
 * Parses only the visible "عمق بازار" section of an Agah instrument page.
 * Side is a heuristic relative to the last trade, never an exchange-confirmed side.
 */
export function parseAgahOrderFlowSnapshot(page: {
  title: string;
  url: string;
  capturedAt: string;
  text: string;
  tables?: string[][];
}): OrderFlowSnapshot | null {
  const instrumentMatch = page.url.match(/\/instrument\/([A-Z0-9]+)/i);
  const marker = page.text.lastIndexOf("عمق بازار");
  if (marker < 0) return null;
  const section = page.text.slice(marker);
  const header = section.search(/قیمت\s+حجم\s+تعداد/);
  if (header < 0) return null;
  const rowsText = asciiDigits(section.slice(header).replace(/\s+/g, " "));
  const rowPattern = /(\d[\d,]*)\s+(\d[\d,]*)\s+(\d[\d,]*)/g;
  const rawLevels: Array<{ price: number; volume: number; orderCount: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = rowPattern.exec(rowsText)) !== null && rawLevels.length < 60) {
    const price = numeric(match[1]);
    const volume = numeric(match[2]);
    const orderCount = numeric(match[3]);
    if (price === null || volume === null || orderCount === null) continue;
    if (price < 100 || price > 10000000 || volume < 0 || volume > 1000000000000 || orderCount < 0 || orderCount > 10000000) continue;
    rawLevels.push({ price, volume, orderCount });
  }
  if (!rawLevels.length) return null;

  const lastTrade = readValue(page.text, /قیمت\s*آخرین\s*معامله\s*([0-9۰-۹٠-٩,٬]+)/);
  const closingPrice = readValue(page.text, /قیمت\s*پایانی\s*([0-9۰-۹٠-٩,٬]+)/);
  const upperLimit = readValue(page.text, /آستانه\s*بالا\s*([0-9۰-۹٠-٩,٬]+)/);
  const lowerLimit = readValue(page.text, /آستانه\s*پایین\s*([0-9۰-۹٠-٩,٬]+)/);
  const dayRange = page.text.match(/بازه\s*روز\s*([0-9۰-۹٠-٩,٬]+)\s*[-–]\s*([0-9۰-۹٠-٩,٬]+)/);
  const dayHigh = dayRange ? numeric(dayRange[1]) : null;
  const dayLow = dayRange ? numeric(dayRange[2]) : null;
  const symbolMatch = page.text.match(/جزئیات\s*نماد\s*\d*\s*([^\s()]{2,16})\s*\(بورس\)/);
  const symbol = symbolMatch ? cleanSymbol(symbolMatch[1]) : cleanSymbol(page.title.replace(/^.*\|\s*/, ""));
  const levels: OrderFlowLevel[] = rawLevels.map((level) => ({
    ...level,
    side: classifySide(level.price, lastTrade),
  }));
  const warnings = [
    "سمت خرید/فروش از نسبت قیمت سفارش به آخرین معامله تخمین زده شده و برچسب رسمی آگاه نیست.",
    "ناپدیدشدن یک سطح فقط به معنی خارج‌شدن از snapshot قابل مشاهده است؛ لغو یا اجرا بودن آن مشخص نیست.",
    "capturedAt زمان دریافت روی گوشی است، نه timestamp مستقل منبع کارگزاری.",
  ];
  if (!lastTrade) warnings.push("آخرین معامله از متن صفحه استخراج نشد؛ سمت سفارش‌ها نامشخص است.");
  if (!symbol) warnings.push("نماد از متن صفحه قابل شناسایی نبود.");
  return {
    id: (instrumentMatch?.[1] || symbol || "unknown") + ":" + page.capturedAt,
    symbol,
    instrumentId: instrumentMatch?.[1] ?? null,
    capturedAt: page.capturedAt,
    lastTrade,
    closingPrice,
    dayHigh,
    dayLow,
    upperLimit,
    lowerLimit,
    levels,
    sideInference: lastTrade === null ? "unknown" : "price_vs_last_trade_heuristic",
    source: "agah_visible_depth",
    warnings,
  };
}

export function appendOrderFlowSnapshot(
  snapshots: OrderFlowSnapshot[],
  next: OrderFlowSnapshot,
  limit = STORAGE_LIMIT,
): OrderFlowSnapshot[] {
  const withoutDuplicate = snapshots.filter((item) => item.id !== next.id);
  return [...withoutDuplicate, next]
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
    .slice(-Math.max(1, limit));
}

export function compareOrderFlowSnapshots(
  previous: OrderFlowSnapshot | null,
  current: OrderFlowSnapshot,
): OrderFlowLevelChange[] {
  if (!previous || previous.instrumentId !== current.instrumentId || previous.symbol !== current.symbol) {
    return current.levels.map((level) => ({
      price: level.price,
      side: level.side,
      previousVolume: null,
      currentVolume: level.volume,
      deltaVolume: null,
      status: "new",
    }));
  }
  const previousByPrice = new Map(previous.levels.map((level) => [level.price, level]));
  const currentByPrice = new Map(current.levels.map((level) => [level.price, level]));
  const changes: OrderFlowLevelChange[] = current.levels.map((level) => {
    const old = previousByPrice.get(level.price);
    if (!old) return {
      price: level.price, side: level.side, previousVolume: null, currentVolume: level.volume,
      deltaVolume: null, status: "new",
    };
    const delta = level.volume - old.volume;
    return {
      price: level.price, side: level.side, previousVolume: old.volume, currentVolume: level.volume,
      deltaVolume: delta,
      status: delta > 0 ? "increased" : delta < 0 ? "decreased" : "unchanged",
    };
  });
  for (const old of previous.levels) {
    if (!currentByPrice.has(old.price)) changes.push({
      price: old.price, side: old.side, previousVolume: old.volume, currentVolume: null,
      deltaVolume: null, status: "not_visible",
    });
  }
  return changes.sort((a, b) => b.price - a.price);
}

export function summarizeOrderFlowPressure(snapshot: OrderFlowSnapshot): OrderFlowPressure {
  const bidVolume = snapshot.levels.filter((level) => level.side === "bid").reduce((sum, level) => sum + level.volume, 0);
  const askVolume = snapshot.levels.filter((level) => level.side === "ask").reduce((sum, level) => sum + level.volume, 0);
  const hasBothSides = bidVolume > 0 && askVolume > 0;
  return {
    bidVolume,
    askVolume,
    bidToAskRatio: hasBothSides ? bidVolume / askVolume : null,
    confidence: hasBothSides && snapshot.sideInference === "price_vs_last_trade_heuristic" ? "heuristic" : "insufficient",
  };
}

function renderOrderFlowGroup(group: OrderFlowSnapshot[]): string {
  const selected = [...group].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)).slice(-3);
  const latest = selected[selected.length - 1];
  const previous = selected.length > 1 ? selected[selected.length - 2] : null;
  const pressure = summarizeOrderFlowPressure(latest);
  const changes = compareOrderFlowSnapshots(previous, latest);
  const topLevels = [...latest.levels].sort((a, b) => b.volume - a.volume).slice(0, 4);
  const lines = [
    "نماد: " + (latest.symbol || "نامشخص") + " · شناسه ابزار: " + (latest.instrumentId || "ناموجود"),
    "تعداد snapshotهای نگهداری‌شده برای این نماد: " + selected.length,
    "آخرین دریافت قابل مشاهده: " + latest.capturedAt + " · آخرین معامله: " + (latest.lastTrade ?? "ناموجود"),
    "سطوح عمق استخراج‌شده: " + latest.levels.length + " · طبقه‌بندی سمت: " + (latest.sideInference === "unknown" ? "نامشخص" : "تخمینی از آخرین معامله"),
    "حجم سمت خرید تخمینی: " + pressure.bidVolume + " · حجم سمت فروش تخمینی: " + pressure.askVolume,
    "نسبت خرید به فروش: " + (pressure.bidToAskRatio === null ? "قابل محاسبه نیست" : pressure.bidToAskRatio.toFixed(2) + " · صرفاً تخمینی"),
    "بزرگ‌ترین سطوح قابل مشاهده: " + topLevels.map((level) => level.price + " / " + level.volume + " / " + level.orderCount).join(" ؛ "),
    "تغییر سطح‌ها نسبت به snapshot قبلی: " + changes.filter((item) => item.status !== "unchanged").slice(0, 8).map((item) =>
      item.price + ": " + (item.status === "new" ? "جدید" : item.status === "increased" ? "افزایش " + item.deltaVolume : item.status === "decreased" ? "کاهش " + Math.abs(item.deltaVolume ?? 0) : "دیگر در snapshot دیده نشد")
    ).join(" ؛ ") + (previous ? "" : "؛ snapshot قبلی موجود نیست"),
    "محدودیت: سمت سفارش‌ها تخمینی است؛ ناپدیدشدن سطح به معنی لغو یا اجرای قطعی نیست و زمان ثبت گوشی زمان منبع محسوب نمی‌شود.",
  ];
  return lines.join("\n");
}

export function buildOrderFlowReport(snapshots: OrderFlowSnapshot[], symbol?: string): string {
  const groups = new Map<string, OrderFlowSnapshot[]>();
  for (const item of snapshots) {
    if (symbol && cleanSymbol(item.symbol) !== cleanSymbol(symbol)) continue;
    const key = item.instrumentId || cleanSymbol(item.symbol) || "unknown";
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const recentGroups = [...groups.values()]
    .sort((a, b) => b[b.length - 1].capturedAt.localeCompare(a[a.length - 1].capturedAt))
    .slice(0, symbol ? 1 : 6);
  if (!recentGroups.length) return "هیچ snapshot عمق بازار آگاه برای تحلیل ثبت نشده است.";
  return recentGroups.map(renderOrderFlowGroup).join("\n\n");
}
export function formatOrderFlowNumber(value: number | null): string {
  return value === null ? "—" : Math.round(value).toLocaleString("fa-IR");
}
