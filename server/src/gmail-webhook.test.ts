import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import express from "express";
import { webhookRoute } from "./gmail-webhook.js";

test("signed webhook receipt, replay, account checks and failure responses", async () => {
  const app = express();
  const env = {
    UNIPILE_WEBHOOK_SECRET: "fixture",
    UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID: "acc_fixture",
    UNIPILE_WEBHOOK_WORKSPACE_ID: "fixture",
  };
  const ids = new Set<string>();
  let database: "ready" | "down" | "unassociated" = "ready";
  app.use(
    webhookRoute(async (event) => {
      if (database === "down") throw Error();
      if (database === "unassociated") return false;
      ids.add(event.id);
      return true;
    }, env),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const port = address.port;
  const event = {
    id: "evt_fixture",
    type: "email.new",
    account_provider: "google",
    account_id: "acc_fixture",
    payload: { folder_id: "INBOX", email: { id: "email" } },
  };
  const body = JSON.stringify(event);
  const now = Math.floor(Date.now() / 1000);
  function sign(content: string, t = now) {
    return (
      "t=" +
      t +
      ",v0=" +
      createHmac("sha256", "fixture")
        .update(t + "." + content)
        .digest("hex")
    );
  }
  async function send(content: string, header = sign(content)) {
    return (
      await fetch("http://127.0.0.1:" + port, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "unipile-signature": header,
        },
        body: content,
      })
    ).status;
  }
  try {
    for (const header of ["", "wrong", sign(body, now - 310), sign(body + " ")])
      assert.equal(await send(body, header), 401);
    assert.equal(await send("{"), 400);
    assert.equal(await send("x".repeat(1024 * 1024 + 1)), 413);
    assert.equal(
      await send(JSON.stringify({ ...event, type: "message.new" })),
      204,
    );
    assert.equal(
      await send(JSON.stringify({ ...event, account_id: "acc_other" })),
      403,
    );
    assert.equal(ids.size, 0);
    assert.equal(await send(body), 204);
    assert.equal(await send(body), 204);
    assert.equal(ids.size, 1);
    database = "unassociated";
    assert.equal(await send(body), 403);
    database = "down";
    assert.equal(await send(body), 503);
    env.UNIPILE_WEBHOOK_SECRET = "";
    assert.equal(await send(body), 503);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
