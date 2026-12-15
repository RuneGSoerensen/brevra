import express from "express";
import { uuid } from "./conversation-routes.js";
import type { workspaceStore } from "./workspaces.js";
import type { gmailConnections } from "./gmail-connections.js";

export function accountRoutes(
  workspaces: ReturnType<typeof workspaceStore>,
  accounts: ReturnType<typeof gmailConnections>,
) {
  const router = express.Router({ mergeParams: true });
  type Params = { workspaceId: string; id?: string };
  router.use<Params>(async (req, res, next) => {
    const { workspaceId } = req.params;
    // No browser-supplied account attributes, provider IDs or redirects.
    if (
      !uuid.test(workspaceId) ||
      Object.keys(req.query).length ||
      req.headers["transfer-encoding"] ||
      Number(req.headers["content-length"] ?? 0) !== 0
    ) {
      res.sendStatus(400);
      return;
    }
    if (!(await workspaces.findOwned(workspaceId, req.authUser!.id))) {
      res.sendStatus(404);
      return;
    }
    next();
  });
  router.param("id", (_req, res, next, id: string) => {
    if (!uuid.test(id)) res.sendStatus(400);
    else next();
  });
  router.get<Params>("/", async (req, res) => {
    res.json(await accounts.list(req.params.workspaceId, req.authUser!.id));
  });
  router.get<Params>("/recoveries", async (req, res) => {
    res.json(
      await accounts.recoveries(req.params.workspaceId, req.authUser!.id),
    );
  });
  router.post<Params>("/connections/:id/retry", async (req, res) => {
    const result = await accounts.start(
      req.params.workspaceId,
      req.authUser!.id,
      undefined,
      req.params.id,
    );
    if (result.error) res.sendStatus(result.error);
    else res.status(201).json(result);
  });
  router.get<Params>("/connections/:id", async (req, res) => {
    const row = await accounts.status(
      req.params.workspaceId,
      req.authUser!.id,
      req.params.id!,
    );
    if (!row) res.sendStatus(404);
    else res.json(row);
  });
  router.post<Params>("/linkedin/connect", async (req, res) => {
    const result = await accounts.start(
      req.params.workspaceId,
      req.authUser!.id,
      undefined,
      undefined,
      "linkedin",
    );
    if (result.error) res.sendStatus(result.error);
    else res.status(201).json(result);
  });
  router.post<Params>("/:id/allow-send", async (req, res) => {
    if (process.env.BREVRA_SEND_ENABLED !== "true") {
      res.sendStatus(403);
      return;
    }
    const result = await accounts.start(
      req.params.workspaceId,
      req.authUser!.id,
      req.params.id,
      undefined,
      "google",
      true,
    );
    if (result.error) res.sendStatus(result.error);
    else res.status(201).json(result);
  });
  router.post<Params>(["/connect", "/:id/reconnect"], async (req, res) => {
    const result = await accounts.start(
      req.params.workspaceId,
      req.authUser!.id,
      req.params.id,
    );
    if (result.error) res.sendStatus(result.error);
    else res.status(201).json(result);
  });
  return router;
}
