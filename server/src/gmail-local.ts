import express from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { webhookRoute } from "./gmail-webhook.js";

for (const name of ["UNIPILE_WEBHOOK_SECRET", "BREVRA_FRONTEND_ORIGIN"]) {
  if (!process.env[name]?.trim())
    throw Error("Missing " + name + " in server/.env");
}

const cached = join(tmpdir(), "brevra-local-webhook", "cloudflared.exe");
const tunnelBin = existsSync(cached) ? cached : "cloudflared";
const children: ChildProcess[] = [];
let stopping = false;
const server = express()
  .use("/api/webhooks/unipile", webhookRoute())
  .listen(39761, "127.0.0.1", () => {
    const worker = spawn(process.execPath, ["dist/gmail-worker.js", "start"], {
      stdio: "inherit",
    });
    const tunnel = spawn(
      tunnelBin,
      ["tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:39761"],
      {
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    for (const child of [worker, tunnel]) {
      children.push(child);
      child.once("error", () =>
        stop(
          "Could not launch the worker or cloudflared. Check that cloudflared is installed.",
        ),
      );
      child.once("exit", () => stop("A sync process exited."));
    }
    createInterface({ input: tunnel.stderr }).on("line", (line: string) => {
      const url = line.match(
        /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i,
      )?.[0];
      if (url)
        console.log(
          "Set UNIPILE_CALLBACK_ORIGIN=" +
            url +
            " and restart the API. Set the Unipile endpoint to " +
            url +
            "/api/webhooks/unipile",
        );
    });
  });
server.on("error", () =>
  stop(
    "Could not bind the local receiver. Check whether port 39761 is already in use.",
  ),
);
function stop(reason?: string) {
  if (stopping) return;
  stopping = true;
  if (reason) {
    console.error(reason);
    process.exitCode = 1;
  }
  for (const child of children) child.kill();
  server.close();
}
process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());
