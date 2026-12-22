import { alertSoundFor, shouldEmitAlert, type MarketAlert } from "./alert-policy";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}
const base: MarketAlert = {
  id: "a1",
  symbol: "فملی",
  kind: "buy",
  createdAt: "2026-12-23T09:30:00+03:30",
  sourceTimestamp: "2026-12-23T09:29:55+03:30",
  evidenceKey: "breakout-confirmed-v1",
  title: "فرصت خرید",
  body: "شواهد تأیید شده است.",
};
assert(alertSoundFor("buy") === "buy-opportunity", "buy alerts must map to their own sound");
assert(alertSoundFor("sell") === "sell-risk", "sell alerts must map to a distinct sound");
assert(shouldEmitAlert(base, []), "a new valid alert should be emitted");
assert(!shouldEmitAlert(base, [base]), "duplicate alerts inside cooldown must be suppressed");
assert(!shouldEmitAlert({ ...base, sourceTimestamp: "2026-12-23T09:31:00+03:30" }, []), "future source timestamps must be rejected");
console.log("Alert policy tests passed");
