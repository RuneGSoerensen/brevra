import express from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getDatabasePool } from "./db.js";
import { identifier, object } from "./integrations/unipile/email.js";
import { callbackOrigin } from "./integrations/unipile/client.js";
import { enqueueAccount } from "./gmail-connections.js";

interface Delivery {
  id: string;
  account: string;
  email: string;
}
export async function enqueue(event: Delivery, pool = getDatabasePool()) {
  const result = await pool.query(
    `WITH target AS (
    SELECT id,workspace_id FROM public.connected_accounts WHERE provider='google' AND channel='email'
    AND status='active' AND external_account_id=$2
  ), saved AS (INSERT INTO public.gmail_webhook_events
    (event_id,external_account_id,email_id,event_type,workspace_id,connected_account_id)
    SELECT $1,$2,$3,'email.new',workspace_id,id FROM target ON CONFLICT(event_id) DO NOTHING)
    SELECT id FROM target`,
    [event.id, event.account, event.email],
  );
  return !!result.rowCount;
}
const lifecycle = new Set([
  "account.status.running",
  "account.status.disconnected",
  "account.status.errored",
  "account.status.partial",
  "account.status.degraded",
  "account.locked",
  "account.unlocked",
  "account.remove",
]);

export function webhookRoute(
  save = enqueue,
  env = process.env,
  saveAccount = enqueueAccount,
) {
  const router = express.Router();
  router.get("/return", (req, res) => {
    // Navigation hints only. Never reflect provider details or state to the app.
    const error = req.query.error_type;
    const outcome =
      error === "api/already_exists"
        ? "duplicate"
        : error || req.query.error_title || req.query.error
          ? "cancelled"
          : "pending";
    const origin = callbackOrigin(env.BREVRA_FRONTEND_ORIGIN, true);
    res
      .set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" })
      .redirect(303, origin + "/#gmail=" + outcome);
  });
  router.post(
    "/",
    express.raw({ type: "application/json", limit: "1mb", inflate: false }),
    async (req, res) => {
      const secret = env.UNIPILE_WEBHOOK_SECRET;
      if (!secret) {
        res.sendStatus(503);
        return;
      }
      const header = /^t=(\d{1,12}),v0=([0-9a-f]{64})$/.exec(
        req.get("unipile-signature") ?? "",
      );
      if (
        !Buffer.isBuffer(req.body) ||
        !header ||
        Math.abs(Date.now() / 1000 - Number(header[1])) > 300 ||
        !timingSafeEqual(
          createHmac("sha256", secret)
            .update(header[1] + ".")
            .update(req.body)
            .digest(),
          Buffer.from(header[2], "hex"),
        )
      ) {
        res.sendStatus(401);
        return;
      }
      let event: unknown;
      try {
        event = JSON.parse(req.body.toString("utf8"));
      } catch {
        res.sendStatus(400);
        return;
      }
      if (
        !object(event) ||
        !identifier(event.id) ||
        !/^evt_[\w-]+$/.test(event.id) ||
        !identifier(event.account_id) ||
        !/^acc_[\w-]+$/.test(event.account_id) ||
        !identifier(event.type)
      ) {
        res.sendStatus(400);
        return;
      }
      const link =
        event.type === "account.add" || event.type === "account.reconnect";
      if (event.type !== "email.new" && !link && !lifecycle.has(event.type)) {
        res.sendStatus(204);
        return;
      }
      if (event.account_provider !== "google") {
        res.sendStatus(403);
        return;
      }
      const payload = event.payload;
      if (event.type !== "email.new") {
        if (
          !object(payload) ||
          ((link || event.type === "account.remove") &&
            (!object(payload.account) ||
              payload.account.id !== event.account_id ||
              (link && payload.account.provider !== "google")))
        ) {
          res.sendStatus(400);
          return;
        }
        try {
          await saveAccount({
            id: event.id,
            account: event.account_id,
            type:
              event.type === "account.add"
                ? "new"
                : event.type === "account.reconnect"
                  ? "reconnect"
                  : event.type === "account.remove"
                    ? "remove"
                    : "refresh",
            state:
              typeof payload.state === "string" ? payload.state : undefined,
          });
          res.sendStatus(204);
        } catch {
          res.sendStatus(503);
        }
        return;
      }
      if (
        !object(payload) ||
        !identifier(payload.folder_id) ||
        !object(payload.email) ||
        !identifier(payload.email.id)
      ) {
        res.sendStatus(400);
        return;
      }
      try {
        res.sendStatus(
          (await save({
            id: event.id,
            account: event.account_id,
            email: payload.email.id,
          }))
            ? 204
            : 403,
        );
      } catch {
        res.sendStatus(503);
      }
    },
  );
  router.use(((err, _req, res, _next) => {
    res.sendStatus(err.status === 413 ? 413 : 400);
  }) as express.ErrorRequestHandler);
  return router;
}
