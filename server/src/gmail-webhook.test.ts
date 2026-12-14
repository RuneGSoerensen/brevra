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
    BREVRA_FRONTEND_ORIGIN: "http://localhost:5173",
  };
  const ids = new Set<string>();
  const deliveries: unknown[] = [];
  const links: unknown[] = [];
  let database: "ready" | "down" | "unassociated" = "ready";
  app.use(
    webhookRoute(
      async (event) => {
        if (database === "down") throw Error();
        if (database === "unassociated") return false;
        ids.add(event.id);
        deliveries.push(event);
        return true;
      },
      env,
      async (delivery) => {
        if (database === "down") throw Error();
        links.push(delivery);
      },
    ),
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
    for (const [query, expected] of [
      [
        "account_id=acc_forged&provider=google&state=secret&redirect=https://evil.test",
        "pending",
      ],
      ["error_type=api/already_exists&error_detail=acc_forged", "duplicate"],
      ["error_title=cancelled", "cancelled"],
    ]) {
      const callback = await fetch(
        "http://127.0.0.1:" + port + "/return?" + query,
        { redirect: "manual" },
      );
      assert.equal(callback.status, 303);
      assert.equal(
        callback.headers.get("location"),
        "http://localhost:5173/#gmail=" + expected,
      );
      assert.equal(callback.headers.get("referrer-policy"), "no-referrer");
    }
    assert.equal(links.length, 0);
    for (const [type, kind] of [
      ["account.add", "new"],
      ["account.reconnect", "reconnect"],
    ]) {
      const payload = {
        account: { id: event.account_id, provider: "google" },
        state: "x".repeat(43),
      };
      const content = JSON.stringify({ ...event, type, payload });
      assert.equal(await send(content, sign(body)), 401);
      assert.equal(
        await send(
          JSON.stringify({ ...event, type, payload, account_id: "acc_swap" }),
        ),
        400,
      );
      assert.equal(await send(content), 204);
      assert.deepEqual(links.pop(), {
        provider: "google",
        id: event.id,
        account: event.account_id,
        type: kind,
        state: payload.state,
      });
      database = "down";
      assert.equal(await send(content), 503);
      database = "ready";
    }
    assert.equal(links.length, 0);
    for (const header of ["", "wrong", sign(body, now - 310), sign(body + " ")])
      assert.equal(await send(body, header), 401);
    assert.equal(await send("{"), 400);
    assert.equal(await send("x".repeat(1024 * 1024 + 1)), 413);
    assert.equal(
      await send(JSON.stringify({ ...event, type: "message.new" })),
      204,
    );
    assert.equal(
      await send(JSON.stringify({ ...event, account_provider: "outlook" })),
      403,
    );
    assert.equal(ids.size, 0);
    const linkedin = {
      ...event,
      type: "message.new",
      account_provider: "linkedin",
      payload: {
        object: "Message",
        id: "msg/",
        chat_id: "chat=",
        provider: "linkedin",
        text: "private",
      },
    };
    const content = JSON.stringify(linkedin);
    assert.equal(await send(content, sign(body)), 401);
    assert.equal(
      await send(
        JSON.stringify({ ...linkedin, payload: { message: linkedin.payload } }),
      ),
      400,
    );
    assert.equal(await send(content), 204);
    assert.deepEqual(deliveries.pop(), {
      id: event.id,
      account: event.account_id,
      chat: "chat=",
      message: "msg/",
    });
    const linked = {
      ...linkedin,
      type: "account.add",
      payload: {
        state: "x".repeat(43),
        account: { id: event.account_id, provider: "linkedin" },
      },
    };
    assert.equal(await send(JSON.stringify(linked)), 204);
    assert.deepEqual(links.pop(), {
      provider: "linkedin",
      id: event.id,
      account: event.account_id,
      type: "new",
      state: linked.payload.state,
    });
    assert.equal(
      await send(JSON.stringify({ ...linked, account_provider: "google" })),
      400,
    );
    ids.clear();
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
