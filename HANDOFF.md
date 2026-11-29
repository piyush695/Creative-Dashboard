# Creative Studio — Style-Kit Typography System · Session Handoff

_Last updated: 2026-07-07. Working copy: `C:\Users\PC\Downloads\Creative_Merged` (git → `github.com/piyush695/Creative-Dashboard.git`, deployed to GCP Cloud Run)._

---

## Goal — what we are trying to build

Make the AI Creative Studio produce **visually varied** ad creatives instead of one repeated look. The user supplied reference creatives (Happy Hours starburst sale, Mid Season Sale, a grunge-orange poster, a trading-terminal card, a neon-orb drop) and asked to **"play with text — its size, font, colour, placement and overlay."**

Solution = a rotating **Style-Kit system**: each generation picks a cohesive "kit" (hero/headline/accent/body **fonts** + **colour theme** + **decoration** + hook-badge + strike style + hero size), rotated so consecutive creatives differ — same discipline as the concept-family rotation in the enhancer.

Hard constraints that must never regress:
- **Compliance gate** stays intact (no invented figures; 86/86 regression suite must pass).
- **Fixed brand frame**: hola prime logo top-left · `WE ARE TRADERS` pill top-right · Trustpilot 4.6 bottom-left · `Independently Reviewed By Deloitte.` bottom-right · legal disclaimer bottom.
- Overlay text is **code-composited** (real fonts, zero gibberish), never baked by the image model.

---

## Current State — where the work stands right now

**Phase 1 (6 dark kits) is BUILT, WIRED, and VERIFIED locally — but NOT yet committed or deployed.** The user interrupted right before the commit (git status was clean except intended changes).

- `npx tsc --noEmit` → **exit 0** (clean).
- `npx tsx server/ai-studio/claim-gate.check.mts` → **86/86 passed**.
- Local end-to-end renders (enhance → gate → AI plate → kit overlay) confirmed 6 distinct personalities with correct fonts, decor, diagonal strikes, and clean layouts on 1:1 and portrait. No collisions after the fixes below.
- **Fonts render locally** only because the new TTFs were copied into `%LOCALAPPDATA%\Microsoft\Windows\Fonts\` (see Failed Attempts). On Cloud Run they must resolve via the Dockerfile fontconfig — **UNVERIFIED IN PROD (biggest risk, see Next Step).**

The 6 rotating (dark) kits: `impact-confetti`, `neon-orbs`, `terminal-gold`, `script-play`, `chrome-premium`, `editorial-clean`. A 7th, `grunge-orange` (light/`onLight` poster), is **defined but excluded from rotation** — it needs Phase 2 handling.

---

## Files in flight — active files being modified

| File | State | What |
|---|---|---|
| `server/ai-studio/style-kits.ts` | **NEW** | Kit library (`STYLE_KITS`), `StyleKit` type, `pickStyleKit(seed)` (rotates, excludes `onLight`), `getStyleKit(id)`. |
| `server/ai-studio/text-overlay.ts` | **heavily modified** | Kit wiring: `import './font-setup'`; `makeTxt(defaultFont, defaultFill)` + per-call `font` override; `eyebrow()` helper (starburst/chrome/underline/stamp badges); `decorLayer()` (confetti/stars/orbs/rays); `Ctx.kit`; all 5 archetypes thread `kit.fonts.*` + `kit.colors.*`; `ctaPill(...maxBottom)` clamp; content-aware `pickArchetype(r, cfg)`; hero size × `kit.heroScale`; diagonal strike; brand-frame trust-stack + `stripFrameMarks`. |
| `app/api/studio/route.ts` | modified | `import { pickStyleKit }`; picks `styleKit` per variation; injects `styleKit.plateMood` into the plate prompt; passes `styleKit: styleKit.id` to `applyTextOverlay`. |
| `assets/fonts/*.ttf` | **NEW (untracked)** | `Anton-Regular`, `BebasNeue-Regular`, `Oswald-var`, `Pacifico-Regular`, `RubikDistressed-Regular` (OFL — free commercial). **MUST be committed for Cloud Run.** (`Sora-var`, `SpaceGrotesk-var`, `Archivo-var`, `Montserrat-var`, `Poppins-*` were already there.) |
| `assets/fonts/fonts.conf` | modified | Repointed local `<dir>` from `New_creative_analyzer` → `Creative_Merged`. Local-only; the Dockerfile regenerates it for the container, so this does not affect prod. |
| `assets/fonts/cache/*` | deleted | Was tracked; should be **gitignored** (add `assets/fonts/cache/`). |

---

## Changed — what's been touched this session (chronological)

1. **wasPrice pass-through** — `applyTextOverlay` never received `wasPrice` (silent no-op); now passed. + urgency-above-CTA fallback + "charts have no axis digits" clause in `prompt-enhancer.ts`.
2. **Gate hardening** — new claim patterns for step-counts (`1-Step`), spelled numbers (`two-step`, `one hour`), quantified absence (`zero fees`, singular `Zero Payout Denial`). Suite grew to 86 checks.
3. **Creative-brain rebuild** — `prompt-enhancer.ts` `SYSTEM_PROMPT` replaced with the team's Meta-Ads methodology: 14 concept families (A–N), 12 hook types, Creative-DNA, layered copy, distinctiveness check. CTA rotates an approved set.
4. **Brand frame** — `WE ARE TRADERS` pill + Trustpilot badge + Deloitte mark code-rendered in `text-overlay.ts`; `stripFrameMarks` removes duplicates from body copy; disclaimer/trust stacked (fixed a 1:1 overlap).
5. **Explicit directives** — `Headline:` / `CTA:` in the brief now honoured deterministically in `route.ts`.
6. **Overlay robustness** — subheadline `fitText` wrapping; `fitText` 5% safety margin; top-editorial price/CTA collision fix.
7. **Font pipeline** — downloaded 5 OFL display fonts; proved all render distinctly; discovered the Windows-vs-fontconfig gotcha (below).
8. **Style-Kit system (this session's main deliverable)** — everything in "Files in flight".

All of items 1–6 are **already committed + deployed** (last live revision before this work: `creative-dashboard-00784-9mp`). Items 7–8 are **uncommitted**.

---

## Failed Attempts — what didn't work and why

- **Bundled fonts silently fell back to Arial** on local renders. Root cause: **libvips on Windows resolves fonts from the OS user-font store (`%LOCALAPPDATA%\Microsoft\Windows\Fonts\`), NOT the repo's `assets/fonts` dir.** Fix for local iteration: copy the new TTFs into that user-font dir. (Montserrat/Poppins already worked because they were installed there.) Cloud Run is different — it uses the Dockerfile's fontconfig pointing at `/app/assets/fonts`, which is why prod rendering is still **unverified**.
- **Deleting `assets/fonts/cache` alone didn't refresh fonts** — libvips reads a **global** cache at `%LOCALAPPDATA%\fontconfig\cache`; had to delete that too.
- **Starburst badge overlapped the headline** — it was a width-driven circle, so a long label made it tall. Fixed: unit star at r=100 scaled to a compact wide ellipse `(w*0.62, size*1.35)`.
- **Confetti/stars landed on copy** — added a margin-only exclusion (`inMargin`: outer edges + top band, above the trust row).
- **minimal-corner / side-rail crammed rich offers** (price + code + urgency all piled up, 1:1). Fixed two ways: (a) content-aware `pickArchetype` excludes those two sparse layouts when the creative is "rich"; (b) `ctaPill` `maxBottom` clamp keeps the CTA cluster above the trust band in every archetype.
- **AI plates occasionally bake their own text** (e.g. "$100K Challenge" glowing in the background) despite the VISUAL-ONLY directive — stochastic gpt-image-1 behaviour, only partially mitigated. Not blocking, but worth a stronger negative prompt later.

---

## Next Step — the single next thing to try

**Commit + push + deploy Phase 1, then verify fonts render on Cloud Run.** Concretely, in order:

1. `cd C:/Users/PC/Downloads/Creative_Merged`
2. Add `assets/fonts/cache/` to `.gitignore` (don't commit cache).
3. `npx tsc --noEmit; echo $?` (must be 0 — **never pipe tsc through grep**, it hides failures) and `npx tsx server/ai-studio/claim-gate.check.mts` (must be 86/86).
4. `git add -A` (**confirm the 5 new `assets/fonts/*.ttf` are staged** — Cloud Run needs them), commit, push to `main`.
5. Deploy: `"/c/Users/PC/AppData/Local/Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd" run deploy creative-dashboard --source . --region asia-south1 --project empyrean-plexus-443710-b4 --quiet` (gcloud auth expires ~hourly → user runs `gcloud auth login`; console edits race deploys → retry on version-conflict).
6. **CRITICAL VERIFY:** run one live generation and eyeball the image — confirm the giant number renders in **Anton** (condensed), not a fallback sans. If it falls back, the Dockerfile fontconfig isn't picking up the new TTFs → check `assets/fonts/fonts.conf` regen in the Dockerfile covers `/app/assets/fonts` and that the TTFs were COPYed into the image; may need `fc-cache` in the build.

**Then Phase 2:** enable the `grunge-orange` (`onLight`) poster kit — paint `kit.bg.color` full-frame, skip the dark archetype scrims when `kit.colors.onLight`, and it already has dark text colours + `Rubik Distressed` hero. Re-include it in `pickStyleKit` rotation (remove the `!k.colors.onLight` filter).

Test prod flow: temp Mongo user `deploy-audit-test@holaprime.com` (bcrypt, emailVerified) → csrf → POST `/api/auth/callback/credentials` → POST `/api/studio` `{type:"custom", directMode:true, cleanText:true, prompt:"..."}` → download PNG. Delete the temp user after.
