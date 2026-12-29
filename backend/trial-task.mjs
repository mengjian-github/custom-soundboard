// Server-only trial-task settlement (backend measurement policy).
//
// One shipsite_events row per logical job, written only from server code that
// holds reliable evidence of the job's outcome (a verified entitlement
// reservation plus a usable delivery, or a real failure). Browsers can never
// reach this module: /api/_site/events rejects the trial_task name outright.
//
// Row id: "evs_" + first 16 lowercase hex of SHA-256 over the UTF-8 JSON array
// ["trial_task", projectId, stableJobId]; the INSERT is INSERT OR IGNORE so a
// replay of the same job settles exactly once.
//
// This project's product runs its core job on the visitor's device
// (site-config toolSpecs execution "client", privacy "in-browser"): the media
// never reaches the server, so there is no server-verifiable job outcome here
// and this module must not be called for device-side work without reliable
// server evidence. Unknown values stay null; nothing is inferred from the
// pricing lane, page claims, prices or the visitor's current plan.

/** The one project this settlement module serves. */
export const TRIAL_PROJECT_ID = "prj_7d8c04cc-7a9";

/** Web Crypto only: this runs in a Workers runtime, never node:crypto. */
export async function trialTaskRowId(projectId, stableJobId) {
  const data = new TextEncoder().encode(JSON.stringify(["trial_task", projectId, stableJobId]));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return (
    "evs_" +
    Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 16)
      .toLowerCase()
  );
}

/**
 * Settle one logical job. Fields:
 *   stableJobId  stable id for the logical job (required)
 *   access       "free" | "paid" — from the entitlement actually reserved,
 *                packs included; never inferred
 *   outcome      "ok" only when the delivery was usable, else "error"
 *   costMicros   actual total USD millionths including retries, else null
 *   allowance    the free tier's limit per 30 days, else null
 *   hit          1 once per account reaching that limit, else 0
 *   coveredFrom  ISO timestamp only since continuous, complete measurement
 *                under this policy, else null
 * Returns { written, id } or { skipped, reason }.
 */
export async function settleTrialTask(env, job = {}) {
  const projectId = env && env.SHIPSITE_PROJECT_ID ? String(env.SHIPSITE_PROJECT_ID) : "";
  if (projectId !== TRIAL_PROJECT_ID) return { skipped: true, reason: "project_mismatch" };
  if (!env || !env.DB) return { skipped: true, reason: "no_database" };
  const stableJobId = String(job.stableJobId || "").slice(0, 200);
  if (!stableJobId) return { skipped: true, reason: "missing_job_id" };
  const access = job.access === "paid" ? "paid" : job.access === "free" ? "free" : null;
  const outcome = job.outcome === "ok" ? "ok" : job.outcome === "error" ? "error" : null;
  const costMicros = Number.isFinite(Number(job.costMicros)) ? Math.round(Number(job.costMicros)) : null;
  const allowance = Number.isFinite(Number(job.allowance)) ? Math.round(Number(job.allowance)) : null;
  const hit = job.hit === 1 || job.hit === true ? 1 : 0;
  const coveredFrom = typeof job.coveredFrom === "string" && /^\d{4}-\d{2}-\d{2}T/.test(job.coveredFrom) ? job.coveredFrom : null;
  const id = await trialTaskRowId(projectId, stableJobId);
  const props = JSON.stringify({
    project: projectId,
    stable_job_id: stableJobId,
    access,
    outcome,
    cost_micros: costMicros,
    allowance,
    hit,
    covered_from: coveredFrom,
  }).slice(0, 4000);
  try {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(id, "trial_task", job.path || null, props, new Date().toISOString(), null)
      .run();
    return { written: true, id };
  } catch (error) {
    return { skipped: true, reason: "write_failed", detail: String((error && error.message) || error).slice(0, 200) };
  }
}
