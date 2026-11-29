/**
 * deriveDimensionScores — bridge the v2/v3 "5-lens × 5-funnel" analyzer output
 * to the flat 0-10 dimension scores the Design Footprint radar and the Creative
 * Intelligence dimension cards were built to read.
 *
 * The analyzer scores individual LEVERS (0-10) inside `lenses` but never emits
 * the flat `scoreVisualDesign` / `scoreTypography` / … fields the older UI reads,
 * which is why those panels render all-zero. This maps the lever scores onto the
 * eight dimensions + an overall score, and pulls a justification string for each.
 *
 * Non-destructive: if the analysis already carries flat scores (a future analyzer
 * version, or a legacy doc) we leave them untouched.
 */

type Any = Record<string, any>;

/** A lever's numeric 0-10 score, or null when absent / non-positive. */
function num(v: any): number | null {
  return typeof v === "number" && v > 0 ? v : null;
}

/** absent | weak | moderate | strong → 0-10. */
function strengthScore(s?: string): number | null {
  switch ((s || "").toLowerCase()) {
    case "strong": return 9;
    case "moderate": return 6;
    case "weak": return 3;
    case "absent": return 1;
    default: return null;
  }
}

/** credible/specific | fake/vague | absent → 0-10. */
function qualityScore(c?: string): number | null {
  switch ((c || "").toLowerCase()) {
    case "credible":
    case "specific": return 8;
    case "fake":
    case "vague": return 4;
    case "absent": return 1;
    default: return null;
  }
}

function boolScore(b: any, hi = 7, lo = 2): number | null {
  return typeof b === "boolean" ? (b ? hi : lo) : null;
}

function avg(...vals: (number | null | undefined)[]): number {
  const nums = vals.filter((v): v is number => typeof v === "number" && !isNaN(v));
  if (!nums.length) return 0;
  return Math.round(nums.reduce((a, b) => a + b, 0) / nums.length);
}

function note(lever: any): string | undefined {
  return lever?.note || lever?.evidence || undefined;
}

export function deriveDimensionScores<T extends Any>(analysis: T): T {
  if (!analysis || typeof analysis !== "object") return analysis;
  // Respect flat scores already present (don't overwrite a richer source).
  if (analysis.scoreOverall || analysis.scoreVisualDesign) return analysis;

  const L: Any = analysis.lenses || {};
  const cp: Any = L.consumerPsychology || {};
  const be: Any = L.behavioralEconomics || {};
  const ap: Any = L.advertisingPrinciples || {};
  const nm: Any = L.neuromarketing || {};
  const bp: Any = L.behavioralPsychology || {};

  // No lens data at all → nothing to derive; leave the analysis as-is.
  if (!analysis.lenses || typeof analysis.lenses !== "object") return analysis;

  const scoreComposition = avg(num(nm.visualHierarchy?.score));
  const scoreColorUsage = avg(num(nm.colorContrast?.score));
  const scoreTypography = avg(
    num(nm.processingFluency?.score),
    num(nm.colorContrast?.score),
    boolScore(nm.colorContrast?.mobileReadable, 8, 3),
  );
  const scoreVisualDesign = avg(
    num(nm.patternInterrupt?.score),
    num(nm.visualHierarchy?.score),
    boolScore(nm.visualSaliency?.matchesIntent, 8, 3),
  );
  const scoreCTA = avg(
    num(bp.closureAtCta?.score),
    num(be.defaultFriction?.score),
    boolScore(nm.visualHierarchy?.eyePathEndsCta, 8, 3),
  );
  const scoreEmotionalAppeal = avg(
    num(bp.stimulusResponse?.score),
    num(bp.rewardSignaling?.score),
    num(cp.selfRelevance?.score),
  );
  const scoreTrustSignals = avg(
    qualityScore(be.socialProof?.specificity),
    boolScore(ap.authority?.present),
    strengthScore(be.anchoring?.strength),
  );
  const scoreUrgency = avg(
    qualityScore(be.scarcityUrgency?.credibility),
    strengthScore(be.lossAversion?.strength),
  );

  const dims = {
    scoreVisualDesign,
    scoreTypography,
    scoreColorUsage,
    scoreComposition,
    scoreCTA,
    scoreEmotionalAppeal,
    scoreTrustSignals,
    scoreUrgency,
  };
  const present = Object.values(dims).filter((v) => v > 0);
  const scoreOverall = present.length
    ? Math.round(present.reduce((a, b) => a + b, 0) / present.length)
    : 0;

  return {
    ...analysis,
    ...dims,
    scoreOverall,
    visualDesignJustification: note(nm.patternInterrupt) || note(nm.visualHierarchy),
    typographyJustification: note(nm.processingFluency) || note(nm.colorContrast),
    colorUsageJustification: note(nm.colorContrast),
    compositionJustification: note(nm.visualHierarchy),
    ctaJustification: note(bp.closureAtCta) || note(be.defaultFriction),
    emotionalAppealJustification: note(bp.stimulusResponse) || note(cp.selfRelevance),
    trustSignalsJustification: note(be.socialProof) || note(ap.authority),
    urgencyJustification: note(be.scarcityUrgency) || note(be.lossAversion),
  };
}
