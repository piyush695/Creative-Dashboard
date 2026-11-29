# PRD — Film Studio: AI Filmmaking Pipeline

**Status:** Draft v1 for review
**Date:** 2026-07-14
**Owner:** Creative/GenAI team (Hola Prime)
**Lives in:** Creative Dashboard (`Creative_Merged`) as a new module — reuses Brand Kit, prompt enhancer, claim gate, text/logo overlay, Cloudinary, Mongo, auth.

---

## 1. Summary

A production pipeline that turns a one-paragraph brief into a finished short film / video ad with **one mandatory human decision point (script selection)** and optional approval gates everywhere else.

```
Brief ──► Concept ──► Script ──► Mood Board ──► Scene Creation ──► Video Gen ──► Edit + Stitch ──► Audio ──► Final Output
                        ▲                                          (Higgsfield)
                        │
                HUMAN GATE (mandatory):
                select / edit one script
```

Everything upstream of the script gate is cheap (text + a few images). Everything downstream burns video-generation credits — which is exactly why the human gate sits at the script: **nothing expensive runs until a human has committed to a script.**

## 2. Problem & Goals

### Problem
Video creative is the highest-performing ad format but the slowest and most expensive to produce. Today it needs a human at every step: ideation, scripting, visual direction, shot generation, editing, voiceover, mixing. The team already has an image pipeline (Creative Studio); video has no equivalent.

### Goals
1. **Speed:** brief → reviewable first cut in under 1 hour of wall-clock time, with < 10 minutes of human touch time.
2. **One hard gate:** the only *required* human intervention is script selection; every other stage runs autonomously with optional review.
3. **Brand-safe by construction:** claim gate runs on every piece of generated language (script, VO, on-screen text) before it can proceed. Brand Kit drives visual style. Same compliance hard lines as Creative Studio (no unapproved figures, no banned entities).
4. **Cost-controlled:** per-project budget cap, cost estimate shown *at the script gate* before any video generation starts.
5. **Pluggable video engine:** Higgsfield is the default generator, but the stage is an adapter interface — Kling / Runway / Veo can be swapped in per shot or as fallback.

### Non-goals (v1)
- Long-form content (> 90 seconds).
- Live-action footage ingestion / real-shoot workflows.
- Lip-synced on-camera dialogue (v1 is VO-driven; talking-head lip-sync is v2+).
- A public/multi-tenant product — this is an internal tool.

## 3. Users

| Persona | Uses it to | Cares about |
|---|---|---|
| Creative lead | Approve scripts, art-direct via mood board edits | Taste, brand fit, speed of iteration |
| Performance marketer | Batch-produce ad variants per offer/angle | Hook strength, aspect variants, cost per video |
| Compliance (implicit) | Never sees the tool — the claim gate enforces their rules | Zero unapproved claims in any output |

## 4. Pipeline Specification

Each stage: **Input → Process → Output → Gate**. All stage outputs persist to Mongo (URLs only; media on Cloudinary/GCS). Every stage is re-runnable in isolation ("retake" without restarting the project).

### Stage 0 — Brief (input)
- **Input:** product/offer, audience, platform(s), target duration (15/30/60s), tone, campaign goal, optional reference links/videos. Budget cap (default from settings).
- **Output:** `FilmProject` record. Brand Kit + approved-claims list attached automatically.

### Stage 1 — Concept
- **Process:** best-of-N concept engine (reuse the Studio enhancer pattern: N candidates on diverse angles — emotional, proof-driven, bold/absurd, story/tension — optionally seeded by the fresh-ideas trend engine; a judge model ranks them).
- **Output:** 3–5 **concept cards**: logline, hook (first 3 seconds), narrative angle, visual world, why-it-stops-the-scroll.
- **Gate:** optional. Default: judge's top pick auto-advances; user can override the pick or edit a card.

### Stage 2 — Script ⛔ MANDATORY HUMAN GATE
- **Process:** for the chosen concept, generate 3 script variants with different structures (e.g., UGC hook-led, cinematic narrative, proof/testimonial). Each script is **structured JSON**, not prose:
  ```
  beats: [{ beatNo, durationMs, sceneDescription, voLine, onScreenText, shotHint, cameraHint }]
  ```
  Total beat durations must sum to target duration ±10%.
- **Compliance:** claim gate runs on every `voLine` + `onScreenText` **before display**. A script with violations is auto-repaired or regenerated — a human never selects a non-compliant script.
- **Cost preview:** each variant shows its shot count and estimated video-gen cost ("~12 shots ≈ $X").
- **Gate (required):** user selects exactly one script and may edit any beat inline (edits re-run the claim gate). **The pipeline hard-stops here until selection.** This is the contract: after this click, the rest can run unattended.

### Stage 3 — Mood Board
- **Process:** from selected script + Brand Kit, generate a **style bible**:
  - palette, lighting language, camera language (lens/movement vocabulary), wardrobe/set direction;
  - 6–12 reference frames (gpt-image-1, reusing Studio image gen);
  - **consistency anchors:** a canonical character sheet (front/side/detail) and location plates. These anchor images are attached as image-to-image references for *every* downstream keyframe so characters and sets stay consistent across shots — the #1 failure mode of AI film.
- **Output:** `MoodBoard` record; a style-prompt block injected into all later prompts.
- **Gate:** optional approve/regenerate (recommended ON for brand films, OFF for volume ad production).

### Stage 4 — Scene Creation
- **Process:**
  1. Script beats → **shot list**: scenes → shots with duration, camera move, framing, mapped VO line.
  2. Per shot: generate a **start keyframe** (image-to-image with mood-board anchors, cheap enough for best-of-2 + auto-judge).
  3. Per shot: write the **motion prompt** + pick a camera preset (dolly-in, crash zoom, orbit, handheld push — Higgsfield's camera-control presets are the reason it's the default engine).
- **Output:** storyboard grid (keyframe + motion prompt + duration per shot).
- **Gate:** optional. Per-shot "regenerate keyframe" without touching neighbors.

### Stage 5 — Video Generation (Higgsfield)
- **Process:** each shot = one image-to-video job (keyframe + motion prompt + camera preset + duration). Job queue with bounded concurrency, retry-with-backoff, and a **hard project budget cap** — queue pauses if the cap would be exceeded.
- **Provider abstraction:** `VideoGenProvider` interface (`submit(shot) → jobId`, `poll(jobId) → clipUrl`). Implementations: `higgsfield` (default), `kling`, `runway` (fallbacks), and — critically for M0 — `manual`:
  - **Manual mode:** export a "shot pack" (keyframes + prompts + presets as a zip/sheet), a human runs them in the Higgsfield UI, drags results back into the shot grid. This makes the pipeline usable on day one even if API access isn't sorted, and remains the escape hatch for hero shots.
- **Output:** one clip per shot on Cloudinary/GCS; per-shot status + cost recorded.
- **Gate:** optional per-shot retake (regenerate video, or regenerate keyframe → video).

### Stage 6 — Editing + Stitch
- **Process:** FFmpeg, server-side, driven by an **EDL (edit decision list) generated from the script beats**:
  - trim each clip to its beat duration (clips are generated slightly long; trim from the strongest section);
  - transitions (cut-default; whip/dissolve where the script hints);
  - aspect handling: master 16:9 or 9:16 per platform, smart-crop variants;
  - color pass (LUT from mood-board palette);
  - **on-screen text via the existing Perfect-Text overlay system** — captions/supers are code-composited, zero typos, brand fonts from the style kit;
  - brand endcard via `applyPremiumBrandFrame` (logo luminance rules already solved).
- **Output:** silent preview cut (low-res, watermarked) + the EDL.
- **Gate:** optional preview approval before final render.

### Stage 7 — Audio Recreate
AI-generated clips ship with no usable audio — this stage builds the entire soundtrack against the locked cut:
- **VO:** TTS per beat line (ElevenLabs primary / OpenAI TTS fallback; one consistent brand voice configured in settings). Timing: shots flex ±10% or VO time-stretches ±5% to sync — whichever is less destructive.
- **Music:** licensed library bed selected by mood tags (generative music like Suno is a licensing risk for paid ads — flagged in §9; library-first for v1).
- **SFX:** whooshes/hits on transitions and beat emphasis from a tagged local library.
- **Mix:** VO ducking over music, loudness normalized to −14 LUFS (platform standard).
- **Captions:** SRT sidecar always; burned-in option (most feed video is watched muted).
- **Compliance:** the VO text is the *approved script text verbatim* — no model rewrites at TTS time, so no second claim-gate exposure.

### Stage 8 — Final Output
- **Output per project:** master + aspect variants (9:16, 1:1, 4:5, 16:9 as requested), thumbnail/cover frame, SRT, metadata (hook text, script, concept, cost breakdown).
- **Delivery:** saved to a Film Library view in the dashboard; one-click download; (v2) push directly into the existing ads workflow as creative for a campaign.

## 5. Human-in-the-Loop Model

| Stage | Gate | Default |
|---|---|---|
| Concept | optional override | auto-advance judge's pick |
| **Script** | **required selection + edit** | **hard stop** |
| Mood board | optional approve | auto-advance (toggle per project) |
| Keyframes | optional per-shot retake | auto-advance |
| Video clips | optional per-shot retake | auto-advance |
| Preview cut | optional approve | notify + auto-advance after render |
| Final | delivery only | — |

"Autopilot after script" is the product promise; every optional gate is a project-level toggle.

## 6. Data Model (Mongo, media by URL)

```
FilmProject   { _id, brief{}, status, currentStage, budgetCapUsd, spendUsd, gates{}, createdBy, ts }
ConceptSet    { projectId, cards[], judgeRanking, selectedCardId }
ScriptVariant { projectId, conceptId, structureType, beats[], claimGateReport, status: draft|selected|edited }
MoodBoard     { projectId, palette, styleBlock, refFrames[], characterAnchors[], locationPlates[], approved }
Shot          { projectId, sceneNo, shotNo, beatRef, durationMs, keyframeUrl, motionPrompt, cameraPreset,
                provider, jobId, clipUrl, genStatus, retakeCount, costUsd }
EditList      { projectId, timeline[], transitions[], aspect, lutRef, textOverlays[] }
AudioTrack    { projectId, kind: vo|music|sfx, sourceRef, url, offsetMs, gainDb }
Render        { projectId, kind: preview|final, aspect, url, srtUrl, ts }
```

Long-running work = async job records + polling UI (Cloud Run's request timeout rules out doing gen/render inside a request; renders may need a beefier job path — see risks).

## 7. Architecture Notes

- **Where:** new route group + nav tab ("Film Studio") in the existing Next.js app; server logic under `server/film/`. Auth via existing `requireSession()` on all mutating routes.
- **Reuse:** prompt enhancer & judge pattern, Brand Kit/brand-knowledge, claim gate (extended to script beats), text-overlay (Perfect Text), logo-overlay/brand frame, Cloudinary upload path.
- **New dependencies:** FFmpeg (already effectively available for image work? verify in container — add to Dockerfile if not), Higgsfield API client, TTS client, music/SFX library store.
- **Storage caution:** videos are 10–100× image sizes. Cloudinary free/low tiers will not hold finished films for long — plan GCS bucket for clips + renders, Cloudinary only for thumbnails/keyframes. (Mongo stays URL-only per existing rule.)

## 8. Cost Model & Controls

- Cost estimate surfaced **at the script gate** (shots × per-clip price + TTS + render) — the human commits to a number, not just a script.
- Defaults tuned for cost: best-of-N only at the *text* and *keyframe* level (cheap); **one take per video shot** — retakes are a human click, never automatic.
- Hard per-project cap; queue pauses at cap with a "raise cap" action.
- Per-stage + per-shot cost recorded → cost dashboard per finished video.

## 9. Risks & Mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| Higgsfield API access/limits unconfirmed | High | `manual` provider mode ships in M0; provider interface makes Kling/Runway drop-in |
| Character/set inconsistency across shots | High | Mood-board anchors as i2i references on every keyframe; prefer fewer-but-longer shots; retake UI |
| Cost blowup on retakes | Med | Caps + one-take default + estimate-at-gate |
| Music licensing for paid ads | Med | Licensed library only in v1; no generative music until cleared |
| Cloud Run limits (render CPU/time, ephemeral disk) | Med | Preview renders low-res; final render as background job; consider Cloud Run Jobs for FFmpeg finals |
| Claim leak via *visual* text baked into video frames | Med | On-screen text is code-composited only (Perfect Text); prompts instruct "no legible text" in generated frames — same rule as Studio reference lanes |
| Storage bloat | Med | GCS for video, lifecycle rules on intermediates (delete raw clips 30 days after final render) |

## 10. Success Metrics

- Brief → first preview cut: **< 60 min** wall clock, **< 10 min** human time.
- Cost per finished 30s video: tracked, target set after M1 baseline.
- % shots requiring retake: **< 25%** by M2 (proxy for keyframe/prompt quality).
- Claim-gate violations reaching a rendered frame: **0** (hard requirement).
- Downstream (v2): thumbstop/hook rate of pipeline videos vs. current video creatives.

## 11. Milestones

- **M0 — Prove the spine (manual-hybrid):** Brief → Concept → Script gate → Mood board → Shot pack export; human runs Higgsfield UI; clips uploaded back; auto stitch + TTS VO + music bed → single-aspect output. *No Higgsfield API dependency; validates the creative quality end-to-end.*
- **M1 — Automation MVP:** Higgsfield API (or fal-hosted adapter) with queue/caps; preview cut approval; per-shot retake UI; 9:16 + 16:9.
- **M2 — Production polish:** all aspect variants, burned captions, endcards, cost dashboard, storyboard editing UX, character-consistency upgrades.
- **M3 — Scale loop:** batch mode (one brief → N script/angle variants), feed ad performance back into the concept judge, film "recipes" (reusable templates per offer type).

## 12. Open Questions (need your call)

1. **Primary use case:** Hola Prime ad films (15–60s, mostly 9:16) — or also longer brand/YouTube content? PRD assumes ads-first.
2. **Higgsfield access:** which plan / is API access available on the account, and what are its rate limits + per-clip pricing? Determines M0 vs M1 ordering.
3. **Voice:** one consistent brand VO voice (pick/clone in ElevenLabs) or per-video voice choice?
4. **Music source:** which licensed library (Artlist/Epidemic/other) does the team already pay for?
5. **Approvers:** is script selection single-user, or does creative lead sign-off need a role check?
6. **Storage:** OK to add a GCS bucket to the Cloud Run project for video, keeping Cloudinary for images?
