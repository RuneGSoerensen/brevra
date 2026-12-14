import { draftStore } from "./drafts.js";
import { uuid } from "../conversation-routes.js";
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
  drafts = draftStore(),
): RequestHandler[] {
  const limited = generationLimit();
  const router = express.Router({ mergeParams: true });
  const small = express.json({ limit: "1kb", inflate: false });
  const edit = express.json({ limit: "24kb", inflate: false });
  function invalid(): never {
    throw new GenerationError(400, "Invalid draft request");
  }
  function scope(req: express.Request) {
    return {
      workspace: String(req.params.workspaceId),
      owner: req.authUser!.id,
      conversation: String(req.params.conversationId),
    };
  }
  function expected(id: unknown, version: unknown) {
    if (
      typeof id !== "string" ||
      !uuid.test(id) ||
      typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1
    )
      invalid();
    return { id: id.toLowerCase(), version };
  }
  router.use((req, res, next) => {
    if (Object.keys(req.query).length) invalid();
    const parser = req.method === "PATCH" ? edit : small;
    parser(req, res, (error) => {
      if (error)
        return next(
          new GenerationError(
            error.status === 413 ? 413 : 400,
            "Invalid request body",
          ),
        );
      next();
    });
  });
  router.get("/draft", async (req, res) => {
    if (
      req.body !== undefined ||
      req.headers["transfer-encoding"] ||
      Number(req.headers["content-length"])
    )
      invalid();
    res.json(await drafts(scope(req), { kind: "read" }));
  });
  router.post("/generate", async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) invalid();
    const { draftId, version, ...preferences } = body;
    if (!validPreferences(preferences)) invalid();
    const target =
      draftId === undefined && version === undefined
        ? undefined
        : expected(draftId, version);
    const access = scope(req);
    const conversation: Conversation = res.locals.conversation;
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    const saved = await limited(access.owner, async () => {
      await drafts(access, { kind: "check", expected: target });
      const context = await contextFor(
        access.workspace,
        access.owner,
        conversation,
      );
      if (res.destroyed) return;
      if (!context)
        throw new GenerationError(422, "No incoming message to reply to");
      const text = await generate(context, preferences, controller.signal);
      if (res.destroyed) return;
      return drafts(access, {
        kind: "replace",
        expected: target,
        preferences,
        text,
        context,
      });
    });
    if (!res.destroyed) res.json(saved);
  });
  for (const kind of ["edit", "approve", "discard"] as const) {
    const method = kind === "edit" ? "patch" : "post";
    router[method](
      "/drafts/:draftId" + (kind === "edit" ? "" : "/" + kind),
      async (req, res) => {
        const body = req.body;
        if (
          !body ||
          typeof body !== "object" ||
          Array.isArray(body) ||
          Object.keys(body).length !== (kind === "edit" ? 2 : 1)
        )
          invalid();
        const target = expected(req.params.draftId, body.version);
        if (kind === "edit") {
          if (
            typeof body.text !== "string" ||
            !body.text.trim() ||
            body.text.length > 4000 ||
            /[\p{Cs}\x00]/u.test(body.text)
          )
            invalid();
          res.json(
            await drafts(scope(req), {
              kind,
              expected: target,
              text: body.text,
            }),
          );
        } else res.json(await drafts(scope(req), { kind, expected: target }));
      },
    );
  }
  const errors: express.ErrorRequestHandler = (error, _req, res, next) => {
    if (!(error instanceof GenerationError)) return next(error);
    res.status(error.status).json({ error: error.message });
  };
  router.use(errors);
  return [router];
}
