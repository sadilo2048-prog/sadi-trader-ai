import {
  addWatchlistSymbol,
  normalizeWatchlistSymbol,
  removeWatchlistSymbol,
} from "./watchlist";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

assert(normalizeWatchlistSymbol("  فملی  ") === "فملی", "Persian symbols should normalize");
assert(normalizeWatchlistSymbol("  fmlI  ") === "FMLI", "Latin symbols should normalize");
assert(normalizeWatchlistSymbol("") === null, "Empty symbols should be rejected");
assert(normalizeWatchlistSymbol("INVALID/NAME") === null, "Unsupported characters should be rejected");

const first = addWatchlistSymbol([], "فملی");
assert(first.status === "added" && first.symbols.length === 1, "A new symbol should be added");
const duplicate = addWatchlistSymbol(first.symbols, " فملی ");
assert(duplicate.status === "duplicate" && duplicate.symbols.length === 1, "Duplicates should be rejected");
const removed = removeWatchlistSymbol(first.symbols, "فملی");
assert(removed.length === 0, "A symbol should be removable");

console.log("Watchlist tests passed");
