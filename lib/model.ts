// Token launch radar — model written for this entry (Node 22, stdlib only).
//
// One sealed snapshot in, one ranked board out. The board ranks pre-token
// protocols by an implied launch value computed only from the snapshot's own
// figures — TVL, seven-day growth, age with no token, and how many chains
// the protocol already runs on. No protocol name is ever special-cased.
//
//   implied = round( tvl_usd x 0.30
//                    x (1 + clamp(change_7d, -50, 100) / 100 x 0.6)
//                    x (0.55 + 0.45 x min(age_days, 1460) / 1460)
//                    x (1 + 0.04 x min(chains - 1, 5)) )
//
// Age is days since DefiLlama first listed the protocol; an unknown listing
// date uses 365 days. A protocol whose token already trades is never ranked:
// it is set aside in the live view with its market cap, the market's own
// number, not a model's. The watchlist itself is the strict list — TVL at
// or above the floor, no token, and no wrapped, staked or bridged product
// of a token that already trades — while the early radar below the floor
// takes every pre-token protocol that is not an exchange or a versioned
// pool, by TVL.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_max_extra_chains: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.3,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  breadth_step: 0.04,
  breadth_max_extra_chains: 5,
};

export const MODEL_VERSION = 'radar-2';
export const EARLY_ROWS = 160;
export const LIVE_ROWS = 24;

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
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

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(protocol.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max_extra_chains);
  const breadthMult = 1 + model.breadth_step * extraChains;
  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * model.base_multiple * growthMult * maturityMult * breadthMult),
  );
  return { implied, growthPct, growthMult, maturityMult, breadthMult, age };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Rankable for the early radar: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it is ranked, whatever the
  // stricter early-radar rule below would say about its category.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Early radar: pre-token protocols below the floor, strongest TVL first.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: model.base_multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 250_000_000) return 120;
  if (p.tvl_usd >= 50_000_000) return 75;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 540) return 60;
  return 45;
}

/**
 * Farm-plan buckets, keyed only by the snapshot's own fields (category,
 * chains, TVL, age, seven-day growth). A bucket gives a protocol four
 * different actions — the core position, a second action on another chain,
 * the weekly repeat, and the exit — plus the name of the position the
 * weekly check looks for. No protocol name is ever special-cased: two
 * protocols share a plan only when their own records match (same
 * category, same chains, same size band, same age band and same growth
 * direction), and the steps below add the record's own numbers to each.
 */
interface Bucket {
  core: (name: string, capital: number, chain: string) => string;
  second: (name: string, capital: number, chain: string) => string;
  repeat: (name: string, capital: number, chain: string) => string;
  exit: (name: string, capital: number, chain: string) => string;
  position: string;
}

const BUCKETS: { match: (c: string) => boolean; bucket: Bucket }[] = [
  {
    match: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral'),
    bucket: {
      core: (n, k, ch) => `Lend $${k} in USDC on ${n} on ${ch}, then borrow a small amount against it so the position shows both sides.`,
      second: (n, k, ch) => `borrow $${k} against a fresh USDC lend on ${n} on ${ch} and repay half of it the same week`,
      repeat: (n, k, ch) => `Repay a little of the borrow and re-lend the freed USDC on ${n} on ${ch}`,
      exit: (n, k, ch) => `Repay the borrow in full on ${n} on ${ch}, then withdraw the collateral.`,
      position: 'borrow position',
    },
  },
  {
    match: (c) => c.includes('dex') || c.includes('amm') || c.includes('leveraged farm') || c.includes('liquidity'),
    bucket: {
      core: (n, k, ch) => `Add $${k} of liquidity to ${n}'s deepest pool on ${ch} and leave the LP tokens staked in the pool.`,
      second: (n, k, ch) => `add $${k} of liquidity to a second, smaller pool on ${n} on ${ch}`,
      repeat: (n, k, ch) => `Collect the pool fees on ${n} on ${ch} and add them back to the LP position`,
      exit: (n, k, ch) => `Remove the liquidity from ${n} on ${ch} and unstake the LP tokens.`,
      position: 'LP tokens',
    },
  },
  {
    match: (c) => c.includes('yield') || c.includes('basis'),
    bucket: {
      core: (n, k, ch) => `Put $${k} into ${n}'s main yield vault on ${ch} and let the position compound instead of withdrawing weekly.`,
      second: (n, k, ch) => `put $${k} into a second yield vault on ${n} on ${ch} with a different strategy`,
      repeat: (n, k, ch) => `Top the yield vault up by $10 a week on ${n} on ${ch} and let it keep compounding`,
      exit: (n, k, ch) => `Withdraw the full balance from the yield vault on ${n} on ${ch}.`,
      position: 'vault shares',
    },
  },
  {
    match: (c) => c.includes('perpetual') || c.includes('derivative') || c.includes('options'),
    bucket: {
      core: (n, k, ch) => `Post $${k} of USDC as collateral on ${n} on ${ch} and open one small, hedged trade.`,
      second: (n, k, ch) => `open a second small hedged trade on ${n} on ${ch} in the opposite direction`,
      repeat: (n, k, ch) => `Rebalance the hedge on ${n} on ${ch} so the position stays near delta-neutral`,
      exit: (n, k, ch) => `Close the trade on ${n} on ${ch} and withdraw the USDC collateral.`,
      position: 'open position',
    },
  },
  {
    match: (c) => c.includes('bridge'),
    bucket: {
      core: (n, k, ch) => `Bridge $${k} of USDC into ${ch} with ${n}, then put the bridged funds to work in one app on that chain.`,
      second: (n, k, ch) => `bridge $${k} of USDC back across ${n} to ${ch} and use it in a second app there`,
      repeat: (n, k, ch) => `Bridge a small amount each week with ${n}`,
      exit: (n, k, ch) => `Bridge the funds back to your home chain with ${n} and leave nothing bridged behind.`,
      position: 'bridged funds',
    },
  },
  {
    match: (c) => c.includes('stak') || c.includes('restak'),
    bucket: {
      core: (n, k, ch) => `Stake $${k} through ${n} on ${ch} and keep the staking receipt in the same wallet.`,
      second: (n, k, ch) => `stake $${k} through a second staking option on ${n} on ${ch}`,
      repeat: (n, k, ch) => `Restake the staking rewards on ${n} on ${ch} instead of withdrawing them`,
      exit: (n, k, ch) => `Unstake on ${n} on ${ch} and wait out the unbonding period before moving the funds.`,
      position: 'staking receipt',
    },
  },
  {
    match: (c) => c.includes('rwa'),
    bucket: {
      core: (n, k, ch) => `Buy $${k} of ${n}'s tokenised real-world asset on ${ch} and hold it in your farming wallet.`,
      second: (n, k, ch) => `buy $${k} of a second tokenised asset from ${n} on ${ch}`,
      repeat: (n, k, ch) => `Buy a little more of the tokenised asset each month on ${n} on ${ch}`,
      exit: (n, k, ch) => `Sell the tokenised asset position on ${n} on ${ch} back to USDC.`,
      position: 'tokenised holding',
    },
  },
  {
    match: (c) => c.includes('stable') || c.includes('btc') || c.includes('anchor'),
    bucket: {
      core: (n, k, ch) => `Mint $${k} of the stable asset through ${n} on ${ch} and keep the collateral ratio above the minimum.`,
      second: (n, k, ch) => `mint $${k} more of the stable asset through ${n} on ${ch} against fresh collateral`,
      repeat: (n, k, ch) => `Check the collateral ratio on ${n} on ${ch} weekly and top it up if it drifts toward the minimum`,
      exit: (n, k, ch) => `Burn the minted stable asset on ${n} on ${ch} and release the collateral.`,
      position: 'minted position',
    },
  },
  {
    match: (c) => c.includes('payment') || c.includes('card'),
    bucket: {
      core: (n, k, ch) => `Route $${k} of payments through ${n} on ${ch} across at least two separate weeks.`,
      second: (n, k, ch) => `route $${k} of payments through ${n} on ${ch} to a second merchant`,
      repeat: (n, k, ch) => `Route one real payment a week through ${n} on ${ch}`,
      exit: (n, k, ch) => `Settle the remaining balance on ${n} on ${ch} and stop routing through it.`,
      position: 'payment history',
    },
  },
  {
    match: (c) => c.includes('insurance'),
    bucket: {
      core: (n, k, ch) => `Buy $${k} of cover from ${n} on ${ch} and keep the policy active for the full farming period.`,
      second: (n, k, ch) => `buy $${k} of cover for a second protocol from ${n} on ${ch}`,
      repeat: (n, k, ch) => `Keep the cover policy active on ${n} on ${ch} and renew it before it lapses`,
      exit: (n, k, ch) => `Let the cover on ${n} on ${ch} run to the end of its term, then close it.`,
      position: 'cover policy',
    },
  },
  {
    match: (c) => c.includes('prediction'),
    bucket: {
      core: (n, k, ch) => `Fund ${n} with $${k} and take one position in a market that settles after at least a week.`,
      second: (n, k, ch) => `take a second position on ${n} on ${ch} in a market settling in a different week`,
      repeat: (n, k, ch) => `Take one small position a week on ${n} on ${ch} in markets that settle after at least a week`,
      exit: (n, k, ch) => `Settle every open position on ${n} on ${ch} and withdraw the balance.`,
      position: 'open markets',
    },
  },
  {
    match: (c) => c.includes('governance') || c.includes('incentive'),
    bucket: {
      core: (n, k, ch) => `Lock $${k} in ${n}'s governance or incentives contract on ${ch} and vote on one proposal.`,
      second: (n, k, ch) => `vote on a second proposal on ${n} on ${ch} with the locked position`,
      repeat: (n, k, ch) => `Vote on each new proposal on ${n} on ${ch} while the lock is active`,
      exit: (n, k, ch) => `Wait for the lock to end on ${n} on ${ch}, then unlock and withdraw.`,
      position: 'locked votes',
    },
  },
  {
    match: (c) => c.includes('curator') || c.includes('allocator') || c.includes('risk'),
    bucket: {
      core: (n, k, ch) => `Deposit $${k} into a ${n} curated vault on ${ch} and keep the vault shares for the full period.`,
      second: (n, k, ch) => `deposit $${k} into a second curated vault on ${n} on ${ch} with a different risk profile`,
      repeat: (n, k, ch) => `Top the curated vault up by $10 a week on ${n} on ${ch} and re-check its points page`,
      exit: (n, k, ch) => `Redeem the vault shares on ${n} on ${ch} and withdraw the full balance.`,
      position: 'vault shares',
    },
  },
  {
    match: (c) => c.includes('farm'),
    bucket: {
      core: (n, k, ch) => `Deposit $${k} into ${n}'s farm on ${ch} and stake the farm tokens it returns.`,
      second: (n, k, ch) => `deposit $${k} into a second farm pool on ${n} on ${ch}`,
      repeat: (n, k, ch) => `Harvest the farm rewards on ${n} on ${ch} weekly and restake them`,
      exit: (n, k, ch) => `Unstake the farm tokens on ${n} on ${ch} and withdraw the deposit.`,
      position: 'farm position',
    },
  },
  {
    match: (c) => c.includes('launchpad'),
    bucket: {
      core: (n, k, ch) => `Allocate $${k} to a launch on ${n} on ${ch} and hold the allocation through the launch.`,
      second: (n, k, ch) => `allocate $${k} to a second launch on ${n} on ${ch}`,
      repeat: (n, k, ch) => `Join each new launch window on ${n} on ${ch} with a small allocation`,
      exit: (n, k, ch) => `Claim the launch allocation on ${n} on ${ch} and withdraw any unspent funds.`,
      position: 'launch allocation',
    },
  },
  {
    match: (c) => c.includes('index'),
    bucket: {
      core: (n, k, ch) => `Buy $${k} of ${n}'s index tokens on ${ch} and hold them in your farming wallet.`,
      second: (n, k, ch) => `buy $${k} of a second index from ${n} on ${ch}`,
      repeat: (n, k, ch) => `Buy a little more of the index each month on ${n} on ${ch} and rebalance once`,
      exit: (n, k, ch) => `Sell the index tokens on ${n} on ${ch} back to USDC.`,
      position: 'index holding',
    },
  },
  {
    match: (c) => c.includes('chain'),
    bucket: {
      core: (n, k, ch) => `Use $${k} across ${n}'s apps on ${ch}: one deposit, one swap and one transfer in separate weeks.`,
      second: (n, k, ch) => `use $${k} across a second set of ${n} apps on ${ch}: one deposit and one swap`,
      repeat: (n, k, ch) => `Do one on-chain action a week on ${n} on ${ch}: a deposit, a swap or a transfer`,
      exit: (n, k, ch) => `Withdraw from each ${n} app on ${ch} and consolidate the funds in one wallet.`,
      position: 'on-chain activity',
    },
  },
  {
    match: () => true,
    bucket: {
      core: (n, k, ch) => `Deposit $${k} of USDC into ${n} on ${ch} and keep the position open for the full period.`,
      second: (n, k, ch) => `deposit $${k} into a second product on ${n} on ${ch} so the wallet shows two kinds of activity`,
      repeat: (n, k, ch) => `Repeat one small action a week on ${n} on ${ch} — a deposit, a swap or a vote`,
      exit: (n, k, ch) => `Withdraw the full position from ${n} on ${ch}.`,
      position: 'open position',
    },
  },
];

function bucketFor(p: SnapshotProtocol): Bucket {
  const c = (p.category ?? '').toLowerCase();
  for (const b of BUCKETS) if (b.match(c)) return b.bucket;
  return BUCKETS[BUCKETS.length - 1]!.bucket;
}

/** The core farming action for a protocol, from its category and chains. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  return bucketFor(p).core(p.name, capital, chain);
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a
 * time. Every step is derived from the protocol's own record (category,
 * chains, TVL, age, seven-day growth) — no name is ever special-cased.
 * Step 1 carries the record's own context (young, falling, rising, or
 * multi-chain), step 3 is a different action on a second chain, step 4
 * repeats the protocol's own action weekly, step 5's hold and reason
 * follow its age and growth, step 6 checks for its own position, and
 * step 7 exits that position.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : chain;
  const half = Math.max(25, Math.round(capital / 2 / 5) * 5);
  const bucket = bucketFor(p);
  const growth = p.change_7d;
  const openNote =
    age !== null && age < 180
      ? 'The protocol is under six months old, so start with the planned amount only.'
      : growth !== null && growth <= -5
        ? `TVL fell ${Math.abs(growth).toFixed(1)}% in the last week, so fund only the planned amount.`
        : growth !== null && growth >= 10
          ? `TVL rose ${growth.toFixed(1)}% in the last week, so fund promptly before the next snapshot.`
          : p.chains.length >= 5
            ? `It runs on ${p.chains.length} chains — fund on ${chain} first and keep the rest for week two.`
            : `It runs on ${p.chains.length === 1 ? 'one chain' : `${p.chains.length} chains`}, so keep the funding on ${chain}.`;
  const holdNote =
    age !== null && age < 180
      ? `A young protocol's track record is still forming, so the full ${hold} days matter.`
      : growth !== null && growth < 0
        ? 'Hold through the dip rather than selling into it.'
        : growth !== null && growth >= 10
          ? 'TVL is climbing, so let the position ride.'
          : 'Patience is the farm: most of the position is time, not timing.';
  return [
    {
      text: `Open a fresh wallet used only for this farm, fund it with $${capital + 15} in USDC on ${chain}, and store its seed phrase offline on paper. ${openNote}`,
      cost: 'about $3 of gas to fund it',
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 120 ? 8 : 4} of gas`,
      time: '20 minutes to set up',
    },
    {
      text: `In a second week, ${bucket.second(p.name, half, secondChain)} and leave it in place for the rest of the farm.`,
      cost: 'about $3 of gas',
      time: '15 minutes',
    },
    {
      text: `${bucket.repeat(p.name, capital, chain)}, so the wallet shows steady activity, not a single day.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, through at least two monthly snapshots, before you touch the withdrawal button. ${holdNote}`,
      cost: `the $${capital} stays locked in the position`,
      time: `${hold} days`,
    },
    {
      text: `Check the protocol's own points or rewards page once a week and confirm your ${bucket.position} and transactions are showing up there.`,
      cost: 'no fee to check',
      time: '5 minutes a week',
    },
    {
      text: `${bucket.exit(p.name, capital, chain)} Claim only from the link the protocol itself publishes, never from a link in a chat or an email, and write every transaction in a farm log.`,
      cost: 'gas for the claim, and never pay to claim',
      time: '15 minutes',
    },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
