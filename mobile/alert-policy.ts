export type MarketAlertKind = "buy" | "sell";
export type MarketAlert = {
  id: string;
  symbol: string;
  kind: MarketAlertKind;
  createdAt: string;
  sourceTimestamp: string;
  evidenceKey: string;
  title: string;
  body: string;
};
export type AlertSound = "buy-opportunity" | "sell-risk";

/** Keeps buy and sell alert sounds distinct and prevents repeated notifications. */
export function alertSoundFor(kind: MarketAlertKind): AlertSound {
  return kind === "buy" ? "buy-opportunity" : "sell-risk";
}

export function shouldEmitAlert(
  alert: MarketAlert,
  recentAlerts: MarketAlert[],
  cooldownMs = 15 * 60_000,
): boolean {
  const sourceMs = Date.parse(alert.sourceTimestamp);
  const createdMs = Date.parse(alert.createdAt);
  if (!Number.isFinite(sourceMs) || !Number.isFinite(createdMs) || sourceMs > createdMs) return false;
  const duplicate = recentAlerts.some((previous) =>
    previous.symbol === alert.symbol &&
    previous.kind === alert.kind &&
    previous.evidenceKey === alert.evidenceKey &&
    Math.abs(createdMs - Date.parse(previous.createdAt)) < cooldownMs
  );
  return !duplicate;
}
