import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";
import tailwindcss from "@tailwindcss/vite";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Bundle the fixture with development React (act) and serve only loopback test assets.
test("authenticated live inbox with isolated browser fixtures", async (t) => {
  const bundle = await build({
    configFile: false,
    plugins: [tailwindcss()],
    mode: "development",
    logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("development") },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: "tests/live-inbox.tsx",
        formats: ["es"],
        fileName: "fixture",
      },
    },
  });
  const output = (bundle[0] ?? bundle).output;
  const js = output.find((entry) => entry.type === "chunk")?.code;
  const css = output.find((entry) => entry.fileName.endsWith(".css"))?.source;
  assert.ok(js);
  assert.ok(css);
  const server = createServer((req, res) => {
    if (req.url === "/fixture.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(js);
    } else
      res.end(
        `<!doctype html><style>${css}</style><body><script type="module" src="/fixture.js"></script></body>`,
      );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const profile = await mkdtemp(join(tmpdir(), "brevra-inbox-test-"));
  t.after(() =>
    rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    }),
  );
  const browser =
    process.env.BROWSER_BIN ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  for (const size of ["390,844", "1440,940"]) {
    const { stdout } = await promisify(execFile)(
      browser,
      [
        "--headless",
        "--window-size=" + size,
        "--disable-gpu",
        "--disable-extensions",
        "--no-first-run",
        "--user-data-dir=" + profile,
        "--virtual-time-budget=10000",
        "--dump-dom",
        "http://127.0.0.1:" +
          server.address().port +
          (size.startsWith("390") ? "/mobile" : "/desktop"),
      ],
      { timeout: 60000, maxBuffer: 2 ** 20 },
    );
    assert.ok(
      stdout.includes('data-result="passed"'),
      stdout.match(/data-failure="[^"]*"/)?.[0] ??
        "Browser fixture did not finish",
    );
  }
});
