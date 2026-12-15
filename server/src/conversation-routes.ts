import express from "express";
import type { Page } from "./conversation-types.js";
import { validUpdate, type conversationStore } from "./conversations.js";
import type { messageStore } from "./messages.js";
import type { workspaceStore } from "./workspaces.js";

export const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function pagination(query: express.Request["query"]): Page | null {
  const { limit = "25", offset = "0" } = query;
  if (
    typeof limit !== "string" ||
    typeof offset !== "string" ||
    !/^\d+$/.test(limit) ||
    !/^\d+$/.test(offset)
  )
    return null;
  const page = { limit: Number(limit), offset: Number(offset) };
  return page.limit >= 1 &&
    page.limit <= 50 &&
    Number.isSafeInteger(page.offset)
    ? page
    : null;
}

export function conversationRoutes(
  workspaces: ReturnType<typeof workspaceStore>,
  conversations: ReturnType<typeof conversationStore>,
  messages: ReturnType<typeof messageStore>,
  ai: express.RequestHandler[],
  send: express.RequestHandler[],
) {
  const router = express.Router({ mergeParams: true });
  router.use<{ workspaceId: string }>((req, res, next) => {
    if (!uuid.test(req.params.workspaceId)) {
      res.status(400).json({ error: "Invalid workspace ID" });
      return;
    }
    next();
  });
  router.param("conversationId", async (req, res, next, id: string) => {
    if (!uuid.test(id)) {
      res.status(400).json({ error: "Invalid conversation ID" });
      return;
    }
    const conversation = await conversations.find(
      String(req.params.workspaceId),
      req.authUser!.id,
      id,
    );
    if (!conversation) {
      res.status(404).json({ error: "Conversation not found" });
      return;
    }
    res.locals.conversation = conversation;
    next();
  });

  router.get<{ workspaceId: string }>("/", async (req, res) => {
    const channel = req.query.channel;
    if (
      channel !== undefined &&
      channel !== "email" &&
      channel !== "linkedin"
    ) {
      res.status(400).json({ error: "Invalid channel" });
      return;
    }
    const page = pagination(req.query);
    if (!page) {
      res.status(400).json({ error: "Invalid pagination" });
      return;
    }
    const { workspaceId } = req.params;
    const ownerId = req.authUser!.id;
    if (!(await workspaces.findOwned(workspaceId, ownerId))) {
      res.status(404).json({ error: "Workspace not found" });
      return;
    }
    res.json(await conversations.list(workspaceId, ownerId, page, channel));
  });
  router.get("/:conversationId", (_req, res) => {
    res.json(res.locals.conversation);
  });
  router.post("/:conversationId/send", ...send);
  router.use("/:conversationId/ai", ...ai);
  const parsePatch = express.json({ limit: "4kb" });
  router.patch<{ workspaceId: string; conversationId: string }>(
    "/:conversationId",
    (req, res, next) => {
      parsePatch(req, res, (error) => {
        if (error || !validUpdate(req.body)) {
          res.status(400).json({ error: "Invalid conversation update" });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      const updated = await conversations.update(
        req.params.workspaceId,
        req.authUser!.id,
        req.params.conversationId,
        req.body,
      );
      if (!updated) {
        res.status(404).json({ error: "Conversation not found" });
        return;
      }
      res.json({ ...res.locals.conversation, ...updated });
    },
  );
  router.get<{ workspaceId: string; conversationId: string }>(
    "/:conversationId/messages",
    async (req, res) => {
      const page = pagination(req.query);
      if (!page) {
        res.status(400).json({ error: "Invalid pagination" });
        return;
      }
      const { workspaceId, conversationId } = req.params;
      res.json(
        await messages.list(
          workspaceId,
          req.authUser!.id,
          conversationId,
          page,
          req.query.newest === "true",
        ),
      );
    },
  );
  return router;
}
