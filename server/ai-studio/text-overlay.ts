/**
 * Text Overlay Engine — Sharp + SVG
 *
 * Composites perfectly-spelled text onto AI-generated visual-only ("plate") images.
 * Solves the #1 quality problem: image models misspell/duplicate/garble text.
 *
 * NOT a single fixed template. There are several genuinely DISTINCT layout
 * archetypes (bold left column, single dominant number, top-weighted editorial,
 * side rail, minimal corner). Per creative we (a) read the plate to find the
 * region it actually left calm, then (b) pick an archetype that drops the copy
 * into that negative space — rotating so consecutive creatives don't repeat.
 * The result: variety + text that lands in real empty space, not a hardcoded band.
 */

import './font-setup'; // MUST precede sharp so fontconfig finds the bundled display fonts
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { StyleKit, pickStyleKit, getStyleKit } from './style-kits';

// ─── Types ───

export type LayoutArchetype =
  | 'z-pattern' | 'left-column' | 'dominant-number' | 'top-editorial' | 'side-rail' | 'minimal-corner';

export interface TextOverlayConfig {
  headline?: string;
  subheadline?: string;
  price?: string;
  bullets?: string[];
  cta?: string;
  disclaimer?: string;
  attentionGrabber?: string;
  promoCode?: string;
  urgencyText?: string;
  /** The original/anchor price ("was $450") — rendered small, red, struck-through
   *  beside the hero price so the discount magnitude is visually evidenced. */
  wasPrice?: string;
  /** Archetype name, 'auto' (content-aware pick), or a legacy alias. */
  layout: LayoutArchetype | 'auto' | 'editorial' | 'cinematic' | 'data_native' | 'poster' | 'comparison' | 'storytelling' | 'minimal' | 'collage' | 'standard';
  darkBackground?: boolean;
  logoText?: string;
  tagline?: string;
  /** When false, the compositor draws NO logo (caller composites its own). Default true. */
  drawLogo?: boolean;
  /** Brief-named brand accent (hex) — colours the hero price, CTA pill and promo chip. */
  accentColor?: string;
  /** Render the fixed brand trust frame: Trustpilot badge bottom-left +
   *  "Independently Reviewed By Deloitte." bottom-right (team methodology). */
  brandFrame?: boolean;
  /** Style-kit id (fonts + colours + decoration personality). Omit → auto-rotated. */
  styleKit?: string;
  /** Deterministic seed for kit rotation (e.g. a per-request number). */
  styleSeed?: number;
}

// ─── Helpers ───

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    if ((cur + ' ' + word).trim().length > maxChars) {
      if (cur.trim()) lines.push(cur.trim());
      cur = word;
    } else cur = (cur + ' ' + word).trim();
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

const CHARW = 0.62; // bold Arial average glyph-width factor

/** Shrink a headline until its longest wrapped line fits maxW — never clip. */
function fitText(text: string, maxW: number, startSize: number, minRatio = 0.6): { size: number; lines: string[] } {
  let size = startSize;
  let lines: string[] = [];
  // 5% safety margin: CHARW underestimates 900-weight glyphs + letter-spacing
  // (live QA catch: "BREAKOUT PRICE." clipped at the right canvas edge).
  const fitW = maxW * 0.95;
  for (let i = 0; i < 12; i++) {
    const maxChars = Math.max(4, Math.floor(fitW / (size * CHARW)));
    lines = wrapText(text, maxChars);
    const longest = lines.reduce((a, b) => Math.max(a, b.length), 0);
    if (longest * size * CHARW <= fitW || size <= startSize * minRatio) break;
    size = Math.round(size * 0.92);
  }
  return { size, lines };
}

// ─── Plate analysis: where did the image leave calm negative space? ───

interface PlateRegions {
  // mean brightness 0..255 (lower = darker = better for white text)
  left: number; right: number; top: number; bottom: number; middle: number; center: number;
  corners: { tl: number; tr: number; bl: number; br: number };
  calmSide: 'left' | 'right';       // darker vertical half
  calmBand: 'top' | 'bottom';       // darker horizontal band (excl. middle)
  calmCorner: 'tl' | 'tr' | 'bl' | 'br';
  subjectInMiddle: boolean;         // middle noticeably brighter than top+bottom
}

async function analyzePlate(buf: Buffer): Promise<PlateRegions> {
  const COLS = 6, ROWS = 8;
  let g: Buffer;
  try {
    g = await sharp(buf).greyscale().resize(COLS, ROWS, { fit: 'fill' }).raw().toBuffer();
  } catch {
    g = Buffer.alloc(COLS * ROWS, 20); // assume dark on failure
  }
  const at = (c: number, r: number) => g[r * COLS + c] ?? 20;
  const avg = (cells: Array<[number, number]>) => cells.reduce((s, [c, r]) => s + at(c, r), 0) / cells.length;
  const range = (cs: number[], rs: number[]) => { const a: Array<[number, number]> = []; for (const r of rs) for (const c of cs) a.push([c, r]); return avg(a); };

  const left = range([0, 1, 2], [0, 1, 2, 3, 4, 5, 6, 7]);
  const right = range([3, 4, 5], [0, 1, 2, 3, 4, 5, 6, 7]);
  const top = range([0, 1, 2, 3, 4, 5], [0, 1]);
  const bottom = range([0, 1, 2, 3, 4, 5], [5, 6, 7]);
  const middle = range([0, 1, 2, 3, 4, 5], [2, 3, 4]);
  const center = range([1, 2, 3, 4], [2, 3, 4, 5]);
  const corners = {
    tl: range([0, 1], [0, 1, 2]), tr: range([4, 5], [0, 1, 2]),
    bl: range([0, 1], [5, 6, 7]), br: range([4, 5], [5, 6, 7]),
  };
  const calmCorner = (['tl', 'tr', 'bl', 'br'] as const).reduce((a, k) => (corners[k] < corners[a] ? k : a), 'br' as 'tl' | 'tr' | 'bl' | 'br');
  return {
    left, right, top, bottom, middle, center, corners,
    calmSide: left <= right ? 'left' : 'right',
    calmBand: top <= bottom ? 'top' : 'bottom',
    calmCorner,
    subjectInMiddle: middle > top + 12 && middle > bottom + 12,
  };
}

// ─── Archetype selection (content-aware + anti-repeat rotation) ───

const ALL_ARCHETYPES: LayoutArchetype[] = ['z-pattern', 'left-column', 'dominant-number', 'top-editorial', 'side-rail', 'minimal-corner'];
const _recentLayouts: LayoutArchetype[] = [];
const RECENT_CAP = 2;

function resolveLayout(layout: TextOverlayConfig['layout']): LayoutArchetype | 'auto' {
  if ((ALL_ARCHETYPES as string[]).includes(layout)) return layout as LayoutArchetype;
  switch (layout) {
    case 'editorial': case 'storytelling': return 'top-editorial';
    case 'data_native': case 'poster': return 'dominant-number';
    case 'minimal': return 'minimal-corner';
    case 'cinematic': return 'side-rail';
    default: return 'auto'; // 'standard' | 'comparison' | 'collage' | 'auto'
  }
}

/** Fit score (higher = the plate's calm space suits this archetype better). */
function fitScore(a: LayoutArchetype, r: PlateRegions): number {
  const dark = (v: number) => 255 - v; // more darkness = calmer
  switch (a) {
    // Z-pattern is the PREFERRED default (strong baseline) — it wants a calm
    // top-left (headline) + calm bottom band (bullets/CTA) with the lit hero
    // free to breathe on the right/centre diagonal.
    case 'z-pattern': return 120 + dark(r.top) + dark(r.bottom) + dark(r.left) * 0.5 + (r.right < 90 ? 0 : 30);
    case 'left-column': return dark(Math.min(r.left, r.right)) + Math.abs(r.left - r.right) * 0.6;
    case 'side-rail': return dark(Math.min(r.left, r.right)) + Math.abs(r.left - r.right) * 0.4;
    case 'top-editorial': return dark(r.top) + dark(r.bottom) + (r.subjectInMiddle ? 40 : 0);
    case 'dominant-number': return dark(r.center) + dark(r.middle) * 0.5;
    case 'minimal-corner': return dark(r.corners[r.calmCorner]) * 1.2;
  }
}

function pickArchetype(r: PlateRegions, cfg?: TextOverlayConfig): LayoutArchetype {
  // Content-aware: minimal-corner and side-rail are SPARSE layouts (headline +
  // one accent). A full offer kit (price + code/urgency/bullets) crams them, so
  // rich creatives only pick the full-stack archetypes (live 1:1 catch).
  const rich = !!cfg?.price && (!!cfg.promoCode || !!cfg.urgencyText || (cfg.bullets || []).length >= 2);
  const candidates = rich ? ALL_ARCHETYPES.filter((a) => a !== 'minimal-corner' && a !== 'side-rail') : [...ALL_ARCHETYPES];
  // Z-PATTERN IS THE HOUSE DEFAULT (user directive: lay copy + elements along the
  // reading Z so the eye follows one clear path). Use it most of the time; step
  // away only ~1-in-4 for layout variety, and never twice-in-a-row-then-forced.
  if (candidates.includes('z-pattern') && !(_recentLayouts.slice(-1)[0] === 'z-pattern' && Math.random() < 0.5) && Math.random() < 0.78) {
    _recentLayouts.push('z-pattern');
    while (_recentLayouts.length > RECENT_CAP) _recentLayouts.shift();
    return 'z-pattern';
  }
  const ranked = candidates.sort((a, b) => fitScore(b, r) - fitScore(a, r));
  const fresh = ranked.filter((a) => !_recentLayouts.includes(a));
  // Prefer a well-fitting archetype we haven't used recently; else best fit.
  const pool = fresh.length ? fresh.slice(0, Math.max(1, Math.ceil(fresh.length / 2))) : ranked;
  const chosen = pool[Math.floor(Math.random() * pool.length)] || ranked[0];
  _recentLayouts.push(chosen);
  while (_recentLayouts.length > RECENT_CAP) _recentLayouts.shift();
  return chosen;
}

// ─── SVG text helper factory (bound to nothing; pure) ───

function makeTxt(defaultFont = 'Arial,Helvetica,sans-serif', defaultFill = '#FFFFFF', strokeColor = 'black') {
  return (x: number | string, y: number, text: string, size: number, opts: {
    weight?: string; fill?: string; anchor?: string; spacing?: number; opacity?: number; stroke?: boolean; font?: string;
  } = {}): string => {
    const { weight = '700', fill = defaultFill, anchor = 'middle', spacing = 0, opacity = 1, stroke = true, font } = opts;
    // Quote the family so multi-word names ("Bebas Neue", "Rubik Distressed") resolve.
    const fam = font ? `'${font}', ${defaultFont}` : defaultFont;
    const common = `x="${x}" y="${y}" font-family="${fam}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${spacing}" opacity="${opacity}"`;
    let out = '';
    if (stroke) out += `<text ${common} fill="none" stroke="${strokeColor}" stroke-width="${Math.max(3, Math.round(size * 0.08))}" stroke-linejoin="round">${escapeXml(text)}</text>\n`;
    out += `<text ${common} fill="${fill}">${escapeXml(text)}</text>`;
    return out;
  };
}

/** Glossy diagonal gradient for the big hero number/offer (accent → white),
 *  the premium "fade" look top prop-firm creatives use on the giant % / OFF
 *  figure (e.g. DeltaFX "90%", "10% OFF"). Reference it as fill="url(#id)". */
function heroGradientDef(id: string, accent: string): string {
  return `<linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0" gradientUnits="objectBoundingBox">`
    + `<stop offset="0" stop-color="${accent}"/><stop offset="0.55" stop-color="${accent}"/>`
    + `<stop offset="1" stop-color="#FFFFFF"/></linearGradient>`;
}

// ─── Decoration + badge renderers (style-kit personality) ────────────────────

/** A jagged comic starburst polygon (behind a hook label). */
function starburstPath(cx: number, cy: number, rOuter: number, rInner: number, spikes = 12): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = (Math.PI * i) / spikes - Math.PI / 2;
    pts.push(`${Math.round(cx + r * Math.cos(a))},${Math.round(cy + r * Math.sin(a))}`);
  }
  return `<polygon points="${pts.join(' ')}" />`;
}

/** A 5-point star polygon. */
function starPolygon(cx: number, cy: number, r: number, rot = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.42;
    const a = (Math.PI * i) / 5 - Math.PI / 2 + rot;
    pts.push(`${Math.round(cx + rr * Math.cos(a))},${Math.round(cy + rr * Math.sin(a))}`);
  }
  return `<polygon points="${pts.join(' ')}" />`;
}

/** Scatter decoration accents in the calm margins (confetti/stars/orbs/rays). */
function decorLayer(W: number, H: number, kit: StyleKit): string[] {
  const out: string[] = [];
  // Deterministic pseudo-scatter (no Math.random — keeps renders reproducible).
  const prng = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };
  const acc = kit.colors.accent;
  // Decoration only lives in the MARGINS — the outer edges and the top/bottom
  // bands — never the central text column (confetti was landing on copy).
  const inMargin = (x: number, y: number) => (x < W * 0.15 || x > W * 0.85 || y < H * 0.2) && y > H * 0.06 && y < H * 0.86;
  if (kit.decor === 'confetti') {
    const cols = [acc, '#FF7A45', '#3DDC97', '#22D3EE', '#FFD166'];
    for (let i = 0; i < 14; i++) {
      const x = Math.round(prng(i + 1) * W), y = Math.round(prng(i + 7) * H * 0.9 + H * 0.05);
      const s = Math.round(H * 0.011 + prng(i + 3) * H * 0.009);
      const rot = Math.round(prng(i + 5) * 60 - 30);
      if (!inMargin(x, y)) continue;
      out.push(`<polygon points="${x},${y - s} ${x + s},${y + s} ${x - s},${y + s}" fill="${cols[i % cols.length]}" opacity="0.85" transform="rotate(${rot} ${x} ${y})"/>`);
    }
  } else if (kit.decor === 'stars') {
    for (let i = 0; i < 12; i++) {
      const x = Math.round(prng(i + 2) * W), y = Math.round(prng(i + 8) * H * 0.9 + H * 0.05);
      const r = Math.round(H * 0.01 + prng(i + 4) * H * 0.012);
      if (!inMargin(x, y)) continue;
      out.push(`<g fill="${kit.colors.onLight ? '#141414' : acc}" opacity="0.9">${starPolygon(x, y, r, prng(i) * 3)}</g>`);
    }
  } else if (kit.decor === 'orbs') {
    const orbCols = [acc, '#7C3AED', '#2563EB'];
    for (let i = 0; i < 3; i++) {
      const x = Math.round((i === 0 ? 0.12 : i === 1 ? 0.88 : 0.7) * W);
      const y = Math.round((i === 0 ? 0.2 : i === 1 ? 0.72 : 0.32) * H);
      const r = Math.round(H * (0.09 + i * 0.02));
      out.push(`<defs><radialGradient id="orb${i}"><stop offset="0%" stop-color="${orbCols[i]}" stop-opacity="0.55"/><stop offset="100%" stop-color="${orbCols[i]}" stop-opacity="0"/></radialGradient></defs><circle cx="${x}" cy="${y}" r="${r}" fill="url(#orb${i})"/>`);
    }
  } else if (kit.decor === 'rays') {
    out.push(`<defs><radialGradient id="rayc"><stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.10"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient></defs>`);
    const cxp = W / 2, cyp = H * 0.42;
    for (let i = 0; i < 24; i++) {
      const a = (Math.PI * 2 * i) / 24;
      const x2 = Math.round(cxp + Math.cos(a) * W), y2 = Math.round(cyp + Math.sin(a) * W);
      if (i % 2 === 0) out.push(`<line x1="${cxp}" y1="${cyp}" x2="${x2}" y2="${y2}" stroke="${kit.colors.onLight ? '#141414' : '#FFFFFF'}" stroke-width="${Math.round(W * 0.02)}" opacity="0.06"/>`);
    }
  }
  return out;
}

function linearScrim(id: string, x1: number, y1: number, x2: number, y2: number, stops: Array<[number, number]>): string {
  const s = stops.map(([o, op]) => `<stop offset="${o}%" stop-color="#000000" stop-opacity="${op}"/>`).join('');
  return `<defs><linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${s}</linearGradient></defs>`;
}

// ─── Archetype layout context + renderers ───

interface Ctx {
  W: number; H: number; pad: number; cx: number;
  cfg: TextOverlayConfig; R: PlateRegions;
  txt: ReturnType<typeof makeTxt>;
  S: { headline: number; price: number; sub: number; bullet: number; cta: number };
  kit: StyleKit;
}

/** Render the micro-hook eyebrow with the kit's font/colour + hook-badge treatment. */
function eyebrow(ctx: Ctx, x: number, y: number, anchor: 'start' | 'middle' | 'end', text: string): string[] {
  const { kit, txt, H } = ctx;
  const size = Math.round(ctx.S.sub * 1.05);
  const label = kit.hookBadge === 'stamp' || kit.uppercaseHeadline ? text.toUpperCase() : text;
  // A brief-specified colour (cfg.accentColor) OVERRIDES the rotated kit's accent
  // so the eyebrow matches the CTA/hero (prompt is the source of truth — a "purple"
  // brief must not render a green/gold eyebrow just because the kit rotated there).
  const acc = ctx.cfg.accentColor || kit.colors.accent;
  const parts: string[] = [];
  const w = label.length * size * CHARW;
  const midX = anchor === 'start' ? x + w / 2 : anchor === 'end' ? x - w / 2 : x;
  if (kit.hookBadge === 'starburst') {
    // Compact WIDE burst hugging the one-line label (a width-driven circle
    // spilled into the headline). Unit star at r=100 then scaled to the label
    // box so it never grows vertically with the text length.
    const bw = Math.round(w * 0.62 + size * 1.2), bh = Math.round(size * 1.35);
    parts.push(`<g transform="translate(${midX}, ${y - size * 0.32}) scale(${(bw / 100).toFixed(3)}, ${(bh / 100).toFixed(3)})" fill="${acc}" opacity="0.96">${starburstPath(0, 0, 100, 62, 14)}</g>`);
    parts.push(txt(midX, y, label, size, { weight: '800', anchor: 'middle', fill: '#0B1220', stroke: false, spacing: 1, font: kit.fonts.accent }));
  } else if (kit.hookBadge === 'underline') {
    parts.push(txt(x, y, label, size, { weight: '700', anchor, fill: acc, spacing: 3, font: kit.fonts.accent }));
    const ux = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
    parts.push(`<rect x="${ux}" y="${y + size * 0.35}" width="${Math.round(w)}" height="3" fill="${acc}"/>`);
  } else { // clean / chrome / stamp eyebrow → plain accent text (chrome reserved for headline)
    parts.push(txt(x, y, label, size, { weight: kit.hookBadge === 'stamp' ? '700' : '600', anchor, fill: acc, spacing: 2, font: kit.fonts.accent }));
  }
  void H;
  return parts;
}

function bulletsOf(cfg: TextOverlayConfig, max: number): string[] {
  return (Array.isArray(cfg.bullets) ? cfg.bullets : []).slice(0, max).map((b) => b.replace(/^[•\-]\s*/, '').trim()).filter(Boolean);
}

/** Perceived-lightness check so accent pills keep readable label text. */
function isLightHexColor(hex: string): boolean {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
}

function ctaPill(ctx: Ctx, x: number, y: number, anchor: 'start' | 'middle' | 'end', size: number, maxBottom?: number): string[] {
  const { cfg, txt, kit } = ctx;
  if (!cfg.cta) return [];
  // Clamp the whole cluster (pill + code chip + urgency below) above the trust
  // band so it never collides with the bottom frame (live: minimal-corner on 1:1).
  const belowExtent = Math.round(size * 2.4) + (cfg.promoCode ? Math.round(size * 2.9) : 0) + (cfg.urgencyText ? Math.round(size * 1.8) : 0) + Math.round(size * 0.6);
  if (maxBottom && y + belowExtent > maxBottom) y = Math.max(Math.round(ctx.H * 0.3), maxBottom - belowExtent);
  // Brief-named accent wins; else the style-kit's CTA colour.
  const pillFill = cfg.accentColor || kit.colors.cta;
  const labelFill = isLightHexColor(pillFill) ? '#0b1220' : '#FFFFFF';
  const h = Math.round(size * 2.4);
  const w = Math.min(Math.round(ctx.W * 0.62), Math.round(cfg.cta.length * size * 0.62 + 70));
  // Clamp so the pill never runs off either edge.
  let left = anchor === 'start' ? x : anchor === 'end' ? Math.round(x - w) : Math.round(x - w / 2);
  left = Math.max(ctx.pad, Math.min(left, ctx.W - ctx.pad - w));
  const parts = [
    `<rect x="${left}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${pillFill}"/>`,
    txt(left + w / 2, y + h / 2 + size * 0.35, cfg.cta, size, { weight: '700', stroke: false, fill: labelFill, font: kit.fonts.body }),
  ];
  // GUARANTEED WAS-PRICE: a price-drop ad must evidence the discount (live QA
  // failure: "$450" from the brief never rendered). Small, red, struck-through,
  // directly above the CTA in every archetype.
  if (cfg.wasPrice) {
    const wSize = Math.round(size * 0.95);
    const wp = cfg.wasPrice.trim();
    const ww = wp.length * wSize * CHARW;
    const wx = anchor === 'start' ? left : anchor === 'end' ? left + w : left + w / 2;
    const wAnchor = anchor === 'middle' ? 'middle' : anchor === 'end' ? 'end' : 'start';
    const wy = y - Math.round(wSize * 0.8);
    const lineX1 = wAnchor === 'start' ? wx - 4 : wAnchor === 'end' ? wx - ww - 4 : wx - ww / 2 - 4;
    // Diagonal hand-drawn slash (references) vs a flat strike, per kit.
    const sw = Math.max(3, Math.round(wSize * 0.09));
    const strikeLine = kit.strike === 'diagonal'
      ? `<line x1="${lineX1 - 2}" y1="${wy + wSize * 0.18}" x2="${lineX1 + ww + 10}" y2="${wy - wSize * 0.62}" stroke="#E0453B" stroke-width="${sw}" stroke-linecap="round"/>`
      : `<line x1="${lineX1}" y1="${wy - wSize * 0.32}" x2="${lineX1 + ww + 8}" y2="${wy - wSize * 0.32}" stroke="#E0453B" stroke-width="${sw}"/>`;
    parts.push(
      txt(wx, wy, wp, wSize, { weight: '700', anchor: wAnchor, fill: '#E0453B', font: kit.fonts.hero }),
      strikeLine,
    );
  }
  // GUARANTEED PROMO CODE: an offer creative must always show its code (live
  // QA failure: PRIME25 was parsed but no archetype rendered it). A compact
  // outlined chip sits directly under the CTA in every archetype.
  let belowY = y + h + Math.round(size * 0.5);
  if (cfg.promoCode) {
    const cSize = Math.round(size * 0.82);
    // The enhancer sometimes emits "USE CODE: X" as the code value — strip any
    // such prefix so the chip never reads "Code: USE CODE: X" (live defect).
    const codeClean = cfg.promoCode.replace(/^\s*(?:use\s+code|code)\s*[:\s]\s*/i, '').trim() || cfg.promoCode.trim();
    const label = `Code: ${codeClean}`;
    const cw = Math.round(label.length * cSize * 0.6 + cSize * 1.6);
    const ch = Math.round(cSize * 2);
    let cLeft = anchor === 'start' ? left : anchor === 'end' ? left + w - cw : Math.round(left + w / 2 - cw / 2);
    cLeft = Math.max(ctx.pad, Math.min(cLeft, ctx.W - ctx.pad - cw));
    const cy = y + h + Math.round(ch * 0.35);
    const chipC = cfg.accentColor || kit.colors.accent;
    const chipBg = kit.colors.onLight ? 'rgba(255,255,255,0.35)' : 'rgba(10,10,18,0.55)';
    parts.push(
      `<rect x="${cLeft}" y="${cy}" width="${cw}" height="${ch}" rx="${ch / 2}" fill="${chipBg}" stroke="${chipC}" stroke-width="1.5"/>`,
      txt(cLeft + cw / 2, cy + ch / 2 + cSize * 0.35, label, cSize, { weight: '700', stroke: false, fill: chipC, font: kit.fonts.body }),
    );
    belowY = cy + ch + Math.round(cSize * 0.6);
  }
  // GUARANTEED URGENCY LINE ("New users only", "Ends Sunday") — the team's
  // element kit requires it when the brief provides one (live QA catch).
  if (cfg.urgencyText) {
    const uSize = Math.round(size * 0.72);
    const ux = anchor === 'start' ? left : anchor === 'end' ? left + w : left + w / 2;
    const uAnchor = anchor === 'middle' ? 'middle' : anchor === 'end' ? 'end' : 'start';
    // Never enter the disclaimer band (live collision: "New users only" sat on
    // the legal line) — nor the trust-badge row when the brand frame is on.
    // No room below → render ABOVE the CTA block instead.
    const uFill = kit.colors.onLight ? '#141414' : '#E8ECF2';
    if (belowY + uSize * 1.6 < ctx.H * (ctx.cfg.brandFrame ? 0.9 : 0.93)) {
      parts.push(txt(ux, belowY + uSize, cfg.urgencyText, uSize, { weight: '600', anchor: uAnchor, fill: uFill, opacity: 0.9, font: kit.fonts.body }));
    } else {
      const aboveY = y - Math.round(uSize * 1.1) - (cfg.wasPrice ? Math.round(size * 1.9) : 0);
      parts.push(txt(ux, aboveY, cfg.urgencyText, uSize, { weight: '600', anchor: uAnchor, fill: uFill, opacity: 0.9, font: kit.fonts.body }));
    }
  }
  return parts;
}

// A) Bold left (or right) column — text stacked in the calmer vertical half.
function archLeftColumn(ctx: Ctx): string[] {
  const { W, H, pad, cfg, R, txt, S } = ctx;
  const side = R.calmSide;
  const colW = Math.round(W * 0.5);
  const x = side === 'left' ? pad : W - pad - colW; // block left edge
  const anchor: 'start' = 'start';
  const parts: string[] = [];
  // side scrim (dark on the text side)
  parts.push(linearScrim('lc', side === 'left' ? 0 : 1, 0, side === 'left' ? 1 : 0, 0, [[0, 0.86], [55, 0.5], [100, 0]]));
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="url(#lc)"/>`);

  const hl = fitText((cfg.headline || '').toUpperCase(), colW, Math.round(S.headline * 1.25));
  const sub = cfg.subheadline && cfg.subheadline.length < 90 ? fitText(cfg.subheadline, colW, S.sub, 0.75) : null;
  let bl = bulletsOf(cfg, 4);
  // ACCURATE block measure — the old one skipped the eyebrow + wrapped
  // subheadline lines, so a full stack overflowed into the trust badges
  // (local QA catch). Includes the CTA pill + code chip + urgency below.
  // Eyebrow reserve MUST include the headline height, else a tall portrait
  // headline collides with the eyebrow above it (live QA: "BUILD YOUR TRADING
  // LEGACY" overlapped "JOIN A"). hl.size + one sub line = clean gap everywhere.
  const eyebrowH = cfg.attentionGrabber ? Math.round(hl.size + S.sub * 1.05) : 0;
  const belowStack = Math.round(S.cta * 2.4) + (cfg.promoCode ? Math.round(S.cta * 2.7) : 0) + (cfg.urgencyText ? Math.round(S.cta * 1.7) : 0);
  const measure = (k: number) =>
    eyebrowH + hl.lines.length * Math.round(hl.size * 1.15)
    + Math.round(S.sub * 0.6) + (sub ? sub.lines.length * Math.round(sub.size * 1.4) + Math.round(S.sub * 0.3) : 0)
    + (cfg.price ? Math.round(S.price * 1.45) : 0)
    + k * Math.round(S.bullet * 1.6)
    + Math.round(S.cta * 0.6) + belowStack;
  // Shed bullets until the whole stack fits above the trust/disclaimer band.
  const limit = Math.round(H * (cfg.brandFrame ? 0.875 : 0.92));
  let top = Math.max(Math.round(H * 0.17), Math.round(H * 0.52 - measure(bl.length) / 2));
  while (bl.length && top + measure(bl.length) > limit) {
    bl = bl.slice(0, -1);
    top = Math.max(Math.round(H * 0.17), Math.round(H * 0.52 - measure(bl.length) / 2));
  }
  let y = top;

  if (cfg.attentionGrabber) { parts.push(...eyebrow(ctx, x, y, 'start', cfg.attentionGrabber)); y += eyebrowH; }
  for (const ln of hl.lines) { parts.push(txt(x, y, ln, hl.size, { weight: '900', anchor, spacing: 1, font: ctx.kit.fonts.headline })); y += Math.round(hl.size * 1.15); }
  y += Math.round(S.sub * 0.6);
  if (sub) {
    for (const ln of sub.lines) { parts.push(txt(x, y, ln, sub.size, { weight: '500', fill: ctx.kit.colors.body, anchor, font: ctx.kit.fonts.body })); y += Math.round(sub.size * 1.4); }
    y += Math.round(S.sub * 0.3);
  }
  if (cfg.price) { y += Math.round(S.price * 0.75); parts.push(txt(x, y, cfg.price, S.price, { weight: '900', anchor, fill: cfg.accentColor || ctx.kit.colors.hero, font: ctx.kit.fonts.hero })); y += Math.round(S.price * 0.7); }
  for (const b of bl) { parts.push(txt(x, y, `•  ${b}`, S.bullet, { weight: '400', fill: ctx.kit.colors.body, anchor, font: ctx.kit.fonts.body })); y += Math.round(S.bullet * 1.6); }
  y += Math.round(S.cta * 0.6);
  parts.push(...ctaPill(ctx, x, y, 'start', S.cta, Math.round(H * (cfg.brandFrame ? 0.865 : 0.93))));
  return parts;
}

// B) Single dominant number — the hero figure owns the frame.
function archDominantNumber(ctx: Ctx): string[] {
  const { W, H, cx, pad, cfg, txt, S } = ctx;
  const parts: string[] = [];
  const numY = Math.round(H * 0.5);
  // radial-ish scrim: darken a central band
  parts.push(linearScrim('dn', 0, 0, 0, 1, [[0, 0.15], [30, 0.7], [70, 0.7], [100, 0.15]]));
  parts.push(`<rect x="0" y="${Math.round(H * 0.24)}" width="${W}" height="${Math.round(H * 0.52)}" fill="url(#dn)"/>`);
  const hero = cfg.price || (cfg.headline || '').split(' ').find((w) => /\d/.test(w)) || '';
  if (cfg.headline) {
    const hl = fitText(cfg.headline.toUpperCase(), W - pad * 2, Math.round(S.headline * 0.9));
    let hy = numY - Math.round(H * 0.14) - (hl.lines.length - 1) * Math.round(hl.size * 1.1);
    // Micro-hook eyebrow above the headline (headline-aware gap — see archLeftColumn).
    if (cfg.attentionGrabber) { parts.push(...eyebrow(ctx, cx, hy - Math.round(hl.size + S.sub * 1.05), 'middle', cfg.attentionGrabber)); }
    for (const ln of hl.lines) { parts.push(txt(cx, hy, ln, hl.size, { weight: '800', spacing: 1, font: ctx.kit.fonts.headline })); hy += Math.round(hl.size * 1.1); }
  }
  if (hero) {
    const big = fitText(hero, W * 0.92, Math.round(H * 0.2), 0.5);
    // Glossy accent→white gradient on the giant hero figure (premium "90%" look).
    parts.push(heroGradientDef('heroNumG', cfg.accentColor || ctx.kit.colors.hero));
    parts.push(txt(cx, numY + Math.round(big.size * 0.32), hero, big.size, { weight: '900', fill: 'url(#heroNumG)', stroke: false, font: ctx.kit.fonts.hero }));
  }
  const bl = bulletsOf(cfg, 3);
  let by = numY + Math.round(H * 0.11);
  if (bl.length) {
    const line = bl.join('   ·   ');
    let bs = S.bullet;
    while (line.length * bs * 0.5 > W - pad * 2 && bs > Math.round(S.bullet * 0.55)) bs = Math.round(bs * 0.92);
    parts.push(txt(cx, by, line, bs, { weight: '500', fill: ctx.kit.colors.body, font: ctx.kit.fonts.body }));
    by += Math.round(S.bullet * 1.8);
  }
  parts.push(...ctaPill(ctx, cx, by + Math.round(H * 0.02), 'middle', S.cta, Math.round(H * (cfg.brandFrame ? 0.865 : 0.93))));
  return parts;
}

// C) Top-weighted editorial — big headline up top, hero + CTA at the base, subject breathes in the middle.
function archTopEditorial(ctx: Ctx): string[] {
  const { W, H, pad, cfg, txt, S } = ctx;
  const parts: string[] = [];
  parts.push(linearScrim('teTop', 0, 0, 0, 1, [[0, 0.85], [100, 0]]));
  parts.push(`<rect x="0" y="0" width="${W}" height="${Math.round(H * 0.42)}" fill="url(#teTop)"/>`);
  parts.push(linearScrim('teBot', 0, 1, 0, 0, [[0, 0.9], [100, 0]]));
  parts.push(`<rect x="0" y="${Math.round(H * 0.66)}" width="${W}" height="${Math.round(H * 0.34)}" fill="url(#teBot)"/>`);

  const hl = fitText((cfg.headline || '').toUpperCase(), W - pad * 2, Math.round(S.headline * 1.35));
  let y = Math.round(H * 0.135);
  // Micro-hook eyebrow gets its OWN slot above the headline (was overlapping —
  // local QA catch).
  if (cfg.attentionGrabber) { parts.push(...eyebrow(ctx, pad, y, 'start', cfg.attentionGrabber)); y += Math.round(hl.size + S.sub * 1.05); }
  for (const ln of hl.lines) { parts.push(txt(pad, y, ln, hl.size, { weight: '900', anchor: 'start', spacing: 1, font: ctx.kit.fonts.headline })); y += Math.round(hl.size * 1.14); }
  if (cfg.subheadline && cfg.subheadline.length < 90) {
    // fit to the canvas — a raw single line clipped at the right edge (live QA catch ×2)
    const sub = fitText(cfg.subheadline, W - pad * 2, S.sub, 0.75);
    y += Math.round(S.sub * 0.4);
    for (const ln of sub.lines) { parts.push(txt(pad, y, ln, sub.size, { weight: '500', fill: ctx.kit.colors.body, anchor: 'start', font: ctx.kit.fonts.body })); y += Math.round(sub.size * 1.4); }
  }

  // base: price left, CTA right — or CTA dropped below when a wide pill would
  // run into the price (live QA catch: "$549" collided with a long CTA label).
  let by = Math.round(H * 0.78);
  if (cfg.price) { parts.push(txt(pad, by, cfg.price, S.price, { weight: '900', anchor: 'start', fill: cfg.accentColor || ctx.kit.colors.hero, font: ctx.kit.fonts.hero })); }
  const bl = bulletsOf(cfg, 3);
  if (bl.length) { let yy = by + Math.round(S.price * 0.4); for (const b of bl) { yy += Math.round(S.bullet * 1.5); parts.push(txt(pad, yy, `•  ${b}`, S.bullet, { weight: '400', fill: ctx.kit.colors.body, anchor: 'start', font: ctx.kit.fonts.body })); } }
  const pillW = Math.min(Math.round(W * 0.62), Math.round((cfg.cta || 'Buy Challenge').length * S.cta * 0.62 + 70));
  const priceW = (cfg.price || '').length * S.price * CHARW;
  const fitsBeside = !cfg.price || pad + priceW + 32 <= W - pad - pillW;
  parts.push(...ctaPill(ctx, W - pad, fitsBeside ? by - Math.round(S.cta * 1.4) : by + Math.round(S.cta * 1.1), 'end', S.cta, Math.round(H * (cfg.brandFrame ? 0.865 : 0.93))));
  return parts;
}

// D) Side rail — a translucent panel on the calmer side, subject fills the rest.
function archSideRail(ctx: Ctx): string[] {
  const { W, H, pad, cfg, R, txt, S } = ctx;
  const parts: string[] = [];
  const side = R.calmSide;
  const railW = Math.round(W * 0.44);
  const railX = side === 'right' ? W - railW : 0;
  const innerX = railX + Math.round(pad * 0.7);
  parts.push(`<rect x="${railX}" y="0" width="${railW}" height="${H}" fill="#000000" opacity="0.6"/>`);
  parts.push(`<rect x="${side === 'right' ? railX : railX + railW - 4}" y="0" width="4" height="${H}" fill="#2563EB" opacity="0.9"/>`);

  const colW = railW - Math.round(pad * 1.2);
  const hl = fitText((cfg.headline || '').toUpperCase(), colW, Math.round(S.headline * 1.05));
  const bl = bulletsOf(cfg, 4);
  const eyeGap = cfg.attentionGrabber ? Math.round(hl.size + S.sub * 1.05) : 0;
  let bh = eyeGap + hl.lines.length * Math.round(hl.size * 1.15) + (cfg.price ? Math.round(S.price * 1.4) : 0) + bl.length * Math.round(S.bullet * 1.6) + Math.round(S.cta * 3);
  let y = Math.max(Math.round(H * 0.16) + eyeGap, Math.round(H * 0.5 - bh / 2) + eyeGap);
  if (cfg.attentionGrabber) { parts.push(...eyebrow(ctx, innerX, y - eyeGap, 'start', cfg.attentionGrabber)); }
  for (const ln of hl.lines) { parts.push(txt(innerX, y, ln, hl.size, { weight: '900', anchor: 'start', font: ctx.kit.fonts.headline })); y += Math.round(hl.size * 1.15); }
  if (cfg.price) { y += Math.round(S.price * 0.7); parts.push(txt(innerX, y, cfg.price, S.price, { weight: '900', anchor: 'start', fill: cfg.accentColor || ctx.kit.colors.hero, font: ctx.kit.fonts.hero })); y += Math.round(S.price * 0.7); }
  for (const b of bl) { parts.push(txt(innerX, y, `•  ${b}`, S.bullet, { weight: '400', fill: ctx.kit.colors.body, anchor: 'start', font: ctx.kit.fonts.body })); y += Math.round(S.bullet * 1.6); }
  y += Math.round(S.cta * 0.7);
  parts.push(...ctaPill(ctx, innerX, y, 'start', Math.round(S.cta * 0.95), Math.round(H * (cfg.brandFrame ? 0.865 : 0.93))));
  return parts;
}

// E) Minimal corner — a tight cluster tucked into the calmest corner; lots of breathing room.
function archMinimalCorner(ctx: Ctx): string[] {
  const { W, H, pad, cfg, R, txt, S } = ctx;
  const parts: string[] = [];
  // avoid top-left (logo lives there)
  let corner = R.calmCorner;
  if (corner === 'tl') corner = R.corners.bl <= R.corners.br ? 'bl' : 'br';
  const bottom = corner === 'bl' || corner === 'br';
  const leftSide = corner === 'bl'; // 'tl' is impossible here (remapped above — logo corner)
  const anchor: 'start' | 'end' = leftSide ? 'start' : 'end';
  const x = leftSide ? pad : W - pad;
  const colW = Math.round(W * 0.6);
  // soft corner scrim
  const sy = bottom ? Math.round(H * 0.62) : Math.round(H * 0.1);
  parts.push(linearScrim('mc', 0, bottom ? 1 : 0, 0, bottom ? 0 : 1, [[0, 0.82], [100, 0]]));
  parts.push(`<rect x="0" y="${sy}" width="${W}" height="${Math.round(H * 0.38)}" fill="url(#mc)"/>`);

  const hl = fitText((cfg.headline || '').toUpperCase(), colW, Math.round(S.headline * 1.1));
  const eyeGap = cfg.attentionGrabber ? Math.round(hl.size + S.sub * 1.05) : 0;
  const blockH = eyeGap + hl.lines.length * Math.round(hl.size * 1.15) + (cfg.price ? Math.round(S.price * 1.3) : 0) + Math.round(S.cta * 3);
  let y = (bottom ? Math.round(H * 0.9 - blockH) : Math.round(H * 0.16)) + eyeGap;
  if (cfg.attentionGrabber) { parts.push(...eyebrow(ctx, x, y - eyeGap, anchor, cfg.attentionGrabber)); }
  for (const ln of hl.lines) { parts.push(txt(x, y, ln, hl.size, { weight: '900', anchor, spacing: 1, font: ctx.kit.fonts.headline })); y += Math.round(hl.size * 1.15); }
  if (cfg.price) { y += Math.round(S.price * 0.7); parts.push(txt(x, y, cfg.price, S.price, { weight: '900', anchor, fill: cfg.accentColor || ctx.kit.colors.hero, font: ctx.kit.fonts.hero })); y += Math.round(S.price * 0.55); }
  y += Math.round(S.cta * 0.6);
  parts.push(...ctaPill(ctx, x, y, leftSide ? 'start' : 'end', S.cta, Math.round(H * (cfg.brandFrame ? 0.865 : 0.93))));
  return parts;
}

// F) Z-PATTERN — elements arranged along the natural reading Z so the eye flows
// in one clean path: logo (top-left) → WE ARE TRADERS badge (top-right) → diagonal
// down through the headline + lit hero → CTA (bottom-right, the terminal action the
// eye lands on last). Copy hugs the TOP-LEFT, the hero breathes on the right/centre,
// bullets start the bottom stroke on the LEFT and the CTA closes it on the RIGHT.
// An accent underline under the headline both adds colour pop and points the eye
// along the diagonal.
function archZPattern(ctx: Ctx): string[] {
  const { W, H, pad, cfg, txt, S } = ctx;
  const parts: string[] = [];
  const colW = Math.round(W * 0.6);
  const acc = cfg.accentColor || ctx.kit.colors.accent;
  // Diagonal scrim: darkest top-left → clears toward the lit hero (bottom-right).
  parts.push(linearScrim('zTop', 0, 0, 1, 1, [[0, 0.84], [48, 0.3], [100, 0]]));
  parts.push(`<rect x="0" y="0" width="${W}" height="${Math.round(H * 0.55)}" fill="url(#zTop)"/>`);
  // Bottom band scrim (behind bullets + CTA — the bottom stroke of the Z).
  parts.push(linearScrim('zBot', 0, 1, 0, 0, [[0, 0.9], [100, 0]]));
  parts.push(`<rect x="0" y="${Math.round(H * 0.6)}" width="${W}" height="${Math.round(H * 0.4)}" fill="url(#zBot)"/>`);

  // ── Top-left cluster: eyebrow → headline (+accent underline) → subheadline ──
  const hl = fitText((cfg.headline || '').toUpperCase(), colW, Math.round(S.headline * 1.28));
  let y = Math.round(H * 0.145);
  if (cfg.attentionGrabber) { parts.push(...eyebrow(ctx, pad, y, 'start', cfg.attentionGrabber)); y += Math.round(hl.size + S.sub * 1.05); }
  let lastLineW = 0;
  for (const ln of hl.lines) {
    parts.push(txt(pad, y, ln, hl.size, { weight: '900', anchor: 'start', spacing: 1, font: ctx.kit.fonts.headline }));
    lastLineW = ln.length * hl.size * CHARW;
    y += Math.round(hl.size * 1.13);
  }
  // Accent underline flourish beneath the headline — colour pop + eye guide.
  parts.push(`<rect x="${pad}" y="${y - Math.round(hl.size * 0.5)}" width="${Math.round(Math.min(colW, Math.max(lastLineW * 0.5, hl.size * 2.2)))}" height="${Math.max(4, Math.round(hl.size * 0.09))}" rx="2" fill="${acc}"/>`);
  y += Math.round(hl.size * 0.2);
  if (cfg.subheadline && cfg.subheadline.length < 100) {
    const sub = fitText(cfg.subheadline, colW, S.sub, 0.75);
    y += Math.round(S.sub * 0.7);
    for (const ln of sub.lines) { parts.push(txt(pad, y, ln, sub.size, { weight: '500', fill: ctx.kit.colors.body, anchor: 'start', font: ctx.kit.fonts.body })); y += Math.round(sub.size * 1.4); }
  }
  if (cfg.price) { y += Math.round(S.price * 0.4); parts.push(heroGradientDef('zPriceG', acc)); parts.push(txt(pad, y, cfg.price, S.price, { weight: '900', anchor: 'start', fill: 'url(#zPriceG)', stroke: false, font: ctx.kit.fonts.hero })); }

  // ── Bottom stroke: bullets on the LEFT, CTA anchored BOTTOM-RIGHT ──
  const trustTop = Math.round(H * (cfg.brandFrame ? 0.86 : 0.92));
  const ctaY = trustTop - Math.round(S.cta * 0.6);
  const bl = bulletsOf(cfg, 3);
  if (bl.length) {
    let by = ctaY - Math.round(S.cta * 0.8) - (bl.length - 1) * Math.round(S.bullet * 1.5);
    for (const b of bl) { parts.push(txt(pad, by, `•  ${b}`, S.bullet, { weight: '400', fill: ctx.kit.colors.body, anchor: 'start', font: ctx.kit.fonts.body })); by += Math.round(S.bullet * 1.5); }
  }
  parts.push(...ctaPill(ctx, W - pad, ctaY, 'end', S.cta, trustTop));
  return parts;
}

const RENDERERS: Record<LayoutArchetype, (c: Ctx) => string[]> = {
  'z-pattern': archZPattern,
  'left-column': archLeftColumn,
  'dominant-number': archDominantNumber,
  'top-editorial': archTopEditorial,
  'side-rail': archSideRail,
  'minimal-corner': archMinimalCorner,
};

// The brand frame (WE ARE TRADERS pill, Trustpilot badge, Deloitte mark) is
// composited by THIS module — so those marks must never ALSO appear in the
// model's body copy (live dup on 1:1: "Independently Reviewed By Deloitte"
// rendered as a bullet AND the bottom-right frame mark). Strip them from all
// SECONDARY copy (never the headline/price/CTA). A field/bullet that is
// essentially just a frame mark is dropped whole.
const FRAME_MARK_RE = /(independently\s+)?reviewed\s+by\s+deloitte\.?|rated\s+[0-9.]+\s+(?:stars?\s+)?on\s+trustpilot|trustpilot(?:\s+[0-9.]+)?(?:\s+stars?)?|#?\s*we\s*are\s*traders|\bdeloitte\b/gi;
function stripFrameMarks(s?: string): string {
  if (!s) return '';
  const out = s.replace(FRAME_MARK_RE, '').replace(/\s{2,}/g, ' ').replace(/^[\s·•,.·–—-]+|[\s·•,.–—-]+$/g, '').trim();
  return out;
}

// ─── Main export ───

export async function applyTextOverlay(imageDataUri: string, config: TextOverlayConfig): Promise<string> {
  try {
    const commaIdx = imageDataUri.indexOf(',');
    if (commaIdx === -1) return imageDataUri;
    const imageBuffer = Buffer.from(imageDataUri.substring(commaIdx + 1), 'base64');

    const metadata = await sharp(imageBuffer).metadata();
    const width = metadata.width || 1024;
    const height = metadata.height || 1536;

    // Strip brand-frame marks from secondary copy so they never duplicate the
    // composited frame (done BEFORE the never-heroless promotion so a frame-mark
    // bullet can't get promoted to the headline).
    if (config.brandFrame) {
      config = {
        ...config,
        attentionGrabber: stripFrameMarks(config.attentionGrabber) || undefined,
        subheadline: stripFrameMarks(config.subheadline) || undefined,
        urgencyText: stripFrameMarks(config.urgencyText) || undefined,
        bullets: (config.bullets || []).map(stripFrameMarks).filter((b) => b.length >= 4),
      };
    }

    // NEVER-HEROLESS GUARD: a creative must always carry a dominant text element
    // (the claim gate may have dropped the headline). Promote the best remaining
    // claim-safe copy to headline scale rather than shipping bullets-only.
    if (!config.headline?.trim() && !config.price?.trim()) {
      const promoted = config.attentionGrabber?.trim() || config.subheadline?.trim() || (config.bullets || [])[0]?.trim();
      if (promoted) {
        config = { ...config, headline: promoted };
        if (promoted === config.attentionGrabber?.trim()) config.attentionGrabber = '';
        else if (promoted === config.subheadline?.trim()) config.subheadline = '';
        else config.bullets = (config.bullets || []).slice(1);
        console.warn('[TextOverlay] No headline/price — promoted secondary copy to hero scale (never-heroless rule).');
      }
    }

    // STYLE KIT — the fonts/colours/decoration personality for this creative.
    // Explicit id honoured; else auto-rotated so consecutive creatives differ.
    const kit = getStyleKit(config.styleKit) || pickStyleKit(config.styleSeed || 0);
    console.log(`[TextOverlay] styleKit=${kit.id} (hero=${kit.fonts.hero}, headline=${kit.fonts.headline}, decor=${kit.decor})`);

    const regions = await analyzePlate(imageBuffer);
    const requested = resolveLayout(config.layout);
    const archetype = requested === 'auto' ? pickArchetype(regions, config) : requested;
    console.log(`[TextOverlay] ${width}x${height} | archetype=${archetype} | calmSide=${regions.calmSide} calmCorner=${regions.calmCorner} subjectMid=${regions.subjectInMiddle}`);

    const pad = Math.round(width * 0.06);
    const cx = Math.round(width / 2);
    const S = {
      headline: Math.round(height * 0.045),
      price: Math.round(height * 0.085 * kit.heroScale), // kit size-drama
      sub: Math.round(height * 0.023),
      bullet: Math.round(height * 0.022),
      cta: Math.round(height * 0.026),
    };
    const disclaimerSize = Math.round(height * 0.0105);
    // Bind the kit's headline font + colour as the default; per-call `font`
    // overrides pick the hero/accent/body families.
    const txt = makeTxt(`'${kit.fonts.headline}', Arial, sans-serif`, kit.colors.headline);
    const svgParts: string[] = [];

    // 0) Optional code-drawn background wash for colour-block "poster" kits.
    if (kit.bg) {
      svgParts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${kit.bg.color}"/>`);
      if (kit.bg.texture === 'rays') {
        svgParts.push(...decorLayer(width, height, kit).filter((s) => s.includes('rayc') || s.includes('<line')));
      }
    }
    // Decoration accents (confetti/stars/orbs/rays) behind the copy.
    if (kit.decor !== 'none') svgParts.push(...decorLayer(width, height, kit));

    // 1) Archetype copy (scrims + text) — drawn first so branding sits on top.
    const ctx: Ctx = { W: width, H: height, pad, cx, cfg: config, R: regions, txt, S, kit };
    svgParts.push(...RENDERERS[archetype](ctx));

    // 2) Brand band: logo top-left + tagline top-right (guardrail — always lands).
    const brandTop = Math.round(height * 0.035);
    const brandLogoH = Math.round(height * 0.05);
    const brandCenterY = brandTop + Math.round(brandLogoH / 2);
    const isBrightLogoArea = regions.corners.tl > 150;
    const drawLogo = config.drawLogo !== false;
    // REAL brand asset, variant by corner brightness: black wordmark on light
    // plates, white on dark. Replaces the retired AI-approximation
    // (holaprime-logo.png) + the white-plate hack it needed (2026-07-13).
    const logoPath = path.join(process.cwd(), 'public', 'brand', isBrightLogoArea ? 'logo-dark.png' : 'logo-light.png');
    let logoImageBuffer: Buffer | null = null;
    let logoImgW = 0, logoImgH = 0, hasLogoImage = false;
    try {
      if (drawLogo && fs.existsSync(logoPath)) {
        logoImageBuffer = await sharp(logoPath).resize({ width: Math.round(width * 0.28), height: brandLogoH, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        const lm = await sharp(logoImageBuffer).metadata();
        logoImgW = lm.width || brandLogoH; logoImgH = lm.height || brandLogoH; hasLogoImage = true;
      }
    } catch { hasLogoImage = false; }

    if (drawLogo && !hasLogoImage) {
      const scale = brandLogoH / 95;
      const fg = isBrightLogoArea ? '#000000' : '#FFFFFF';
      svgParts.push(`<g transform="translate(${pad}, ${brandTop}) scale(${scale})"><g font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="44" fill="${fg}" letter-spacing="-2">${!isBrightLogoArea ? `<g fill="rgba(0,0,0,0.5)"><text x="2" y="34">h</text><text x="68" y="34">la</text><text x="2" y="72">prime</text></g>` : ''}<text x="0" y="32">h</text><circle cx="45" cy="18" r="15" fill="#00d4ff"/><text x="66" y="32">la</text><text x="0" y="70">prime</text></g></g>`);
    }

    // 3) "WE ARE TRADERS" badge top-right — premium rounded pill, thin light
    // outline, glass fill (brand-frame spec). "#WeAreTraders" auto-converts.
    const tagline = config.tagline !== undefined ? config.tagline : '#WeAreTraders';
    if (tagline) {
      const label = tagline.replace(/^#/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
      const tagSize = Math.round(height * 0.0155);
      const tw = Math.round(label.length * tagSize * CHARW + tagSize * 2.8);
      const th = Math.round(tagSize * 2.2);
      const tx = width - pad - tw;
      const ty = brandCenterY - Math.round(th / 2);
      svgParts.push(
        `<rect x="${tx}" y="${ty}" width="${tw}" height="${th}" rx="${th / 2}" fill="rgba(12,14,22,0.45)" stroke="rgba(255,255,255,0.55)" stroke-width="1.5"/>`,
        txt(tx + tw / 2, ty + th / 2 + Math.round(tagSize * 0.35), label, tagSize, { weight: '600', stroke: false, fill: '#F2F5F9', spacing: 1 }),
      );
    }

    // 4) BOTTOM TRUST STACK — the legal disclaimer is pinned to the very bottom,
    //    and the Trustpilot + Deloitte trust row is stacked directly ABOVE it
    //    with a clear gap. (They shared one band and collided into garbled
    //    overlap on 1:1 — live QA catch.) ONE shared scrim behind the whole
    //    stack so both read cleanly on any aspect ratio.
    {
      const hasDisc = !!config.disclaimer;
      const discLines = hasDisc
        ? wrapText(config.disclaimer!.toUpperCase(), Math.floor((width - pad * 2) / (disclaimerSize * 0.52))).slice(0, 4)
        : [];
      const discStep = Math.round(disclaimerSize * 1.3);
      const discBottom = height - Math.round(pad * 0.5);                // last line baseline
      const discTopBaseline = discBottom - (discLines.length - 1) * discStep;
      const discTopEdge = discTopBaseline - disclaimerSize;            // top pixel of disclaimer

      // Trust row baseline sits a gap ABOVE the disclaimer's top edge.
      const bSize = Math.round(height * 0.0145);
      const tpSize = Math.round(bSize * 1.15);
      const sb = Math.round(bSize * 1.7);
      const trustBaseline = (hasDisc ? discTopEdge : discBottom) - Math.round(height * 0.022);
      const trustSy = trustBaseline - sb + Math.round(bSize * 0.3);

      // 1) Single shared scrim behind the whole bottom stack.
      const scrimTop = config.brandFrame ? trustSy - Math.round(height * 0.025) : discTopEdge - Math.round(height * 0.02);
      if (hasDisc || config.brandFrame) {
        svgParts.push(linearScrim('botstack', 0, 1, 0, 0, [[0, 0.85], [100, 0]]));
        svgParts.push(`<rect x="0" y="${scrimTop}" width="${width}" height="${height - scrimTop}" fill="url(#botstack)"/>`);
      }

      // 2) Trustpilot badge (left) + Deloitte mark (right), above the disclaimer.
      if (config.brandFrame) {
        const tpX = pad + sb + Math.round(bSize * 0.7);
        svgParts.push(
          `<rect x="${pad}" y="${trustSy}" width="${sb}" height="${sb}" rx="3" fill="#00B67A"/>`,
          `<path transform="translate(${pad + sb * 0.12}, ${trustSy + sb * 0.14}) scale(${(sb * 0.76) / 20})" d="M10 0l2.9 6.2 6.8.6-5.1 4.5 1.5 6.7-6.1-3.5-6.1 3.5 1.5-6.7L.3 6.8l6.8-.6z" fill="#FFFFFF"/>`,
          txt(tpX, trustBaseline, 'Trustpilot', tpSize, { weight: '700', anchor: 'start', stroke: false, fill: '#FFFFFF' }),
          txt(tpX + Math.round(10 * tpSize * CHARW) + Math.round(bSize * 0.6), trustBaseline, '4.6', tpSize, { weight: '600', anchor: 'start', stroke: false, fill: '#B9C0CC' }),
          txt(width - pad, trustBaseline, 'Independently Reviewed By Deloitte.', Math.round(bSize * 1.05), { weight: '600', anchor: 'end', stroke: false, fill: '#E8ECF2', opacity: 0.9 }),
        );
      }

      // 3) Disclaimer at the very bottom.
      if (hasDisc) {
        let discY = discTopBaseline;
        for (const line of discLines) { svgParts.push(txt(cx, discY, line, disclaimerSize, { weight: '300', fill: '#9AA1AC', stroke: false })); discY += discStep; }
      }
    }

    const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">\n${svgParts.join('\n')}\n</svg>`;

    const composites: sharp.OverlayOptions[] = [{ input: Buffer.from(svg), top: 0, left: 0 }];
    if (hasLogoImage && logoImageBuffer) composites.push({ input: logoImageBuffer, top: brandTop, left: pad, blend: 'over' });

    const result = await sharp(imageBuffer).composite(composites).png().toBuffer();
    console.log(`[TextOverlay] ✓ Overlay applied (archetype=${archetype})`);
    return `data:image/png;base64,${result.toString('base64')}`;
  } catch (err: any) {
    console.error('[TextOverlay] ✗ FAILED:', err.message, err.stack?.substring(0, 200));
    return imageDataUri;
  }
}

/** Extract text elements from a Studio brief for overlay. */
export function extractOverlayConfig(brief: any, paradigmId: string): TextOverlayConfig {
  const copywriting = brief?.copywriting || {};
  const headline = copywriting.headline?.primary || '';
  const hookOrGrabber = copywriting.attentionGrabber || copywriting.hookText || '';
  const price = hookOrGrabber.match(/\$[\d,]+[KkMm]?/)?.[0] || headline.match(/\$[\d,]+[KkMm]?/)?.[0] || '';
  const discountText = copywriting.discountText || '';
  const promoCode = discountText.match(/(?:USE CODE[:\s]*|CODE[:\s]*)(\S+)/i)?.[0] || discountText.match(/[A-Z]{3,}\d+/)?.[0] || '';

  return {
    headline,
    subheadline: copywriting.body?.primary || '',
    price,
    bullets: (copywriting.benefitBullets || []).map((b: string) => b.replace(/^[•\-]\s*/, '')),
    cta: copywriting.cta?.primary || 'Buy Challenge',
    disclaimer: copywriting.disclaimerText || 'HOLA PRIME PROVIDES DEMO ACCOUNTS WITH FICTITIOUS FUNDS FOR SIMULATED TRADING PURPOSES ONLY. CLIENTS MAY EARN MONETARY REWARDS BASED ON THEIR PERFORMANCE THROUGH SUCH DEMO HOLA PRIME ACCOUNTS.',
    attentionGrabber: hookOrGrabber.replace(/\$[\d,]+[KkMm]?/, '').trim() || '',
    promoCode,
    urgencyText: copywriting.urgencyText || '',
    // Let the engine pick a content-aware archetype (and rotate) instead of a fixed template.
    layout: 'auto',
    darkBackground: true,
    logoText: 'hola prime',
    tagline: '#WeAreTraders',
  };
}
