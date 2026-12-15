import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { getDatabasePool } from "./db.js";
import {
  channelFor,
  createUnipileClient,
  type AccountProvider,
} from "./integrations/unipile/client.js";

const digest = (state: string) => createHash("sha256").update(state).digest();

// Recovery still creates the first Brevra association, but Unipile will send
// account.reconnect. Bind the fresh nonce to that event and that account.
const recoveryDigest = (state: string, external: string) =>
  digest(`recover:${external}:${state}`);

// Only a previously claimed, signed verification job proves which provider
// account this owner can retry. A duplicate redirect alone proves nothing.
const recoverable = `
  SELECT DISTINCT ON (j.external_account_id) c.id, j.external_account_id, c.created_at
  FROM public.gmail_connections c
  JOIN public.workspaces w ON w.id=c.workspace_id AND w.owner_user_id=c.user_id
  JOIN public.gmail_webhook_events j ON j.connection_id=c.id AND j.workspace_id=c.workspace_id
  WHERE c.workspace_id=$1 AND c.user_id=$2 AND c.kind='new' AND c.status='failed'
    AND c.provider='google' AND j.provider='google'
    AND j.event_type='verify' AND j.status='failed' AND j.error_class='invalid_event'
    AND NOT EXISTS (SELECT 1 FROM public.connected_accounts a
                    WHERE a.provider='google' AND a.external_account_id=j.external_account_id)
  ORDER BY j.external_account_id, c.created_at DESC`;

export function gmailConnections(
  database: () => Pool = getDatabasePool,
  provider = () => createUnipileClient(),
) {
  return {
    async list(workspace: string, user: string) {
      const result = await database().query(
        `SELECT a.id,a.provider,a.display_name AS "displayName",a.status,
$3::boolean AS "sendingEnabled", ($3 AND a.status='active' AND (a.provider='linkedin' OR a.gmail_send)) AS "canSend",
           CASE j.status WHEN 'pending' THEN 'importing' WHEN 'failed' THEN 'failed'
             ELSE 'ready' END AS sync
         FROM public.connected_accounts a
         JOIN public.workspaces w ON w.id=a.workspace_id
         LEFT JOIN LATERAL (
           SELECT status FROM public.gmail_webhook_events
           WHERE connected_account_id=a.id AND event_type='initial'
           ORDER BY received_at DESC LIMIT 1
         ) j ON true
         WHERE w.id=$1 AND w.owner_user_id=$2
           AND (a.provider,a.channel) IN (('google','email'),('linkedin','linkedin'))
         ORDER BY a.created_at,a.id`,
        [workspace, user, process.env.BREVRA_SEND_ENABLED === "true"],
      );
      return result.rows;
    },

    async status(workspace: string, user: string, id: string) {
      const result = await database().query(
        `SELECT c.provider, CASE WHEN c.status='pending' AND expires_at<=now() THEN 'expired'
                      ELSE c.status END AS status
         FROM public.gmail_connections c JOIN public.workspaces w ON w.id=c.workspace_id
         WHERE c.workspace_id=$1 AND c.user_id=$2 AND w.owner_user_id=$2 AND c.id=$3`,
        [workspace, user, id],
      );
      return result.rows[0];
    },

    async recoveries(workspace: string, user: string) {
      const { rows } = await database().query<{
        id: string;
        external_account_id: string;
      }>(
        `SELECT * FROM (${recoverable}) candidates ORDER BY created_at DESC LIMIT 3`,
        [workspace, user],
      );
      const results = await Promise.all(
        rows.map(async (row) => {
          try {
            const { mailbox, status } = await provider().gmailAccount(
              row.external_account_id,
            );
            if (status === "ineligible" || status === "active")
              return { id: row.id, displayName: mailbox };
          } catch {
            // A removed or unverifiable mailbox must never be offered.
          }
        }),
      );
      return results.filter((row) => row !== undefined);
    },

    async start(
      workspace: string,
      user: string,
      account?: string,
      retry?: string,
      selected: AccountProvider = "google",
      upgrade = false,
    ) {
      const pool = database();
      const db = await pool.connect();
      const state = randomBytes(32).toString("base64url");
      let session: { id: string; expires_at: Date };
      let external: string | undefined;
      try {
        await db.query("BEGIN");
        // Serialize the per-user rate check across workspaces and API instances.
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [
          user,
        ]);
        const owned = await db.query(
          "SELECT id FROM public.workspaces WHERE id=$1 AND owner_user_id=$2 FOR SHARE",
          [workspace, user],
        );
        if (!owned.rowCount) {
          await db.query("ROLLBACK");
          return { error: 404 } as const;
        }
        if (retry) {
          const target = await db.query(
            `SELECT external_account_id FROM (${recoverable}) candidates WHERE id=$3`,
            [workspace, user, retry],
          );
          if (!target.rowCount || account || selected !== "google") {
            await db.query("ROLLBACK");
            return { error: 404 } as const;
          }
          external = target.rows[0].external_account_id;
        } else if (account) {
          const target = await db.query(
            `SELECT external_account_id,provider FROM public.connected_accounts
             WHERE workspace_id=$1 AND id=$2
               AND (provider,channel) IN (('google','email'),('linkedin','linkedin'))
               AND ${upgrade ? "status='active' AND provider='google'" : "status='reauth_required'"} FOR SHARE`,
            [workspace, account],
          );
          if (!target.rowCount) {
            await db.query("ROLLBACK");
            return { error: 404 } as const;
          }
          external = target.rows[0].external_account_id;
          selected = target.rows[0].provider;
        }
        const result = await db.query(
          `INSERT INTO public.gmail_connections(workspace_id,user_id,kind,account_id,state_hash,provider,request_send)
           SELECT $1,$2,$3,$4,$5,$6,$7 WHERE (
             SELECT count(*) FROM public.gmail_connections
             WHERE user_id=$2 AND created_at>now()-interval '10 minutes'
           ) < 5 RETURNING id,expires_at`,
          [
            workspace,
            user,
            account ? "reconnect" : "new",
            account,
            retry && external ? recoveryDigest(state, external) : digest(state),
            selected,
            upgrade,
          ],
        );
        await db.query("COMMIT");
        if (!result.rowCount) return { error: 429 } as const;
        session = result.rows[0];
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      } finally {
        db.release();
      }
      try {
        const url = await provider().hostedLink(
          state,
          session.expires_at,
          external,
          selected,
          undefined,
          upgrade,
        );
        return { connectionId: session.id, url };
      } catch {
        await pool.query(
          "UPDATE public.gmail_connections SET status='failed' WHERE id=$1 AND status='pending'",
          [session.id],
        );
        return { error: 502 } as const;
      }
    },
  };
}

export type AccountEvent = {
  provider?: AccountProvider;
  id: string;
  account: string;
  type: "new" | "reconnect" | "refresh" | "remove";
  state?: string;
};

export async function enqueueAccount(
  event: AccountEvent,
  pool = getDatabasePool(),
) {
  const provider = event.provider ?? "google";
  if (event.type === "new" || event.type === "reconnect") {
    if (!event.state || !/^[\w-]{43}$/.test(event.state)) return;
    // A valid signed delivery consumes the nonce exactly once. A queue insert
    // failure rolls the claim back. Verification can safely outlive the link.
    await pool.query(
      `WITH claimed AS (
         UPDATE public.gmail_connections c SET status='verifying'
         FROM public.workspaces w WHERE w.id=c.workspace_id AND w.owner_user_id=c.user_id
         AND c.provider=$6 AND c.status='pending' AND c.expires_at>clock_timestamp()
         AND ((c.state_hash=$1 AND c.kind=$2)
              OR (c.state_hash=$5 AND c.kind='new' AND $2='reconnect'))
         AND (c.kind='new' OR EXISTS (
           SELECT 1 FROM public.connected_accounts a WHERE a.id=c.account_id
           AND a.workspace_id=c.workspace_id AND a.external_account_id=$3
           AND a.provider=c.provider AND a.channel=$7 AND a.status<>'disconnected'
         )) RETURNING c.workspace_id,c.id,c.provider
       ) INSERT INTO public.gmail_webhook_events
           (event_id,event_type,external_account_id,workspace_id,connection_id,provider)
         SELECT $4,'verify',$3,workspace_id,id,provider FROM claimed`,
      [
        digest(event.state),
        event.type,
        event.account,
        event.id,
        recoveryDigest(event.state, event.account),
        provider,
        channelFor[provider],
      ],
    );
    return;
  }
  await pool.query(
    `INSERT INTO public.gmail_webhook_events
       (event_id,event_type,external_account_id,workspace_id,connected_account_id,provider)
     SELECT $1,$2,$3,workspace_id,id,provider FROM public.connected_accounts
     WHERE provider=$4 AND channel=$5 AND external_account_id=$3
       AND status<>'disconnected' ON CONFLICT(event_id) DO NOTHING`,
    [event.id, event.type, event.account, provider, channelFor[provider]],
  );
}
