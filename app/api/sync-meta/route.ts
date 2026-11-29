/**
 * POST /api/sync-meta — daily Meta ads sync (Cloud Scheduler → here).
 *
 * WHY: the Meta data in `creative_data` had gone stale (last synced 2026-06-22)
 * because `scripts/sync-meta-ads.js` was a manual "one-time backfill" CLI with
 * no scheduler behind it. This route wraps that same script so it can run on a
 * schedule (Cloud Scheduler hits it daily) or on demand by an admin.
 *
 * AUTH: two ways in —
 *   1. Cloud Scheduler / cron: header `x-sync-secret: <META_SYNC_SECRET>`
 *      (Scheduler has no user session; the secret is a Cloud Run env var).
 *   2. A logged-in user (manual "Sync now" from the UI) via the normal session.
 *
 * EXECUTION: the sync is kicked off DETACHED (fire-and-forget) and we return
 * 202 immediately — a full sync of ~15k ads takes 10-30 min, far past any
 * request timeout. Progress lands in Cloud Run logs; the summary is persisted
 * to the `meta_sync_runs` collection so the UI / GET can show last-run status.
 * A simple in-process mutex prevents two syncs overlapping.
 *
 * GET /api/sync-meta — last run status (for the UI + a quick health check).
 */

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/server/auth";
import clientPromise from "@/server/mongodb-client";
import path from "path";
import { createRequire } from "module";

// A REAL runtime require that the bundler (Turbopack) cannot see through.
// A plain `require(path.join(...))` gets statically analysed and fails with
// "Can't resolve './ROOT/scripts/...'" — createRequire sidesteps that so the
// CommonJS sync script (copied into the image by the Dockerfile) is loaded
// from disk at request time.
const runtimeRequire = createRequire(process.cwd() + "/");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // we return 202 fast; the sync runs detached

// Module-level mutex — Cloud Run keeps this instance alive while the sync
// runs (min-instances=1), so it's a reliable overlap guard per instance.
let syncInFlight: { startedAt: string; trigger: string } | null = null;

async function isAuthorized(req: NextRequest): Promise<{ ok: boolean; trigger: string; who?: string }> {
  const secret = process.env.META_SYNC_SECRET;
  const hdr = req.headers.get("x-sync-secret");
  if (secret && hdr && hdr === secret) return { ok: true, trigger: "scheduler" };
  try {
    const session: any = await auth();
    if (session?.user?.email) return { ok: true, trigger: "manual", who: session.user.email };
  } catch { /* fall through */ }
  return { ok: false, trigger: "none" };
}

async function recordRun(doc: Record<string, any>) {
  try {
    const client = await clientPromise;
    const db = client.db(process.env.MONGODB_DB || "reddit_data");
    await db.collection("meta_sync_runs").insertOne({ ...doc, recordedAt: new Date() });
  } catch (e: any) {
    console.warn("[sync-meta] could not record run:", e?.message);
  }
}

async function updateRun(runId: string, patch: Record<string, any>) {
  try {
    const client = await clientPromise;
    const db = client.db(process.env.MONGODB_DB || "reddit_data");
    await db.collection("meta_sync_runs").updateOne({ runId }, { $set: patch });
  } catch (e: any) {
    console.warn("[sync-meta] could not update run:", e?.message);
  }
}

export async function POST(req: NextRequest) {
  const authz = await isAuthorized(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  if (syncInFlight) {
    return NextResponse.json(
      { success: false, error: "A Meta sync is already running", inFlight: syncInFlight },
      { status: 409 },
    );
  }

  // Optional knobs from the body (all default to a FULL sync = same as the CLI).
  const body = await req.json().catch(() => ({} as any));
  const opts: Record<string, any> = {};
  if (Array.isArray(body?.accounts) && body.accounts.length) opts.accounts = body.accounts.map(String);
  if (Array.isArray(body?.statuses) && body.statuses.length) opts.statuses = body.statuses.map((s: string) => String(s).toUpperCase());
  if (Number.isFinite(body?.maxAdsPerAccount)) opts.maxAdsPerAccount = Number(body.maxAdsPerAccount);
  if (body?.dryRun === true) opts.dryRun = true;

  const runId = `sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const startedAt = new Date().toISOString();
  syncInFlight = { startedAt, trigger: authz.trigger };
  await recordRun({ runId, startedAt, trigger: authz.trigger, who: authz.who || null, status: "running", opts });

  // Load the CLI script as a module at RUNTIME (see runtimeRequire above).
  const { runMetaSync } = runtimeRequire(path.join(process.cwd(), "scripts", "sync-meta-ads.js"));

  // Fire-and-forget: return 202 now; the sync keeps running on this instance.
  (async () => {
    try {
      console.log(`[sync-meta] ▶ ${runId} started (${authz.trigger}${authz.who ? ` by ${authz.who}` : ""})`);
      const summary = await runMetaSync(opts);
      console.log(`[sync-meta] ✓ ${runId} done:`, JSON.stringify(summary));
      await updateRun(runId, { status: "done", finishedAt: new Date().toISOString(), summary });
    } catch (err: any) {
      console.error(`[sync-meta] ✗ ${runId} failed:`, err?.message);
      await updateRun(runId, { status: "failed", finishedAt: new Date().toISOString(), error: err?.message || String(err) });
    } finally {
      syncInFlight = null;
    }
  })();

  return NextResponse.json({ success: true, accepted: true, runId, startedAt, trigger: authz.trigger }, { status: 202 });
}

export async function GET(req: NextRequest) {
  const authz = await isAuthorized(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const client = await clientPromise;
    const db = client.db(process.env.MONGODB_DB || "reddit_data");
    const last = await db.collection("meta_sync_runs").find({}).sort({ startedAt: -1 }).limit(5).toArray();
    const newest = await db.collection("creative_data").find({}, { projection: { lastSyncedAt: 1 } }).sort({ lastSyncedAt: -1 }).limit(1).next();
    return NextResponse.json({
      inFlight: syncInFlight,
      newestLastSyncedAt: newest?.lastSyncedAt || null,
      recentRuns: last.map(({ _id, ...r }) => r),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "status failed" }, { status: 500 });
  }
}
