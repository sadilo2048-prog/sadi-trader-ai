export type MacroInstrument = "SP500" | "NASDAQ100" | "VIX" | "BRENT" | "GOLD" | "USD_IRR" | "US10Y";
export type MacroObservation = {
  instrument: MacroInstrument;
  value: number;
  changePct: number | null;
  changeBps?: number | null;
  timestamp: string;
  source: string;
  sourceVerified: boolean;
};
export type MacroRiskContext = {
  status: "ready" | "unknown";
  riskState: "risk_on" | "neutral" | "risk_off" | "unknown";
  riskBudgetMultiplier: number | null;
  currencyStress: boolean | null;
  commodityShock: boolean | null;
  equityRiskPulsePct: number | null;
  vixLevel: number | null;
  us10yYieldPct: number | null;
  us10yChangeBps: number | null;
  observationsUsed: string[];
  missingEvidence: string[];
  reasons: string[];
};

/**
 * Optional cross-asset overlay inspired by global multi-asset risk frameworks.
 * It contextualizes Iranian equities; it never maps a foreign-market move
 * directly into a local buy/sell signal.
 */
export function assessMacroRiskContext(
  observations: MacroObservation[],
  nowMs: number,
  maxAgeMs = 36 * 60 * 60_000,
): MacroRiskContext {
  const latest = new Map<MacroInstrument, MacroObservation>();
  for (const item of observations) {
    if (!Number.isFinite(item.value) || !item.source || !item.sourceVerified) continue;
    const time = Date.parse(item.timestamp);
    if (!Number.isFinite(time) || time > nowMs || nowMs - time > maxAgeMs) continue;
    const previous = latest.get(item.instrument);
    if (!previous || Date.parse(item.timestamp) > Date.parse(previous.timestamp)) latest.set(item.instrument, item);
  }
  const sp = latest.get("SP500");
  const ndx = latest.get("NASDAQ100");
  const vix = latest.get("VIX");
  const missing: string[] = [];
  if (!sp || sp.changePct === null) missing.push("بازده معتبر و تازه S&P 500");
  if (!ndx || ndx.changePct === null) missing.push("بازده معتبر و تازه Nasdaq 100");
  if (!vix) missing.push("سطح معتبر و تازه VIX");
  if (missing.length) {
    return {
      status: "unknown", riskState: "unknown", riskBudgetMultiplier: null,
      currencyStress: null, commodityShock: null, equityRiskPulsePct: null,
      vixLevel: vix?.value ?? null,
      us10yYieldPct: latest.get("US10Y")?.value ?? null,
      us10yChangeBps: latest.get("US10Y")?.changeBps ?? null,
      observationsUsed: [...latest.keys()],
      missingEvidence: missing,
      reasons: ["لایه ریسک جهانی به علت کمبود یا کهنگی داده، خنثی/نامعلوم باقی می‌ماند و در تصمیم محلی دخالت نمی‌کند."],
    };
  }
  const equityRiskPulsePct = (sp!.changePct! + ndx!.changePct!) / 2;
  const riskOff = (sp!.changePct! <= -1 && ndx!.changePct! <= -1) ||
    (vix!.value >= 30 && (vix!.changePct ?? 0) >= 10);
  const riskOn = sp!.changePct! >= 0.5 && ndx!.changePct! >= 0.5 &&
    vix!.value < 20 && (vix!.changePct ?? 0) <= 0;
  const riskState = riskOff ? "risk_off" : riskOn ? "risk_on" : "neutral";
  const fx = latest.get("USD_IRR");
  const brent = latest.get("BRENT");
  const gold = latest.get("GOLD");
  const currencyStress = fx?.changePct === null || fx === undefined ? null : fx.changePct >= 2;
  const commodityChanges = [brent?.changePct, gold?.changePct].filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value),
  );
  const commodityShock = commodityChanges.length
    ? commodityChanges.some((value) => Math.abs(value) >= 5)
    : null;
  return {
    status: "ready", riskState,
    riskBudgetMultiplier: riskOff ? 0.5 : riskOn ? 1 : 0.8,
    currencyStress, commodityShock,
    equityRiskPulsePct, vixLevel: vix!.value,
    us10yYieldPct: latest.get("US10Y")?.value ?? null,
    us10yChangeBps: latest.get("US10Y")?.changeBps ?? null,
    observationsUsed: [...latest.keys()], missingEvidence: [],
    reasons: [
      `میانگین تغییر S&P 500 و Nasdaq 100: ${equityRiskPulsePct.toFixed(2)}٪`,
      `VIX: ${vix!.value.toFixed(2)}`,
      `پوشش ریسک کلان: ${riskState === "risk_off" ? "دفاعی" : riskState === "risk_on" ? "ریسک‌پذیر" : "خنثی"}`,
      currencyStress === null ? "فشار ارزی: داده تأییدشده موجود نیست" : `فشار ارزی: ${currencyStress ? "بالا" : "عادی"}`,
      commodityShock === null ? "شوک کالا: داده کافی نیست" : `نوسان شدید طلا/نفت: ${commodityShock ? "مشاهده شد" : "مشاهده نشد"}`,
      "این لایه فقط بودجه ریسک را تعدیل می‌کند؛ برای سهام ایران سیگنال مستقیم تولید نمی‌کند.",
    ],
  };
}
