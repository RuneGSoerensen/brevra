import express from "express";
import { requireAuth, type VerifyAccessToken } from "./auth.js";

export function createApp(verifyAccessToken?: VerifyAccessToken) {
  const app = express();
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
