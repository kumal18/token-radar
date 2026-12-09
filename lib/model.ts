// Token launch radar: the model.
//
// Question the board answers: if this pre-token protocol issued its token
// today, what would the market plausibly say it is worth? The answer is built
// only from the snapshot's own figures, in four stated steps:
//
//   1. Peer multiple. Protocols that already trade are grouped by category;
//      each category's multiple is the MEDIAN market-cap / TVL ratio of its
//      traded members (TVL >= $5M, at least 3 members, else the board-wide
//      median). A pre-token protocol inherits its own category's multiple:
//      what the market already pays per dollar of TVL for the same kind of
//      business. Multiples are clamped to [0.05, 2.5] so one thin category
//      cannot dominate the board.
//   2. Base value = TVL x peer multiple.
//   3. Momentum: the 7-day TVL change, clamped to [-50%, +100%], moves the
//      value by 0.6 of itself: a protocol gaining TVL is worth more than a
//      shrinking one with the same stock.
//   4. Seasoning and reach: a protocol that has run longer with no token has
//      more holders waiting on the launch, and one live on more chains has
//      more distribution. Seasoning runs 0.55 (new) to 1.0 (4 years);
//      reach adds 2% per extra chain, up to +10%.
//
// implied = base x momentum x seasoning x reach, rounded to whole dollars.
//
// No protocol name is ever special-cased; the same code scores every row, and
// the dashboard restates the arithmetic so a reader can recompute any row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, restated in the dashboard's method panel. */
export interface ModelConstants {
  peer_min_tvl: number;
  peer_min_members: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  seasoning_floor: number;
  seasoning_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max_extra: number;
  board_min_tvl: number;
  board_max_rows: number;
  live_rows: number;
}

export const MODEL: ModelConstants = {
  peer_min_tvl: 5_000_000,
  peer_min_members: 3,
  multiple_floor: 0.05,
  multiple_cap: 2.5,
  growth_weight: 0.6,
  growth_floor_pct: -50,
  growth_cap_pct: 100,
  seasoning_floor: 0.55,
  seasoning_days: 1460,
  unknown_age_days: 270,
  chain_step: 0.02,
  chain_max_extra: 5,
  board_min_tvl: 10_000_000,
  board_max_rows: 300,
  live_rows: 36,
};

export const MODEL_VERSION = 'peer-calibrated-2';

/** One category's calibration: the multiple and how many traded peers set it. */
export interface CategoryMultiple {
  category: string;
  multiple: number;
  peers: number;
  fallback: boolean;
}

/** A farm step as board.json carries it: one string, action plus cost and time. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    peer_count: number;
    multiple_fallback: boolean;
    momentum_multiplier: number;
    seasoning_multiplier: number;
    reach_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact row: everything the page renders, farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  category_multiple: number;
  peer_count: number;
  multiple_fallback: boolean;
  momentum_multiplier: number;
  seasoning_multiplier: number;
  reach_multiplier: number;
  farm_steps: string[];
}

/** A traded protocol, shown in the Live view at the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  scanned: number;
  pre_token: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  board_total_usd: number;
  global_multiple: number;
  categories: CategoryMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when a date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(values: number[]): number {
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const clampMultiple = (m: number, model: ModelConstants): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, m));

/**
 * The peer calibration: one multiple per category, from the traded protocols
 * in the snapshot itself. Categories with too few traded members take the
 * board-wide median and say so (`fallback`), so the dashboard never presents
 * a two-protocol guess as a measured price.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, CategoryMultiple>; global: CategoryMultiple } {
  const traded = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= model.peer_min_tvl);
  const globalMedian = traded.length > 0 ? median(traded.map((p) => p.mcap_usd! / p.tvl_usd)) : 0.2;
  const global: CategoryMultiple = { category: '(all categories)', multiple: round4(clampMultiple(globalMedian, model)), peers: traded.length, fallback: false };
  const groups = new Map<string, number[]>();
  for (const p of traded) {
    const key = p.category ?? '(uncategorised)';
    const list = groups.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    groups.set(key, list);
  }
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, ratios] of groups) {
    if (ratios.length >= model.peer_min_members) {
      byCategory.set(category, { category, multiple: round4(clampMultiple(median(ratios), model)), peers: ratios.length, fallback: false });
    } else {
      byCategory.set(category, { category, multiple: global.multiple, peers: ratios.length, fallback: true });
    }
  }
  return { byCategory, global };
}

/** The multiple one protocol is priced with, and the calibration behind it. */
function multipleFor(p: SnapshotProtocol, cal: ReturnType<typeof calibrate>): CategoryMultiple {
  const hit = cal.byCategory.get(p.category ?? '(uncategorised)');
  if (hit !== undefined) return hit;
  return { category: p.category ?? '(uncategorised)', multiple: cal.global.multiple, peers: 0, fallback: true };
}

/** The four factors and the implied value one protocol gets under `model`. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  cal: ReturnType<typeof calibrate>,
  model: ModelConstants = MODEL,
): { implied: number; mult: CategoryMultiple; momentum: number; seasoning: number; reach: number; age: number | null } {
  const mult = multipleFor(p, cal);
  const growthPct = Math.min(model.growth_cap_pct, Math.max(model.growth_floor_pct, finite(p.change_7d, 0)));
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  // The factors are rounded to 4 places BEFORE the multiplication, and the
  // rounded factors are what board.json and data.js carry: the dashboard can
  // then recompute any row's implied value from its printed factors and land
  // on the same dollar.
  const momentum = round4(1 + (growthPct / 100) * model.growth_weight);
  const seasoning = round4(model.seasoning_floor + (Math.min(Math.max(ageForModel, 0), model.seasoning_days) / model.seasoning_days) * (1 - model.seasoning_floor));
  const reach = round4(1 + model.chain_step * Math.min(Math.max(p.chains.length - 1, 0), model.chain_max_extra));
  const implied = Math.max(1, Math.round(p.tvl_usd * mult.multiple * momentum * seasoning * reach));
  return { implied, mult, momentum, seasoning, reach, age };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/**
 * Categories that are not launch candidates at all: wrapped, staked or
 * bridged products of tokens that already trade (a wrapped BTC vehicle does
 * not launch a token; its underlying already has one), plus exchanges. The
 * board's eligibility uses the same lines the watchlist itself was drawn
 * with, so the early rows and the floor describe one universe.
 */
export const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'Stablecoin Wrapper']);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol may be ranked: pre-token, an eligible category, not a versioned pool of another. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !EXCLUDED_CATEGORIES.has(p.category ?? '') && !VERSIONED.test(p.name);
}

/** The board: every watchlist slug, plus the strongest rankable early protocols down to $10M of TVL. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const cal = calibrate(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd >= model.board_min_tvl)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  for (const p of early) {
    if (chosen.size >= model.board_max_rows) break;
    chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, cal, model) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: s.mult.multiple,
      peer_count: s.mult.peers,
      multiple_fallback: s.mult.fallback,
      momentum_multiplier: round4(s.momentum),
      seasoning_multiplier: round4(s.seasoning),
      reach_multiplier: round4(s.reach),
      age_days: s.age,
    },
    farm_steps: farmPlan(s.p, s.age),
  }));
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Position size for a farm, scaled to the protocol's own TVL so small farms stay proportional. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long a position should season, from the protocol's age: younger launches get longer windows. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's core farming action, in words a reader can act on. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('dex')) return `Open a $${capital} USDC/ETH liquidity position in ${n}'s deepest pool on ${chain}, then route two swaps a week through your own position so the wallet shows real trading, not a parked deposit`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${n} on ${chain}, borrow no more than 40% against it, and repay and re-borrow once a month so both sides of the market see the wallet`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return `Post $${capital} of USDC margin on ${n}, run one small hedged pair (long spot, short perp of the same size) and rebalance it weekly so the account accrues fees and history without directional risk`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Bridge $${capital} of USDC to ${chain} through ${n}, spend it in one app on the far side, and bridge a smaller amount back a week later so both directions count`;
  if (c.includes('yield') || c.includes('aggregator') || c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into the largest ${n} vault on ${chain} and leave the shares untouched; vault shares are the receipt most points programs snapshot`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the base asset through ${n} on ${chain} and keep the liquid receipt in the same wallet for the whole window`;
  if (c.includes('prediction')) return `Fund $${capital} on ${n} and take one position in three different markets a week, sized under $25 each, so the wallet reads as a regular, not a whale`;
  if (c.includes('stable')) return `Mint $${capital} of ${n}'s stable asset on ${chain} against USDC collateral and hold the minted asset in the farming wallet`;
  if (c.includes('rwa')) return `Mint $${capital} of ${n}'s yield asset on ${chain} and hold it to term; RWA programs reward duration more than turnover`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${n} on ${chain} for the longest term offered and keep the policy NFT in the wallet`;
  if (c.includes('privacy')) return `Shield $${capital} through ${n} on ${chain}, make two private transfers between your own wallets, and unshield half after two weeks`;
  if (c.includes('launchpad') || c.includes('token')) return `Take part in one ${n} launch on ${chain} with no more than $${Math.max(25, Math.round(capital / 4))} and hold the allocation instead of flipping it on day one`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} through its main app and keep the position open; a live, sized position is what a launch snapshot can see`;
}

/** The weekly routine for the category, so the wallet ages like a user's, not a bot's. */
function weeklyRoutine(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('dex')) return `Each week make 2 swaps between $20 and $60 through ${p.name}; steady small volume over months is the pattern launch rewards are built on`;
  if (c.includes('lend') || c.includes('cdp')) return `Each week adjust the position once on ${p.name} (a partial repay, a top-up or a collateral swap) so the wallet never sits frozen for a full snapshot period`;
  if (c.includes('bridge')) return `Each week bridge one small amount ($15-$40) through ${p.name} in alternating directions; direction changes matter more than size`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Each week rebalance the hedge on ${p.name} once and pay the funding either way; an account that only opens and never maintains reads as abandoned`;
  return `Each week make one small qualifying action on ${p.name} (a deposit top-up, a claim, a vote or a swap under $40) so every weekly snapshot in the window contains the wallet`;
}

/**
 * A protocol's farm plan: six steps, every one with its cost and its time.
 * The plan is generated from the protocol's own record (category, chains,
 * TVL, age); no name is written by hand anywhere in it.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = chain === 'Ethereum' ? 12 : 3;
  const steps = [
    `Start with a fresh wallet funded only from an exchange withdrawal, and keep its seed phrase on paper, never in a screenshot or a cloud note. Cost: about $${gas} of gas to fund and make the first transaction. Time: 10 minutes, once.`,
    `${coreAction(p, capital, chain)}. Cost: $${capital} of working capital plus about $${gas} of gas. Time: 20 minutes to set up.`,
    `${weeklyRoutine(p)}. Cost: about $${Math.max(1, Math.round(gas / 2))} of gas a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days without emptying the wallet; snapshots for launch rewards are taken unannounced, and a wallet that exits early is indistinguishable from one that never farmed. Cost: the $${capital} stays deployed and cannot be used elsewhere. Time: ${hold} days.`,
    `Once a month, open ${p.name}'s own app and check its points, rewards or governance page from inside the app; claim only what that page itself offers and never pay a third party to "unlock" a claim. Cost: nothing to check, about $${gas} of gas only if a real claim is offered. Time: 10 minutes a month.`,
    `Keep a farm log with the wallet address, every date, transaction and balance, and unwind in the reverse order you entered (withdraw, unbridge, close) once the window ends or a token is announced. Cost: nothing but the log itself. Time: 5 minutes a week to keep, 30 minutes to unwind.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

/** The traded protocols for the Live view, by market cap, with their own mcap/TVL ratios. */
export function liveRows(snapshot: Snapshot, model: ModelConstants = MODEL): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, model.live_rows)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot, model);
  const cal = calibrate(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const categories = [...cal.byCategory.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    scanned: snapshot.protocols.length,
    pre_token: snapshot.protocols.filter(isPreToken).length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    live_size: live.length,
    board_total_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
    global_multiple: cal.global.multiple,
    categories,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      age_days: r.age_days,
      watchlist: r.watchlist,
      implied_value_usd: r.implied_value_usd,
      category_multiple: r.model.category_multiple,
      peer_count: r.model.peer_count,
      multiple_fallback: r.model.multiple_fallback,
      momentum_multiplier: r.model.momentum_multiplier,
      seasoning_multiplier: r.model.seasoning_multiplier,
      reach_multiplier: r.model.reach_multiplier,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
