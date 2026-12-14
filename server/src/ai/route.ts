import express, { type RequestHandler } from "express";
import type { Conversation } from "../conversation-types.js";
import { loadContext } from "./context.js";
import { GenerationError, openAIReplies } from "./openai.js";
import { validPreferences } from "./prompt.js";

// One instance per app. Only admitted requests count against the rolling limit.
export function generationLimit(now = Date.now) {
  const active = new Set<string>();
  const attempts = new Map<string, number[]>();
  return async function run<T>(user: string, operation: () => Promise<T>) {
    const time = now();
    for (const [id, timestamps] of attempts) {
      if (timestamps.at(-1)! <= time - 60_000) attempts.delete(id);
    }
    const recent = (attempts.get(user) ?? []).filter((t) => t > time - 60_000);
    if (active.has(user) || recent.length >= 10)
      throw new GenerationError(429, "AI rate limit");
    attempts.set(user, [...recent, time]);
    active.add(user);
    try {
      return await operation();
    } finally {
      active.delete(user);
    }
  };
}

export function aiRoute(
  generate = openAIReplies(),
  contextFor = loadContext,
): RequestHandler[] {
  const parse = express.json({ limit: "1kb", inflate: false });
  const limited = generationLimit();
  return [
    (req, res, next) => {
      parse(req, res, (error) => {
        if (
          error ||
          !validPreferences(req.body) ||
          Object.keys(req.query).length
        ) {
          res
            .status(error?.status === 413 ? 413 : 400)
            .json({ error: "Invalid AI preferences" });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      const user = req.authUser!.id;
      const conversation: Conversation = res.locals.conversation;
      const { tone, length } = req.body;
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      try {
        const suggestion = await limited(user, async () => {
          const context = await contextFor(
            String(req.params.workspaceId),
            user,
            conversation,
          );
          if (res.destroyed) return;
          if (!context)
            throw new GenerationError(422, "No incoming message to reply to");
          const text = await generate(
            context,
            { tone, length },
            controller.signal,
          );
          return {
            conversationId: conversation.id,
            basedOnMessageId: context.basedOnMessageId,
            text,
            tone,
            length,
            generatedAt: new Date().toISOString(),
          };
        });
        if (!res.destroyed) res.json(suggestion);
      } catch (error) {
        if (res.destroyed) return;
        if (!(error instanceof GenerationError)) throw error;
        res.status(error.status).json({ error: error.message });
      }
    },
  ];
}
