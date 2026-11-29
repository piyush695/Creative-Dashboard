/**
 * STYLE KITS — the typographic + colour + decoration personality of a creative.
 *
 * The team's reference creatives are not one look: some are loud confetti sale
 * posters, some are dark neon-orb offers, some are grunge stamps, some are clean
 * terminal cards. So the overlay must not render every ad in one font/colour.
 *
 * A StyleKit bundles a cohesive treatment — hero/headline/accent/body FONTS, a
 * colour theme, a hook-badge style, a decoration set, the anchor-price strike
 * style and the hero size — and one is picked per generation and ROTATED so
 * consecutive creatives never share a kit (same discipline as the concept
 * families in the enhancer).
 *
 * Fonts are the bundled OFL families in assets/fonts (registered via
 * font-setup.ts / the Dockerfile fontconfig). Adding a family = drop the TTF in
 * assets/fonts and reference its exact name here.
 */

export type HookBadge = 'starburst' | 'chrome' | 'stamp' | 'underline' | 'clean';
export type Decor = 'confetti' | 'stars' | 'orbs' | 'rays' | 'none';
export type StrikeStyle = 'diagonal' | 'flat';

export interface StyleKit {
  id: string;
  name: string;
  fonts: {
    hero: string;      // the giant price / % number
    headline: string;  // the main headline
    accent: string;    // the micro-hook eyebrow / labels
    body: string;      // subheadline + bullets (must stay readable)
  };
  colors: {
    hero: string;      // hero price colour
    headline: string;  // headline colour
    accent: string;    // eyebrow / highlight / promo chip
    body: string;      // subheadline + bullets
    cta: string;       // CTA pill fill
    onLight?: boolean;  // true → text sits on a light/colour-block background (skip dark scrims)
  };
  hookBadge: HookBadge;   // treatment behind/around the micro-hook eyebrow
  decor: Decor;           // scattered decoration accents
  strike: StrikeStyle;    // anchor "was" price strike-through style
  heroScale: number;      // multiplier on the base hero size (size drama)
  uppercaseHeadline: boolean;
  /** Optional CODE-DRAWN background wash — for bold colour-block "poster" kits
   *  that should not depend on the AI plate colour (e.g. the orange grunge one). */
  bg?: { color: string; texture?: 'rays' | 'grain' | 'none'; ink?: string };
  /** Mood hint fed to the AI plate prompt so the generated background matches. */
  plateMood: string;
}

// ── The kit library ──────────────────────────────────────────────────────────
//
// Calibrated against the winning prop-firm references (FundedNext payout-purple,
// Topstep summit-blue, Funding Pips chart-green, The 5%ers legacy-gold). The
// pattern those share: a DARK premium plate with ONE strong hero subject filling
// ~40-50% on one side, a calm dark area opposite for the composited copy, and a
// single accent colour carried through the hero glow → type highlight → CTA.
//
// So a kit's `plateMood` describes the TREATMENT (palette, lighting, hero
// composition, which side stays calm) — NOT a specific object. The semantic hero
// (rocket / summit / chart / trophy) comes from the enhancer's concept, so the
// image stays on-message; the kit just makes it look expensive and leaves room
// for text. Every mood ends with the calm-side + no-text guarantees the overlay
// depends on.
const HERO_RULES =
  'Composition: the hero subject sits to ONE side (or lower third) leaving a large calm, near-black area on the opposite side for text. Deep premium dark background (#05060A–#0C0E14). Cinematic studio lighting, crisp product-render quality, subtle depth-of-field. Absolutely NO text, letters, numbers, words, logos, UI labels or signage anywhere in the image.';

export const STYLE_KITS: StyleKit[] = [
  {
    // FundedNext "PAYOUTS THAT HIT DIFFERENT" — purple energy, green CTA.
    id: 'payout-purple',
    name: 'Payout Purple',
    fonts: { hero: 'Anton', headline: 'Anton', accent: 'Oswald', body: 'Sora' },
    colors: { hero: '#FFFFFF', headline: '#FFFFFF', accent: '#A855F7', body: '#D6DAE2', cta: '#3DDC97' },
    hookBadge: 'chrome', decor: 'orbs', strike: 'diagonal', heroScale: 1.2, uppercaseHeadline: true,
    plateMood: `a high-energy hero subject conveying upward momentum and reward (e.g. an upward surge, a premium device, a burst of ascent) rendered in glossy 3D, lit by rich violet-and-magenta glow with soft purple bokeh and volumetric haze. ${HERO_RULES}`,
  },
  {
    // Topstep "NO MORE 9-5. TRADE. LIVE FREE." — blue, aspirational freedom.
    id: 'summit-blue',
    name: 'Summit Blue',
    fonts: { hero: 'Anton', headline: 'Anton', accent: 'Bebas Neue', body: 'Sora' },
    colors: { hero: '#FFFFFF', headline: '#FFFFFF', accent: '#3B9EFF', body: '#C7D0DA', cta: '#2E7DFF' },
    hookBadge: 'clean', decor: 'none', strike: 'flat', heroScale: 1.12, uppercaseHeadline: true,
    plateMood: `an aspirational, cinematic freedom scene (a lone figure or wide horizon conveying escape and possibility) shot photorealistically at blue hour, cool blue atmospheric light, gentle lens haze, epic scale. ${HERO_RULES}`,
  },
  {
    // Funding Pips "SMALL DRAWDOWN. BIG OPPORTUNITIES." — green performance.
    id: 'chart-green',
    name: 'Chart Green',
    fonts: { hero: 'Anton', headline: 'Anton', accent: 'Oswald', body: 'Sora' },
    colors: { hero: '#3DDC97', headline: '#FFFFFF', accent: '#3DDC97', body: '#C7D0DA', cta: '#22C55E' },
    hookBadge: 'chrome', decor: 'none', strike: 'flat', heroScale: 1.18, uppercaseHeadline: true,
    plateMood: `a sleek rising green candlestick / performance-growth visual as the hero — glowing emerald uptrend, glassy 3D bars climbing, soft green screen-glow and depth haze, premium fintech feel (NO readable numbers or axis digits). ${HERO_RULES}`,
  },
  {
    // The 5%ers "JOIN A LEGACY OF FUNDED TRADERS" — gold, prestige.
    id: 'legacy-gold',
    name: 'Legacy Gold',
    fonts: { hero: 'Anton', headline: 'Anton', accent: 'Oswald', body: 'Montserrat' },
    colors: { hero: '#E8B44A', headline: '#FFFFFF', accent: '#E8B44A', body: '#CBD2DC', cta: '#E8B44A' },
    hookBadge: 'chrome', decor: 'none', strike: 'flat', heroScale: 1.16, uppercaseHeadline: true,
    plateMood: `a prestige hero object symbolising mastery and legacy (e.g. a polished gold trophy, chess king, or emblem) in luxurious matte-gold and deep-black, single warm rim-light, rich shadow, expensive editorial product shot. ${HERO_RULES}`,
  },
  {
    id: 'terminal-cyan',
    name: 'Trading Terminal',
    fonts: { hero: 'Archivo', headline: 'Montserrat', accent: 'Oswald', body: 'Poppins' },
    colors: { hero: '#FFFFFF', headline: '#FFFFFF', accent: '#22D3EE', body: '#CBD2DC', cta: '#22D3EE' },
    hookBadge: 'chrome', decor: 'none', strike: 'diagonal', heroScale: 1.1, uppercaseHeadline: true,
    plateMood: `a dark trading-platform terminal softly out of focus as the hero side (watchlist, candlestick chart, alerts panel) with cool cyan screen-glow — no readable numbers; frosted-glass depth. ${HERO_RULES}`,
  },
  {
    id: 'chrome-premium',
    name: 'Chrome Premium',
    fonts: { hero: 'Anton', headline: 'Anton', accent: 'Oswald', body: 'Montserrat' },
    colors: { hero: '#F5D07A', headline: '#FFFFFF', accent: '#F5D07A', body: '#CBD2DC', cta: '#F5D07A' },
    hookBadge: 'chrome', decor: 'none', strike: 'flat', heroScale: 1.2, uppercaseHeadline: true,
    plateMood: `a single luxurious hero object (premium card, sculptural form, or metallic emblem) on matte-black with one warm gold rim-light streak and deep shadow; minimal, expensive. ${HERO_RULES}`,
  },
  {
    // Meme / relatable — bold Impact-style caption energy (Bungee display), for
    // self-aware trader-meme concepts. Playful but still premium-dark.
    id: 'meme-impact',
    name: 'Meme Impact',
    fonts: { hero: 'Anton', headline: 'Bungee', accent: 'Space Mono', body: 'Sora' },
    colors: { hero: '#FDE047', headline: '#FFFFFF', accent: '#FDE047', body: '#E5E7EB', cta: '#F5B301' },
    hookBadge: 'stamp', decor: 'none', strike: 'flat', heroScale: 1.12, uppercaseHeadline: true,
    plateMood: `a bold, relatable, slightly playful trader-meme scene rendered with premium 3D polish (an exaggerated relatable moment, an oversized emoji-like object, a "this is the moment" beat) with punchy high-contrast lighting and one vivid pop-colour glow. ${HERO_RULES}`,
  },
  {
    // Fintech UI / data aesthetic — mono + geometric type (Space Mono / Space
    // Grotesk) for dashboard, terminal and app-notification concepts.
    id: 'fintech-terminal',
    name: 'Fintech Terminal',
    fonts: { hero: 'Space Grotesk', headline: 'Space Grotesk', accent: 'Space Mono', body: 'Space Mono' },
    colors: { hero: '#22D3EE', headline: '#FFFFFF', accent: '#22D3EE', body: '#B6C2D2', cta: '#22D3EE' },
    hookBadge: 'clean', decor: 'none', strike: 'flat', heroScale: 1.06, uppercaseHeadline: true,
    plateMood: `a sleek modern fintech product aesthetic — glassmorphism app panels, a live payout dashboard UI, data-visualisation glow and clean geometric depth (NO readable numbers or labels), cool cyan screen-light. ${HERO_RULES}`,
  },
  {
    // Light colour-block poster — excluded from rotation until Phase 2 (onLight).
    id: 'grunge-orange',
    name: 'Grunge Poster',
    fonts: { hero: 'Rubik Distressed', headline: 'Anton', accent: 'Oswald', body: 'Oswald' },
    colors: { hero: '#141414', headline: '#141414', accent: '#141414', body: '#2A2A2A', cta: '#141414', onLight: true },
    hookBadge: 'stamp', decor: 'stars', strike: 'flat', heroScale: 1.25, uppercaseHeadline: true,
    bg: { color: '#F5A623', texture: 'rays', ink: '#141414' },
    plateMood: 'bold flat warm-orange poster background with subtle grunge paper texture and faint radial sunburst rays; high energy, retro-stamp feel; NO text or numbers',
  },
];

const KIT_BY_ID = new Map(STYLE_KITS.map((k) => [k.id, k]));
export function getStyleKit(id?: string): StyleKit | undefined {
  return id ? KIT_BY_ID.get(id) : undefined;
}

// Rotate so consecutive creatives use different kits (remember the last few).
const RECENT_CAP = 3;
const _recent: string[] = [];
function seededPick<T>(arr: T[], seed: number): T {
  return arr[Math.abs(Math.floor(seed)) % arr.length];
}

/**
 * Pick a kit different from the recent ones. `seed` (e.g. a per-request number)
 * keeps it deterministic within a run while still varying between runs. Pass a
 * `prefer` id to honour an explicit choice (still recorded for rotation).
 */
export function pickStyleKit(seed = 0, prefer?: string): StyleKit {
  if (prefer && KIT_BY_ID.has(prefer)) {
    const k = KIT_BY_ID.get(prefer)!;
    record(k.id);
    return k;
  }
  // Phase 1: rotate the dark-background kits only. The light colour-block
  // "poster" kits (onLight) need background-override handling — enabled in
  // Phase 2 — so they are excluded from auto-rotation until then.
  const rotatable = STYLE_KITS.filter((k) => !k.colors.onLight);
  const fresh = rotatable.filter((k) => !_recent.includes(k.id));
  const pool = fresh.length ? fresh : rotatable;
  const k = seededPick(pool, seed);
  record(k.id);
  return k;
}
function record(id: string) {
  _recent.push(id);
  while (_recent.length > RECENT_CAP) _recent.shift();
}
