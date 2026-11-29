/**
 * TREND ENGINE — keeps creative concepts FRESH and RELATABLE to what prop-firm
 * traders care about RIGHT NOW, so a trader instantly relates to the creative.
 *
 * Hybrid design (user choice 2026-07-07):
 *   • CURATED_TRENDS — a hand-curated base of current 2026 prop-trading angles
 *     (payout speed, zero-denial trust, instant funding, rule-freedom, …), seeded
 *     from real industry research. Always available, zero external calls.
 *   • refreshTrendsIfStale() — a best-effort DAILY web-search refresh (OpenAI
 *     web_search) that swaps in live angles. ANY failure silently falls back to
 *     the curated base, so a generation never breaks on it.
 *
 * pickTrend() rotates with anti-repeat so consecutive creatives ride DIFFERENT
 * angles — same discipline as the style-kit + concept-family rotation. The picked
 * angle is fed to the enhancer as a lens; the enhancer still writes the concept,
 * and the claim gate still strips anything unsourced, so no invented figures leak.
 */
import OpenAI from 'openai';

export interface TrendSeed {
  id: string;
  angle: string;      // one-line creative lens the enhancer commits to
  hook: string;       // example hook/eyebrow tone (rewritten, never copied verbatim)
  painPoint: string;  // the trader frustration it speaks to
  proof: string;      // the Hola Prime truth that backs it (gate-safe facts only)
  emotion: string;    // dominant emotional trigger
}

// Curated from live 2026 prop-trading research (payout speed is the #1 quality
// signal; payout-dispute distrust is the biggest fear; instant funding is the
// fastest-growing model; trailing-drawdown/consistency/news rules are the top
// pain points). Every `proof` is an approved Hola Prime fact — never a figure.
export const CURATED_TRENDS: TrendSeed[] = [
  { id: 'one-hour-payout', angle: 'Payout SPEED as the hero — get paid in about an hour, not days or weeks (the #1 quality signal for traders in 2026)', hook: 'Paid in an hour. Not next week.', painPoint: 'waiting days or weeks to actually withdraw earnings', proof: 'Hola Prime settles approved payouts fast, on demand', emotion: 'relief' },
  { id: 'zero-denials', angle: 'Payout TRUST — zero payout denials, the direct antidote to 2026 payout-dispute fear', hook: 'Zero payout denials. Every single time.', painPoint: 'firms denying, clawing back or delaying rightful payouts', proof: 'Hola Prime zero payout denials + a live payout dashboard', emotion: 'trust' },
  { id: 'instant-funding', angle: 'Skip the grind — trade real capital now instead of surviving weeks of evaluation phases', hook: 'Tired of waiting weeks to get funded?', painPoint: 'long multi-phase evaluations before a single funded trade', proof: 'a fast route to trading firm capital', emotion: 'impatience turning to freedom' },
  { id: 'rule-freedom', angle: 'Rule freedom — no punishing consistency rules or news-trading bans (the traders top pain points)', hook: 'No consistency rules. Trade your way.', painPoint: 'trailing drawdowns, consistency rules and news-trading restrictions', proof: 'trader-friendly rules', emotion: 'control' },
  { id: 'breathing-room', angle: 'Trader-first value — more capital and real breathing room, countering the "paid more, got less" complaint', hook: 'More capital. Real breathing room.', painPoint: 'paying more for tighter, firm-favouring restrictions', proof: 'trader-first funding', emotion: 'confidence' },
  { id: 'transparency', angle: 'Radical transparency while the industry is under regulatory scrutiny — a real firm that really pays', hook: 'A firm that actually pays. Proven.', painPoint: 'distrust after high-profile prop-firm blow-ups and disputes', proof: 'Trustpilot 4.6 and Independently Reviewed By Deloitte', emotion: 'security' },
  { id: 'live-dashboard', angle: 'Proof-of-payout — a live payout dashboard you can watch, not just marketing claims', hook: 'Watch every payout. Live.', painPoint: 'opaque, unverifiable payout promises', proof: 'Hola Prime live payout dashboard', emotion: 'trust' },
  { id: 'scale-edge', angle: 'Scaling ambition — turn a proven edge into serious funded size instead of trading tiny personal capital', hook: 'Your edge deserves real size.', painPoint: 'a good strategy capped by small personal capital', proof: 'funded capital to scale a proven edge', emotion: 'ambition' },
];

// ── Active set: dynamic (web-refreshed) when present & fresh, else curated ──
let _dynamic: TrendSeed[] | null = null;
let _refreshedAtMs = 0;
let _refreshing = false;
const DAY_MS = 24 * 60 * 60 * 1000;

export function getActiveTrends(): TrendSeed[] {
  return _dynamic && _dynamic.length ? _dynamic : CURATED_TRENDS;
}

// ── Anti-repeat rotation ──
const _recent: string[] = [];
const RECENT_CAP = 3;
export function pickTrend(seed = 0): TrendSeed {
  const all = getActiveTrends();
  const fresh = all.filter((t) => !_recent.includes(t.id));
  const pool = fresh.length ? fresh : all;
  const t = pool[Math.abs(Math.floor(seed)) % pool.length];
  _recent.push(t.id);
  while (_recent.length > RECENT_CAP) _recent.shift();
  return t;
}

/** Render a trend as a compact lens for the enhancer's concept prompt. */
export function trendToPromptContext(t: TrendSeed): string {
  return [
    `Angle: ${t.angle}`,
    `Speaks to this trader frustration: ${t.painPoint}`,
    `Example hook TONE (rewrite it fresh — do NOT copy verbatim): "${t.hook}"`,
    `Emotional trigger: ${t.emotion}`,
    `Only claim what is true and approved (${t.proof}); never invent numbers, %, or timeframes.`,
  ].join('\n');
}

/**
 * Best-effort DAILY refresh of the active trend set from live web search.
 * Never throws — any failure keeps the curated base. Set TRENDS_WEBSEARCH=0 to
 * disable the network call entirely (curated-only).
 */
export async function refreshTrendsIfStale(): Promise<void> {
  if (process.env.TRENDS_WEBSEARCH === '0') return;
  if (!process.env.OPENAI_API_KEY) return;
  if (_refreshing) return;
  if (_dynamic && Date.now() - _refreshedAtMs < DAY_MS) return; // still fresh
  _refreshing = true;
  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 60_000, maxRetries: 1 });
    // Responses API + web_search tool. Cast to any so we don't couple to a
    // specific SDK type version — the call is fully guarded below.
    const resp: any = await (client as any).responses.create({
      model: process.env.TRENDS_MODEL || 'gpt-4o',
      tools: [{ type: 'web_search_preview' }],
      input:
        'Search the web for what is TRENDING in the prop trading / funded-trader industry this month (payout speed, instant funding, trader pain points, trust/transparency, promos). ' +
        'Return ONLY a JSON array of 6-8 objects, keys: id (kebab-case), angle, hook, painPoint, proof, emotion. ' +
        'Angles must be relatable to what traders care about RIGHT NOW. Keep each field one short sentence. Do NOT invent statistics or specific numbers.',
    });
    const text: string = resp?.output_text || '';
    const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
    const cleaned: TrendSeed[] = (Array.isArray(arr) ? arr : [])
      .filter((x: any) => x && x.angle && x.hook)
      .map((x: any, i: number) => ({
        id: String(x.id || `web-${i}`),
        angle: String(x.angle),
        hook: String(x.hook),
        painPoint: String(x.painPoint || ''),
        proof: String(x.proof || ''),
        emotion: String(x.emotion || ''),
      }));
    if (cleaned.length >= 4) {
      _dynamic = cleaned;
      _refreshedAtMs = Date.now();
      console.log(`[Trends] ✓ refreshed ${cleaned.length} live angles from web search`);
    }
  } catch (e: any) {
    console.warn('[Trends] web refresh failed — using curated base:', String(e?.message || e).slice(0, 140));
  } finally {
    _refreshing = false;
  }
}
