import { createHash } from "node:crypto";
import { getDatabasePool } from "../db.js";
import { conversationStore } from "../conversations.js";
import { loadContext, type ReplyContext } from "./context.js";
import { GenerationError } from "./openai.js";
import type { Preferences } from "./prompt.js";

export type Expected = { id: string; version: number };
type Scope = { workspace: string; owner: string; conversation: string };
type Operation =
  | { kind: "read" }
  | { kind: "check"; expected?: Expected }
  | {
      kind: "replace";
      expected?: Expected;
      context: ReplyContext;
      text: string;
      preferences: Preferences;
    }
  | { kind: "edit"; expected: Expected; text: string }
  | { kind: "approve" | "discard"; expected: Expected };

type Saved = Expected &
  Preferences & {
    conversationId: string;
    basedOnMessageId: string;
    text: string;
    status: "available" | "approved";
    approvedAt: Date | null;
    editedAt: Date | null;
    generatedAt: Date;
    fingerprint: string | null;
  };
const fields = `id, conversation_id as "conversationId", based_on_message_id as "basedOnMessageId",
  text, status, tone, length, version, approved_at as "approvedAt", edited_at as "editedAt",
  created_at as "generatedAt", context_hash as fingerprint`;

export function fingerprint(context: ReplyContext) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        context.basedOnMessageId,
        context.input,
        context.history,
      ]),
    )
    .digest("hex");
}
function conflict(): never {
  throw new GenerationError(409, "Reload draft");
}
function missing(): never {
  throw new GenerationError(404, "Draft not found");
}

export function draftStore(pool = getDatabasePool) {
  return async ({ workspace, owner, conversation }: Scope, op: Operation) => {
    const db = await pool().connect();
    try {
      await db.query("BEGIN");
      // Serialize transitions and conflict with FK locks on new messages.
      const scoped = [workspace, conversation];
      const access = await db.query(
        `SELECT c.id FROM public.conversations c
        JOIN public.workspaces w ON w.id=c.workspace_id
        WHERE c.workspace_id=$1 AND c.id=$2 AND w.owner_user_id=$3
        FOR UPDATE OF c FOR SHARE OF w`,
        [...scoped, owner],
      );
      if (!access.rowCount) missing();
      const current = (
        await db.query<Saved>(
          `SELECT ${fields} FROM public.ai_drafts d
        WHERE workspace_id=$1 AND conversation_id=$2 AND is_current
          AND NOT EXISTS (SELECT 1 FROM public.messages m WHERE m.ai_draft_id=d.id)
        FOR UPDATE`,
          scoped,
        )
      ).rows[0];
      if (op.kind !== "read") {
        const expected = op.expected;
        if (expected && current?.id !== expected.id) {
          const known = await db.query(
            "SELECT id FROM public.ai_drafts WHERE workspace_id=$1 AND conversation_id=$2 AND id=$3",
            [...scoped, expected.id],
          );
          if (!known.rowCount) missing();
          conflict();
        }
        if (current?.version !== expected?.version) conflict();
      }
      let hash: string | null = null;
      if (op.kind !== "check" && (current || op.kind === "replace")) {
        const query = db.query.bind(db);
        const row = await conversationStore(query).find(
          workspace,
          owner,
          conversation,
        );
        if (!row) missing();
        const context = await loadContext(workspace, owner, row, query);
        if (context) hash = fingerprint(context);
      }
      const stale = !hash || current?.fingerprint !== hash;
      async function apply(): Promise<Saved | null> {
        if (op.kind === "read" || op.kind === "check") return current ?? null;
        if (op.kind === "approve") {
          if (
            !current ||
            stale ||
            !current.text.trim() ||
            current.text.length > 4000
          )
            conflict();
          if (current.status === "approved") return current;
        }
        if (op.kind === "replace" && fingerprint(op.context) !== hash)
          conflict();
        if (current) {
          const change =
            op.kind === "edit"
              ? "text=$5, edited_at=clock_timestamp(),status='available',approved_at=null"
              : op.kind === "approve"
                ? "status='approved',approved_at=clock_timestamp()"
                : "status='ignored',approved_at=null,is_current=false";
          const updated = await db.query<Saved>(
            `UPDATE public.ai_drafts SET ${change},version=version+1
            WHERE workspace_id=$1 AND conversation_id=$2 AND id=$3 AND version=$4 AND is_current
            RETURNING ${fields}`,
            [
              ...scoped,
              current.id,
              current.version,
              ...(op.kind === "edit" ? [op.text] : []),
            ],
          );
          if (!updated.rowCount) conflict();
          if (op.kind !== "replace")
            return op.kind === "discard" ? null : updated.rows[0];
        }
        if (op.kind !== "replace") conflict();
        return (
          await db.query<Saved>(
            `INSERT INTO public.ai_drafts
          (workspace_id,conversation_id,based_on_message_id,text,tone,length,context_hash)
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${fields}`,
            [
              ...scoped,
              op.context.basedOnMessageId,
              op.text,
              op.preferences.tone,
              op.preferences.length,
              hash,
            ],
          )
        ).rows[0];
      }
      const saved = await apply();
      await db.query("COMMIT");
      if (!saved) return null;
      const { fingerprint: stored, ...draft } = saved;
      return { ...draft, outdated: !hash || stored !== hash };
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  };
}
