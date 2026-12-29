import type { SupabaseClient } from "@supabase/supabase-js";
import * as webpush from "web-push";
import { pushPayload, validPushSubscription, type PushJob } from "./push";

export function pushConfigured() {
  return !!(
    process.env.VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY &&
    process.env.PUSH_DISPATCH_TOKEN &&
    process.env.PUSH_VAPID_SUBJECT
  );
}
let running: Promise<void> | null = null,
  lastRun = 0;
export async function dispatchPushJobs(db: SupabaseClient, force = false) {
  if (!pushConfigured()) return;
  if (running) {
    try {
      await running;
    } catch {}
    if (force) return dispatchPushJobs(db, true);
    return;
  }
  if (!force && Date.now() - lastRun < 15000) return;
  lastRun = Date.now();
  running = (async () => {
    const token = process.env.PUSH_DISPATCH_TOKEN!;
    for (let batch = 0; batch < 4; batch++) {
      const claimed = await db.rpc("claim_push_jobs", {
        dispatch_token: token,
      });
      if (claimed.error)
        throw new Error("Push dispatch could not claim queued messages.");
      const jobs = claimed.data as PushJob[];
      if (!Array.isArray(jobs) || !jobs.length) break;
      // Requests are restricted to browser-vendor push endpoints. Private device
      // URLs and keys are never sent back to the actor who changed the order.
      let retryPending = false;
      await Promise.all(
        jobs.map(async (job) => {
          let status = 400;
          if (
            validPushSubscription(job.subscription) &&
            Date.parse(job.expires_at) > Date.now()
          ) {
            try {
              const result = await webpush.sendNotification(
                job.subscription,
                JSON.stringify(
                  pushPayload(
                    job.kind,
                    job.order_id,
                    job.message,
                    job.test_order,
                  ),
                ),
                {
                  vapidDetails: {
                    subject: process.env.PUSH_VAPID_SUBJECT!,
                    publicKey: process.env.VAPID_PUBLIC_KEY!,
                    privateKey: process.env.VAPID_PRIVATE_KEY!,
                  },
                  TTL: Math.max(
                    1,
                    Math.min(
                      120,
                      Math.floor(
                        (Date.parse(job.expires_at) - Date.now()) / 1000,
                      ),
                    ),
                  ),
                  timeout: 5000,
                  urgency:
                    job.kind === "offer" ||
                    job.kind === "ready" ||
                    job.kind === "new_customer_order"
                      ? "high"
                      : "normal",
                },
              );
              status = result.statusCode;
            } catch (error) {
              status =
                typeof (error as { statusCode?: number }).statusCode ===
                "number"
                  ? (error as { statusCode: number }).statusCode
                  : 503;
            }
          }
          await db.rpc("finish_push_job", {
            dispatch_token: token,
            job_id: job.id,
            job_lease: job.lease,
            response_status: status,
          });
          if ((status === 429 || status >= 500) && job.attempts < 3)
            retryPending = true;
        }),
      );
      if (jobs.length < 25 && !retryPending) break;
      if (retryPending && batch < 3)
        await new Promise((resolve) => setTimeout(resolve, 10000));
    }
  })();
  try {
    await running;
  } catch {
    console.warn(
      "Phone notification delivery is deferred; queued messages will retry on the next active request.",
    );
  } finally {
    running = null;
  }
}
