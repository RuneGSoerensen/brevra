import express, { type ErrorRequestHandler } from "express";
import { requireAuth, type VerifyAccessToken } from "./auth.js";
import type { workspaceStore } from "./workspaces.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function workspaceName(body: unknown): string | null {
  if (
    !body ||
    typeof body !== "object" ||
    Object.keys(body).length !== 1 ||
    !("name" in body) ||
    typeof body.name !== "string"
  )
    return null;
  const name = body.name.trim();
  if (!name || Array.from(name).length > 100 || /[\p{Cc}\p{Cs}]/u.test(name))
    return null;
  return name;
}

export function workspaceRoutes(
  verify: VerifyAccessToken | undefined,
  store: ReturnType<typeof workspaceStore>,
) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use(requireAuth(verify));

  router.get("/", async (req, res) => {
    res.json(await store.listOwned(req.authUser!.id));
  });

  const parseJson = express.json({ limit: "8kb" });
  router.post(
    "/",
    (req, res, next) => {
      parseJson(req, res, (error) => {
        if (error) {
          res
            .status(error.status === 413 ? 413 : 400)
            .json({ error: "Invalid request body" });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      const name = workspaceName(req.body);
      if (!name) {
        res
          .status(400)
          .json({ error: "Supply only a workspace name of 1–100 characters." });
        return;
      }
      res.status(201).json(await store.create(req.authUser!.id, name));
    },
  );

  router.get("/:workspaceId", async (req, res) => {
    if (!uuid.test(req.params.workspaceId)) {
      res.status(400).json({ error: "Invalid workspace ID" });
      return;
    }
    const workspace = await store.findOwned(
      req.params.workspaceId,
      req.authUser!.id,
    );
    if (!workspace) {
      res.status(404).json({ error: "Workspace not found" });
      return;
    }
    res.json(workspace);
  });

  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof URIError) {
      res.status(400).json({ error: "Invalid workspace ID" });
      return;
    }
    res.status(500).json({ error: "Workspace operation failed" });
  };
  router.use(handleError);
  return router;
}
