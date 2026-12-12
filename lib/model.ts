// Token Radar model: probability-weighted implied launch value from the sealed snapshot alone.
//
// Idea in one line: a pre-token protocol is worth farming when (a) token-bearing peers in its
// category trade at a meaningful market-cap / TVL multiple, (b) its own TVL is large and not
// collapsing, and (c) a token is actually plausible for its kind of business. The board ranks by
// expected value = gross implied launch value x P(token within ~24 months), with both factors
// shown separately so a reader can disagree with either one.
//
// What the snapshot does NOT contain: fees, revenue, users, points programmes, team statements.
// So no fee multiple is invented, no airdrop is promised, and P(token) is a stated prior by
// business type, adjusted only by snapshot fields. Peer-multiple accuracy is measured by
// deterministic 5-fold cross-validation on the token-bearing protocols (see validatePeers);
// launch probability cannot be backtested from one snapshot and is labelled a prior, not a fit.

export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: Protocol[]; watchlist: string[];
}
export interface Row {
  slug: string; name: string; rank: number; implied_value_usd: number; farm_steps: string[];
  category: string; chains: string[]; tvl_usd: number; change_7d: number | null;
  listed_at: string | null; tier: string; gross_value_usd: number; prob_token: number;
  peer_multiple: number; peer_count: number; score: number; verdict: string;
  evidence: string[]; risks: string[]; capital: string; time: string;
}

const EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX']);
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const VERSION_END = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

// P(token in ~24m) prior by business type. Governance-token norms are strong for exchanges,
// lending and derivatives; curators, RWA issuers and CeDeFi firms more often monetise equity,
// fees to a company, or a parent token, so their prior is deliberately low despite large TVL.
const TOKEN_PRIOR: Record<string, number> = {
  'Dexs': 0.62, 'Derivatives': 0.66, 'Lending': 0.58, 'Yield': 0.52, 'Yield Aggregator': 0.5,
  'Basis Trading': 0.48, 'Prediction Market': 0.55, 'Launchpad': 0.55, 'Farm': 0.5,
  'Collateral Markets': 0.55, 'Restaking': 0.52, 'Governance Incentives': 0.6,
  'Onchain Capital Allocator': 0.42, 'Liquidity Manager': 0.45, 'CDP': 0.38,
  'Stablecoin Issuer': 0.3, 'Stablecoin Wrapper': 0.28, 'Dual-Token Stablecoin': 0.35,
  'Risk Curators': 0.24, 'RWA': 0.26, 'CeDeFi': 0.2, 'Insurance': 0.4, 'Chain': 0.34,
  'Payments': 0.22, 'Privacy': 0.45, 'Synthetics': 0.45, 'Indexes': 0.4, 'Token Locker': 0.45,
  'Staking Pool': 0.3, 'CDP Manager': 0.35, 'OTC Marketplace': 0.3, 'Crypto Card Issuer': 0.3,
  'Cross Chain Bridge': 0.3, 'DOR': 0.35, 'AI Agents': 0.5, 'Uncollateralized Lending': 0.5,
};
const DEFAULT_PRIOR = 0.38;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: protocols/watchlist missing');
  }
  return raw;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor((s.length - 1) / 2)]!;
};
const money = (x: number): string =>
  x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x / 1e3)}k`;

function ageDays(p: Protocol, asOf: string): number | null {
  if (!p.listed_at) return null;
  const ms = Date.parse(asOf) - Date.parse(p.listed_at);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : null;
}

/** Token-bearing peers: a recorded token with both market cap and TVL to form a multiple. */
function peersOf(snap: Snapshot): Protocol[] {
  return snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0
    && (p.gecko_id !== null || p.symbol !== null));
}

/**
 * Log-linear peer model: log(mcap) = a + b*log(TVL) + category effect. A raw mcap/TVL multiple
 * was tried first and cross-validated badly (giant TVL extrapolated linearly); b < 1 dampens
 * that. Category effects are mean residuals shrunk by n/(n+8), so a two-peer category barely
 * moves off the global line. TVL still explains only part of market cap — see validatePeers —
 * so every gross value is an order-of-magnitude claim and the dashboard shows a wide band.
 */
interface PeerFit { a: number; b: number; adj: Map<string, number>; count: Map<string, number> }
function fitPeers(peers: Protocol[]): PeerFit {
  const xs = peers.map((p) => Math.log(p.tvl_usd));
  const ys = peers.map((p) => Math.log(p.mcap_usd!));
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  let num = 0; let den = 0;
  peers.forEach((_, i) => { num += (xs[i]! - mx) * (ys[i]! - my); den += (xs[i]! - mx) ** 2; });
  const b = clamp(num / den, 0.2, 1.1); const a = my - b * mx;
  const resid = new Map<string, number[]>(); const count = new Map<string, number>();
  for (const p of peers) {
    const k = p.category ?? 'Uncategorised';
    resid.set(k, [...(resid.get(k) ?? []), Math.log(p.mcap_usd!) - (a + b * Math.log(p.tvl_usd))]);
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const adj = new Map<string, number>();
  for (const [k, v] of resid) adj.set(k, v.reduce((s, x) => s + x, 0) / (v.length + 8));
  return { a, b, adj, count };
}
function peerValue(fit: PeerFit, tvl: number, category: string | null): number {
  return Math.exp(fit.a + fit.b * Math.log(Math.max(tvl, 1)) + (fit.adj.get(category ?? 'Uncategorised') ?? 0));
}
// How much of TVL is plausibly the protocol's own value base. Curator/allocator TVL is assets
// managed for others; RWA TVL is largely the underlying asset. Counting it 1:1 overstates them.
const CAPTURE: Record<string, number> = {
  'Risk Curators': 0.25, 'Onchain Capital Allocator': 0.4, 'RWA': 0.5, 'CDP': 0.65,
  'Stablecoin Wrapper': 0.4, 'Payments': 0.5, 'Chain': 0.7, 'CeDeFi': 0.5,
};

/**
 * Honest validation of the only fitted part: predict a token peer's market cap from TVL x the
 * peer multiple estimated without its fold (deterministic folds by slug hash). Reports log-space
 * error and how often the estimate lands within 2x. No launch labels exist in one snapshot, so
 * no AUC/Brier for P(token) is claimed anywhere in this entry.
 */
export function validatePeers(snap: Snapshot): Record<string, number> {
  const peers = peersOf(snap);
  const fold = (slug: string): number => {
    let h = 0; for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 5;
  };
  const absErrs: number[] = []; let within2x = 0; let ssRes = 0; let ssTot = 0;
  const meanLog = peers.reduce((a, p) => a + Math.log(p.mcap_usd!), 0) / peers.length;
  for (let f = 0; f < 5; f++) {
    const fit = fitPeers(peers.filter((p) => fold(p.slug) !== f));
    for (const p of peers.filter((q) => fold(q.slug) === f)) {
      const err = Math.log(peerValue(fit, p.tvl_usd, p.category)) - Math.log(p.mcap_usd!);
      absErrs.push(Math.abs(err)); ssRes += err * err;
      ssTot += (Math.log(p.mcap_usd!) - meanLog) ** 2;
      if (Math.abs(err) <= Math.log(2)) within2x++;
    }
  }
  return {
    peer_count: peers.length,
    median_abs_log_error: Math.round(median(absErrs) * 1000) / 1000,
    within_2x_share: Math.round((within2x / peers.length) * 1000) / 1000,
    log_r2: Math.round((1 - ssRes / ssTot) * 1000) / 1000,
  };
}

function classify(p: Protocol, snap: Snapshot): string {
  if (snap.watchlist.includes(p.slug)) return 'watchlist';
  return p.tvl_usd >= snap.floor_usd ? 'house-excluded' : 'early';
}

/** Plausibly pre-token: no token recorded, and not a wrapped/staked/bridged product. */
function isCandidate(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null && !EXCLUDED.has(p.category ?? '')
    && !WRAPPED_WORD.test(p.name) && !VERSION_END.test(p.name) && p.tvl_usd > 0;
}

function farmPlan(p: Protocol, tier: string, prob: number): { steps: string[]; capital: string; time: string } {
  const chain = p.chains[0] ?? 'its main chain';
  const cat = p.category ?? 'DeFi';
  const big = p.tvl_usd >= 2e8; const mid = p.tvl_usd >= 5e7;
  const capital = big ? '$500-$5,000 test size' : mid ? '$200-$2,000 test size' : '$50-$500 test size';
  const action: Record<string, string> = {
    'Dexs': `Provide a small LP position and make a few real swaps on ${chain}; volume and LP depth are the usual eligibility signals, wash volume is not.`,
    'Lending': `Supply a stablecoin and borrow a small amount against it on ${chain}, then repay; both sides of the book usually count, liquidation risk does not.`,
    'Derivatives': `Trade small, real size on ${chain} and keep margin modest; fees paid and open interest held over weeks usually matter more than one large trade.`,
    'Risk Curators': `Deposit into one curated vault on ${chain} only after reading who curates it and what it holds; curator TVL is other people's yield, not a points promise.`,
    'RWA': `Check eligibility and KYC first, then hold a small position on ${chain}; RWA products often reward holders, if anyone, and may never issue a token.`,
    'Yield': `Deposit a small amount into the core vault on ${chain} and leave it through one full epoch; hopping in for a snapshot week rarely survives sybil filters.`,
  };
  const main = action[cat]
    ?? `Use the core product on ${chain} with a small real position for several weeks; genuine usage over time is the only signal every past launch has rewarded.`;
  const steps = [
    tier === 'house-excluded'
      ? `Verify first: ${p.name} is above the $50M floor but off the house watchlist, so check for a parent protocol or parent token before spending anything.`
      : `Verify first: confirm ${p.name} still records no token and read its own docs for any points or season rules before depositing.`,
    main,
    `Size it as ${capital}, money you can leave for 3-6 months; gas and spread on ${chain} are the certain cost, any token is not.`,
    `Stay active monthly: one genuine transaction, claim or vote per month on ${chain}, from one wallet you control; do not farm with many wallets.`,
    prob >= 0.45
      ? `Review monthly: add only if TVL and usage hold up, exit if TVL halves, the team rules out a token, or a parent token claims the value instead.`
      : `Treat this as a low-probability ticket: review monthly, and exit if TVL keeps falling or the business confirms an equity-only model.`,
  ];
  return { steps, capital, time: '30-60 min setup, then ~15 min/month' };
}

export function buildRadar(snap: Snapshot): { board: Row[]; radar: Record<string, unknown> } {
  const peers = peersOf(snap);
  const fit = fitPeers(peers);
  const live = snap.protocols.filter((p) => p.gecko_id !== null || p.symbol !== null).length;
  const rows: Row[] = [];
  for (const p of snap.protocols.filter(isCandidate)) {
    const tier = classify(p, snap);
    const count = fit.count.get(p.category ?? 'Uncategorised') ?? 0;
    const capture = CAPTURE[p.category ?? ''] ?? 1;
    const age = ageDays(p, snap.as_of);
    const growth = p.change_7d === null ? 0 : Math.tanh(p.change_7d / 25);
    // Gross implied launch value: log-linear peer fit on capture-adjusted TVL, then small
    // breadth / momentum / maturity adjustments. peer_multiple is reported as gross/TVL.
    const breadth = 1 + 0.04 * Math.log2(1 + p.chains.length);
    const momentum = 1 + 0.15 * growth;
    const maturity = age === null ? 0.92 : age < 90 ? 0.78 : age < 365 ? 0.94 : 1.0;
    const gross = peerValue(fit, p.tvl_usd * capture, p.category) * breadth * momentum * maturity;
    const multiple = gross / p.tvl_usd;
    // Probability: category prior, then snapshot-only adjustments in logit space.
    let logit = Math.log((TOKEN_PRIOR[p.category ?? ''] ?? DEFAULT_PRIOR)
      / (1 - (TOKEN_PRIOR[p.category ?? ''] ?? DEFAULT_PRIOR)));
    logit += 0.18 * clamp(Math.log10(p.tvl_usd / 5e7), -1, 1.6); // scale helps a little, capped
    logit += 0.35 * growth;                                        // growing TVL, live team
    logit += age === null ? -0.15 : age < 90 ? -0.35 : age > 1095 ? -0.55 : age > 730 ? -0.3 : 0.1;
    logit += 0.03 * Math.min(p.chains.length, 6);                  // breadth = distribution
    if (tier === 'house-excluded') logit -= 0.9;                   // likely a parent product
    if (p.chains.length === 1) logit -= 0.12;                      // single-chain concentration
    const prob = clamp(1 / (1 + Math.exp(-logit)), 0.02, 0.9);
    const expected = Math.max(1000, Math.round(gross * prob));
    const plan = farmPlan(p, tier, prob);
    const evidence = [
      `TVL ${money(p.tvl_usd)} on ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'} (${p.chains.slice(0, 4).join(', ')}${p.chains.length > 4 ? ', ...' : ''})`,
      `Peer fit (${count} token peers in category) implies ${multiple.toFixed(2)}x TVL gross; capture-adjusted TVL factor ${capture}`,
      p.change_7d === null ? '7-day TVL change not reported in the snapshot'
        : `7-day TVL change ${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`,
      age === null ? 'Listing date not reported; treated as unproven age'
        : `Tracked since ${p.listed_at} (${age} days at snapshot) with no token recorded`,
    ];
    const risks = [
      tier === 'house-excluded'
        ? 'Above the floor but off the watchlist: a parent protocol/token may already capture this value'
        : 'No token is recorded, which is not proof none exists or is planned',
      prob < 0.3 ? 'Low token probability for this business type; equity or parent-token capture is plausible'
        : 'Token timing and airdrop share are unknown; expected value is not a promised payout',
      p.change_7d !== null && p.change_7d < -10 ? 'TVL falling fast in the snapshot week; momentum haircut applied'
        : 'TVL can be mercenary and leave before any launch; snapshot is one frozen week',
    ];
    rows.push({
      slug: p.slug, name: p.name, rank: 0, implied_value_usd: expected, farm_steps: plan.steps,
      category: p.category ?? 'Uncategorised', chains: p.chains, tvl_usd: p.tvl_usd,
      change_7d: p.change_7d, listed_at: p.listed_at, tier,
      gross_value_usd: Math.round(gross), prob_token: Math.round(prob * 1000) / 1000,
      peer_multiple: Math.round(multiple * 1000) / 1000, peer_count: count,
      score: Math.round(prob * 100), capital: plan.capital, time: plan.time, evidence, risks,
      verdict: prob >= 0.55 ? 'Farm deliberately' : prob >= 0.4 ? 'Farm small, review monthly'
        : prob >= 0.25 ? 'Watchlist ticket only' : 'Probably no token: minimal effort',
    });
  }
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; });
  const radar: Record<string, unknown> = {
    as_of: snap.as_of, source: snap.source, floor_usd: snap.floor_usd,
    universe: snap.protocols.length, watchlist_size: snap.watchlist.length,
    live_token_protocols: live, board_size: rows.length,
    validation: validatePeers(snap), rows,
  };
  return { board: rows, radar };
}

export function boardIssue(board: Row[], snap: Snapshot): string | null {
  if (board.length < 100) return `only ${board.length} rows`;
  const slugs = new Set(board.map((r) => r.slug));
  for (const s of snap.watchlist) if (!slugs.has(s)) return `watchlist slug missing: ${s}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return 'values rise with rank';
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.some((s) => s.trim().length < 20 || s.trim().length > 600)) {
      return `farm steps out of range: ${r.slug}`;
    }
  }
  return null;
}

export function dataScript(radar: Record<string, unknown>): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
