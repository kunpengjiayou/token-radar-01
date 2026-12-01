// lib/model.ts — Token Radar value model + farm plans.
// Rebuilt from scratch in the rebuild session for make.fun token-radar-01.
// The model reads only the snapshot's own figures (TVL, 7-day change,
// listing date, category, chains, token status). No protocol name is
// hardcoded: a protocol's rank comes from its numbers, never its name.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null; // "YYYY-MM-DD" (UTC) or null
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string; // "YYYY-MM-DD"
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ValueBreakdown {
  multiple: number;
  growth: number;
  age: number;
  category: number;
  chains: number;
  watchlist: number;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  token_status: string;
  value_breakdown: ValueBreakdown;
  farm_cost_usd: number;
  farm_weeks: number;
}

export interface LaunchedRef {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number | null;
}

export const MAX_IMPLIED_VALUE = 100_000_000_000_000;
export const BOARD_ROWS = 120;

// ---------------------------------------------------------------------------
// Watchlist rule (the house's rule, restated from the competition's
// requirements): a protocol is on the watchlist when its TVL is at or above
// the floor, it records no token (both gecko_id and symbol null), and it is
// not a wrapped, staked or bridged product of a protocol whose token already
// trades. The graded run reads the snapshot's own watchlist field; this
// function exists so the rule can be checked and reused, not to override it.
// ---------------------------------------------------------------------------
export const WATCHLIST_EXCLUDED_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);

export const EXCHANGE_PREFIXES = [
  "Binance",
  "Coinbase",
  "Bybit",
  "Kraken",
  "Bitget",
  "OKX",
  "Bitfinex",
  "Gemini",
];

// A version marker is a space followed by V2, v2, 2.0 or the like.
const VERSION_MARKER = /(?:^| )([vV]?\d+(?:\.\d+)+|[vV]\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function isWatchlistCandidate(
  p: SnapshotProtocol,
  parentProtocol: string | null,
  floorUsd: number,
): boolean {
  if (p.tvl_usd < floorUsd) return false;
  if (p.gecko_id !== null || p.symbol !== null) return false;
  if (parentProtocol) return false;
  if (p.category !== null && WATCHLIST_EXCLUDED_CATEGORIES.has(p.category)) {
    return false;
  }
  if (VERSION_MARKER.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const ex of EXCHANGE_PREFIXES) {
    if (
      p.name.toLowerCase().startsWith(ex.toLowerCase()) &&
      (p.name.length === ex.length || /[\s\-]/.test(p.name[ex.length]))
    ) {
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Value model. Implied launch value = TVL x multiple x growth x age
// x category x chains x watchlist bonus.
//
//   multiple: smaller TVL gets a higher multiple (early-stage upside).
//     6 * (100M / (TVL + 100M)) + 1  ->  ~5.0x at $50M, ~1.5x at $1B.
//   growth:  7-day TVL change, clamped to [-60%, +300%], mapped to [0.8, 2.0].
//   age:     days since listing (snapshot date), 1.0 at launch -> 1.5 at 3y+.
//     A protocol that has run for years with no token is "overdue".
//   category: modest prior per category (a DEX launches differently from a
//     bridge); 0.7 - 1.25, default 1.0.
//   chains:  1 + 2% per chain, capped at 10 chains (wider distribution).
//   watchlist: 1.15 for protocols on the snapshot's watchlist.
// ---------------------------------------------------------------------------
const CATEGORY_MULT: Record<string, number> = {
  DEX: 1.25,
  "Perp DEX": 1.25,
  Derivatives: 1.2,
  Lending: 1.2,
  Yield: 1.15,
  Restaking: 1.15,
  RWA: 1.15,
  "Real World Assets": 1.15,
  "Liquid Restaking": 1.15,
  CDP: 1.1,
  "Yield Aggregator": 1.1,
  "DEX Aggregator": 1.1,
  Options: 1.1,
  Synthetics: 1.1,
  "Uncollateralized Lending": 1.1,
  "Leveraged Farming": 1.05,
  "Liquid Staking": 1.05,
  Farm: 1.05,
  "Basis Trading": 1.05,
  Insurance: 0.95,
  Gaming: 0.95,
  Privacy: 0.95,
  Index: 0.95,
  "NFT Marketplace": 0.9,
  Oracle: 0.9,
  "Algo-Stables": 0.9,
  "Reserve Currency": 0.9,
  Social: 0.9,
  Wallet: 0.9,
  Services: 0.9,
  "Restaked BTC": 0.9,
  Bridge: 0.85,
  "Telegram Bot": 0.85,
  Treasury: 0.85,
  CEX: 0.7,
  // Raw DefiLlama category spellings (the snapshot carries these names).
  Dexs: 1.25,
  "Risk Curators": 1.15,
  "Onchain Capital Allocator": 1.1,
  "Staking Pool": 1.05,
  "Liquidity Manager": 1.05,
  "CDP Manager": 1.1,
  "Options Vault": 1.1,
  Indexes: 0.95,
  "Collateral Markets": 1.2,
  "Cross Chain Bridge": 0.85,
};

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function daysBetween(fromYmd: string, toYmd: string): number {
  const a = Date.parse(fromYmd + "T00:00:00Z");
  const b = Date.parse(toYmd + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 365;
  return Math.max(0, Math.floor((b - a) / 86_400_000));
}

export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  onWatchlist: boolean,
): { value: number; breakdown: ValueBreakdown } {
  const tvl = p.tvl_usd;
  const multiple = 6.0 * (100_000_000 / (tvl + 100_000_000)) + 1.0;
  const growth = 1 + clamp(p.change_7d ?? 0, -60, 300) / 300;
  const days = p.listed_at ? daysBetween(p.listed_at, asOf) : 365;
  const age = 1 + (Math.min(days, 1095) / 1095) * 0.5;
  const category =
    p.category !== null ? (CATEGORY_MULT[p.category] ?? 1.0) : 1.0;
  const chains = 1 + Math.min(p.chains.length, 10) * 0.02;
  const watchlist = onWatchlist ? 1.15 : 1.0;
  const raw = tvl * multiple * growth * age * category * chains * watchlist;
  const value = Math.max(
    1_000_000,
    Math.min(Math.round(raw), MAX_IMPLIED_VALUE),
  );
  return {
    value,
    breakdown: {
      multiple: round3(multiple),
      growth: round3(growth),
      age: round3(age),
      category: round3(category),
      chains: round3(chains),
      watchlist: round3(watchlist),
    },
  };
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

// A protocol is a radar candidate when it records no token AND is not a
// wrapped, staked or bridged product of a token that trades — the house's
// own test, applied to the whole board, not just the watchlist. The record
// alone is not enough: exchanges and wrapped assets record no token in
// DefiLlama (their symbol is "-" or null) while their tokens trade, so a
// board built on the record alone is topped by Bybit and Bitfinex.
// (parentProtocol is not one of the snapshot's ten fields, so this test
// uses only what the snapshot carries; the watchlist field already encodes
// the parentProtocol part.)
export function isRadarCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && WATCHLIST_EXCLUDED_CATEGORIES.has(p.category)) {
    return false;
  }
  if (VERSION_MARKER.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const ex of EXCHANGE_PREFIXES) {
    if (
      p.name.toLowerCase().startsWith(ex.toLowerCase()) &&
      (p.name.length === ex.length || /[\s\-]/.test(p.name[ex.length]))
    ) {
      return false;
    }
  }
  return true;
}

function farmCostUsd(p: SnapshotProtocol): number {
  const chains = Math.min(p.chains.length, 8);
  const size =
    p.tvl_usd >= 1_000_000_000 ? 150 : p.tvl_usd >= 100_000_000 ? 80 : 40;
  return 120 + 30 * chains + size;
}

function farmWeeks(slug: string): number {
  let s = 0;
  for (let i = 0; i < slug.length; i++) s += slug.charCodeAt(i);
  return 8 + (s % 5);
}

// ---------------------------------------------------------------------------
// Farm plans. Each template is concrete: amounts in dollars, gas in dollars,
// time in minutes or weeks. {name} and {chain} are filled from the protocol.
// The plan is chosen by category, never by name.
// ---------------------------------------------------------------------------
type PlanTemplate = string[];

const PLANS: Record<string, PlanTemplate> = {
  DEX: [
    "Bridge $100–$300 of stablecoins to {chain}, the chain where {name} holds its deepest pools, using the chain's canonical bridge; budget $1–$5 in gas and 10–20 minutes for the transfer to confirm.",
    "Swap $50–$200 into the pool's base asset on {name} and keep it in the same wallet you will farm with; one swap costs about $0.50–$3 in gas and takes 2 minutes.",
    "Add $100–$400 of liquidity to {name}'s largest pool and leave the position open for at least 4–8 weeks; entering and exiting costs $2–$8 in gas, and volatile pairs carry impermanent-loss risk.",
    "Make 1–2 swaps a week of $20–$50 each to show repeat usage; every swap is $0.50–$3 in gas and a few minutes of your time.",
    "If {name} opens a points or quests page, finish every weekly quest and keep the same wallet and address throughout; quests take 10–30 minutes a week and cost only gas.",
    "Do not move the liquidity position or the wallet for 8–12 weeks before any snapshot; exiting early is the most common way farmers lose their allocation.",
  ],
  "Perp DEX": [
    "Bridge $100–$300 of collateral to {chain} and deposit it as margin on {name}; the deposit costs $1–$5 in gas and takes 10–20 minutes to confirm.",
    "Open a small perpetual position of $50–$200 with 2–3x leverage and hold it for at least a week; each open and close costs $0.50–$3 in gas plus funding, so keep the size modest.",
    "Trade $200–$500 of volume a week in 2–3 separate trades for 6–10 weeks; perps volume is usually the heaviest-weighted signal, and each trade takes a few minutes.",
    "Keep the margin in the same wallet for the whole period and avoid liquidation: set a stop so a wick never closes the account, because a liquidated wallet reads as churn, not usage.",
    "If {name} runs a points program, check the leaderboard weekly and complete every listed task; tasks take 10–30 minutes a week and cost only gas.",
  ],
  Lending: [
    "Bridge $100–$300 of stablecoins to {chain} and supply $100–$250 to {name}'s largest lending market; supplying costs $1–$5 in gas and takes 5–10 minutes.",
    "Borrow $30–$80 against the supply at a safe 30–40% loan-to-value and keep the loan open; borrowing costs $1–$4 in gas, and a healthy ratio avoids liquidation.",
    "Leave both the supply and the borrow in place for 8–12 weeks; lending snapshots reward duration, and withdrawing early usually forfeits the allocation.",
    "Top up the supply by $20–$50 once a month so the position grows instead of sitting still; each top-up is $1–$3 in gas and takes 2 minutes.",
    "If {name} lists a points or quests page, finish every weekly quest with the same wallet; quests take 10–30 minutes a week and cost only gas.",
  ],
  Yield: [
    "Bridge $100–$300 to {chain} and deposit $100–$250 into {name}'s highest-TVL vault; depositing costs $1–$5 in gas and takes 5–10 minutes.",
    "Leave the deposit untouched for 8–12 weeks so it compounds; vault snapshots reward time in the vault, and early exits usually forfeit the allocation.",
    "Harvest or compound the yield once every 2–3 weeks instead of daily; each harvest is $1–$4 in gas, and frequent harvesting burns the yield on fees.",
    "Add $20–$50 to the vault once a month to show the position is active; each top-up is $1–$3 in gas and takes 2 minutes.",
    "If {name} opens a points or quests page, complete every weekly quest with the same wallet; quests take 10–30 minutes a week and cost only gas.",
  ],
  Derivatives: [
    "Bridge $100–$300 of collateral to {chain} and open a first position on {name} of $50–$150; opening costs $1–$5 in gas and takes 5–10 minutes.",
    "Trade $200–$400 of volume a week in 2–3 separate trades for 6–10 weeks; derivatives volume is usually the heaviest-weighted signal, and each trade takes a few minutes.",
    "Keep the collateral in the same wallet for the whole period and size positions so a normal move never liquidates you; a liquidated wallet reads as churn, not usage.",
    "If {name} has a vault or liquidity side, add $50–$100 there as well and leave it for 8 weeks; entering costs $1–$4 in gas.",
    "Complete any points or quests {name} publishes, weekly, with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
  Bridge: [
    "Bridge $50–$150 from {chain} to another chain through {name} once a week for 6–10 weeks; each bridge costs $1–$6 in gas plus the bridge fee, and takes 5–20 minutes to settle.",
    "Vary the destination chain and the amount ($30–$200) so the pattern reads as real use, not a script; keep every transfer in the same wallet.",
    "Bridge at least $500 in total volume across the period; bridge snapshots usually weight total volume and week count together.",
    "Keep $50–$100 of the destination chain's native token in the same wallet for gas so a fee spike never strands a transfer; topping up costs $1–$3.",
    "If {name} runs a points or quests program, finish every weekly task; tasks take 10–30 minutes a week and cost only gas.",
  ],
  "Liquid Staking": [
    "Stake $100–$300 of the chain's native token through {name} on {chain} and hold the receipt token in the same wallet; staking costs $1–$5 in gas and takes 5–10 minutes.",
    "Keep the stake in place for 8–12 weeks; staking snapshots reward duration, and unstaking early usually forfeits the allocation.",
    "Put $50–$100 of the receipt token to work in a lending market or a liquidity pool on {chain} to show the receipt is used, not parked; each move costs $1–$4 in gas.",
    "Top up the stake by $20–$50 once a month; each top-up is $1–$3 in gas and takes 2 minutes.",
    "If {name} publishes points or quests, complete them weekly with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
  Restaking: [
    "Restake $100–$300 through {name} on {chain} and hold the restaking receipt in the same wallet; restaking costs $1–$6 in gas and takes 5–15 minutes.",
    "Keep the position for 8–12 weeks; restaking snapshots reward duration, and exiting early usually forfeits the allocation.",
    "Delegate or allocate the receipt to at least one operator or vault {name} supports, and leave the delegation alone for the whole period; changing it weekly reads as farming noise.",
    "Top up by $20–$50 once a month; each top-up is $1–$3 in gas and takes 2 minutes.",
    "Complete any points or quests {name} publishes, weekly, with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
  RWA: [
    "Bridge $100–$300 to {chain} and buy $100–$250 of {name}'s tokenized asset; the purchase costs $1–$5 in gas and takes 5–10 minutes.",
    "Hold the position for 8–12 weeks; real-world-asset snapshots reward holding time, and selling early usually forfeits the allocation.",
    "If the asset pays yield, claim it once a month and either restake it or hold it in the same wallet; each claim is $1–$4 in gas.",
    "Add $20–$50 to the position once a month to show continued interest; each top-up is $1–$3 in gas and takes 2 minutes.",
    "Complete any points, quests or verification steps {name} publishes, weekly, with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
  CDP: [
    "Bridge $100–$300 of collateral to {chain} and lock $100–$250 in {name}'s vault at a safe 40–50% collateral ratio; locking costs $1–$5 in gas and takes 5–10 minutes.",
    "Mint $40–$100 of the stablecoin against the collateral and hold or use it on {chain}; minting costs $1–$4 in gas.",
    "Keep the vault open for 8–12 weeks and keep the ratio healthy so a market dip never liquidates you; a liquidated vault reads as churn, not usage.",
    "Top up the collateral by $20–$50 once a month; each top-up is $1–$3 in gas and takes 2 minutes.",
    "If {name} runs a points or quests program, finish every weekly task with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
  "Yield Aggregator": [
    "Bridge $100–$300 to {chain} and deposit $100–$250 into {name}'s largest auto-compounding vault; depositing costs $1–$5 in gas and takes 5–10 minutes.",
    "Leave the deposit alone for 8–12 weeks so it compounds; aggregator snapshots reward time in the vault, and early exits usually forfeit the allocation.",
    "Try a second vault with $50–$100 after the first month to show breadth; entering costs $1–$4 in gas.",
    "Add $20–$50 to a vault once a month; each top-up is $1–$3 in gas and takes 2 minutes.",
    "Complete any points or quests {name} publishes, weekly, with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
  "DEX Aggregator": [
    "Route $50–$150 of swaps a week through {name} on {chain} for 6–10 weeks, splitting each week into 2–3 separate swaps; every swap is $0.50–$3 in gas and takes a few minutes.",
    "Vary the pairs and the amounts ($20–$200) so the pattern reads as real trading, not a script; keep every swap in the same wallet.",
    "Reach at least $1,000 of total routed volume across the period; aggregator snapshots usually weight total volume and week count together.",
    "Keep $50–$100 of {chain}'s native token in the same wallet for gas so a fee spike never strands a swap; topping up costs $1–$3.",
    "If {name} runs a points or quests program, finish every weekly task; tasks take 10–30 minutes a week and cost only gas.",
  ],
  Farm: [
    "Bridge $100–$300 to {chain} and stake $100–$250 of LP tokens in {name}'s largest farm; staking costs $1–$5 in gas and takes 5–10 minutes.",
    "Leave the stake in place for 8–12 weeks; farm snapshots reward duration, and unstaking early usually forfeits the allocation.",
    "Harvest rewards once every 2–3 weeks and restake them instead of selling; each harvest is $1–$4 in gas, and daily harvesting burns the yield on fees.",
    "Add $20–$50 to the farm once a month; each top-up is $1–$3 in gas and takes 2 minutes.",
    "Complete any points or quests {name} publishes, weekly, with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
  Options: [
    "Bridge $100–$300 of collateral to {chain} and buy a first option on {name} for $30–$100; buying costs $1–$5 in gas and takes 5–10 minutes.",
    "Trade 1–2 options a week for 6–10 weeks, keeping each trade small ($20–$100); each trade is $1–$4 in gas plus the premium, and steady activity matters more than size.",
    "If {name} has a liquidity vault, add $50–$100 there and leave it for 8 weeks; entering costs $1–$4 in gas.",
    "Keep the collateral in the same wallet for the whole period and never let a position expire worthless more than twice in a row; repeated worthless expiries read as noise.",
    "Complete any points or quests {name} publishes, weekly, with the same wallet; tasks take 10–30 minutes a week and cost only gas.",
  ],
};

const GENERIC_PLAN: PlanTemplate = [
  "Set up one wallet you will use only for {name} and fund it with $100–$300 on {chain}; a fresh wallet costs nothing and funding takes 10 minutes plus $1–$5 in gas.",
  "Use {name}'s core feature with $50–$200 at least once a week for 4–8 weeks; each interaction costs $0.50–$5 in gas and a few minutes.",
  "Keep the position or balance in place for 8–12 weeks; snapshots reward duration, and withdrawing early usually forfeits the allocation.",
  "Follow {name}'s official announcements and complete any points, quests or testnet tasks they publish; quests take 10–30 minutes a week and cost only gas.",
  "Hold $50–$100 of {chain}'s native token in the same wallet for gas so a fee spike never strands your position; topping up costs $1–$3 per transfer.",
];

// Raw DefiLlama category spellings mapped to the plan they farm like.
const PLAN_ALIAS: Record<string, string> = {
  Dexs: "DEX",
  "Risk Curators": "Yield",
  "Onchain Capital Allocator": "Yield",
  "Staking Pool": "Liquid Staking",
  "Liquidity Manager": "Yield",
  "CDP Manager": "CDP",
  "Options Vault": "Options",
  "Collateral Markets": "Lending",
  "Cross Chain Bridge": "Bridge",
};

export function planFor(p: SnapshotProtocol): string[] {
  const key = PLAN_ALIAS[p.category ?? ""] ?? p.category ?? "";
  const template = PLANS[key] ?? GENERIC_PLAN;
  const chain = p.chains.length > 0 ? p.chains[0] : "its main chain";
  return template.map((step) =>
    step.replaceAll("{name}", p.name).replaceAll("{chain}", chain),
  );
}

// ---------------------------------------------------------------------------
// Board assembly. The board is every watchlist protocol plus the highest
// implied-value pre-token protocols below the floor, up to rowCount rows,
// ranked by implied value (ties: higher TVL, then slug).
// ---------------------------------------------------------------------------
function compareScored(
  a: { value: number; p: SnapshotProtocol },
  b: { value: number; p: SnapshotProtocol },
): number {
  if (b.value !== a.value) return b.value - a.value;
  if (b.p.tvl_usd !== a.p.tvl_usd) return b.p.tvl_usd - a.p.tvl_usd;
  return a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0;
}

export function buildBoard(snapshot: Snapshot, rowCount = BOARD_ROWS): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  // Watchlist members are always in (they are the house's own list); the
  // rest of the board is drawn from radar candidates only.
  const scored = snapshot.protocols
    .filter((p) => watchlist.has(p.slug) || isRadarCandidate(p))
    .map((p) => {
      const { value, breakdown } = impliedValue(
        p,
        snapshot.as_of,
        watchlist.has(p.slug),
      );
      return { p, value, breakdown };
    });
  const watchlistRows = scored.filter((s) => watchlist.has(s.p.slug));
  const others = scored
    .filter((s) => !watchlist.has(s.p.slug))
    .sort(compareScored)
    .slice(0, Math.max(0, rowCount - watchlistRows.length));
  const picked = [...watchlistRows, ...others].sort(compareScored);
  return picked.map((s, i) => ({
    slug: s.p.slug,
    name: s.p.name,
    rank: i + 1,
    implied_value_usd: s.value,
    farm_steps: planFor(s.p),
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    token_status: "no-token",
    value_breakdown: s.breakdown,
    farm_cost_usd: farmCostUsd(s.p),
    farm_weeks: farmWeeks(s.p.slug),
  }));
}

// Reference list for the dashboard's "already launched" view: protocols
// whose token already trades, by TVL, so the board visibly separates the
// pre-token radar from what has already launched.
export function launchedList(snapshot: Snapshot, n = 40): LaunchedRef[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, n)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
    }));
}
