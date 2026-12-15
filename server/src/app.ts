import { sending } from "./send.js";
import { webhookRoute } from "./gmail-webhook.js";
import express from "express";
import { requireAuth, type VerifyAccessToken } from "./auth.js";
import { workspaceRoutes } from "./workspace-routes.js";
import { workspaceStore } from "./workspaces.js";
import { conversationStore } from "./conversations.js";
import { messageStore } from "./messages.js";
import { gmailConnections } from "./gmail-connections.js";
import { aiRoute } from "./ai/route.js";

export function createApp(
  verifyAccessToken?: VerifyAccessToken,
  store = workspaceStore(),
  conversations = conversationStore(),
  messages = messageStore(),
  accounts = gmailConnections(),
  ai = aiRoute(),
  send = sending(),
) {
  const app = express();
  app.use(
    "/api/workspaces",
    workspaceRoutes(
      verifyAccessToken,
      store,
      conversations,
      messages,
      accounts,
      ai,
      send,
    ),
  );
  app.use("/api/webhooks/unipile", webhookRoute());
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "brevra-api",
    });
  });

  app.get("/api/me", requireAuth(verifyAccessToken), (req, res) => {
    const user = req.authUser;
    if (!user) throw new Error("Verified user is missing from the request.");
    res
      .set("Cache-Control", "no-store")
      .json({ id: user.id, email: user.email });
  });

  return app;
}
