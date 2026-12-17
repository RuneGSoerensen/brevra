import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";

test("Vercel rewrites only API paths to the configured HTTPS origin", async (t) => {
  const previous = process.env.BREVRA_API_ORIGIN;
  t.after(() => {
    if (previous === undefined) delete process.env.BREVRA_API_ORIGIN;
    else process.env.BREVRA_API_ORIGIN = previous;
  });

  for (const [index, origin] of [
    "https://api.example.test",
    "https://another-api.example.test/",
  ].entries()) {
    process.env.BREVRA_API_ORIGIN = origin;
    const { config } = await import(`../vercel.ts?valid=${index}`);
    assert.deepEqual(config, {
      rewrites: [
        {
          source: "/api/:path*",
          destination: new URL(origin).origin + "/api/:path*",
        },
      ],
    });
  }

  for (const [index, origin] of [
    undefined,
    "",
    "not-a-url",
    "http://api.example.test",
    "https://user:password@api.example.test",
    "https://api.example.test/api",
    "https://api.example.test/other/..",
    "https://api.example.test?",
    "https://api.example.test#",
  ].entries()) {
    if (origin === undefined) delete process.env.BREVRA_API_ORIGIN;
    else process.env.BREVRA_API_ORIGIN = origin;
    await assert.rejects(
      import(`../vercel.ts?invalid=${index}`),
      /BREVRA_API_ORIGIN/,
    );
  }
});

for (const mode of ["development", "production"]) {
  test(`session verification in ${mode}`, async (t) => {
    const production = mode === "production";
    const bundle = await build({
      configFile: false,
      envFile: false,
      mode,
      logLevel: "error",
      define: { "import.meta.env.PROD": JSON.stringify(production) },
      build: {
        write: false,
        lib: { entry: "src/features/auth/auth.ts", formats: ["es"] },
      },
    });
    const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
    const code = output.find((entry) => entry.type === "chunk")?.code;
    assert.ok(code);
    const moduleUrl = "data:text/javascript;base64," + Buffer.from(code).toString("base64");
    const { verifySession, SessionRejectedError } = await import(moduleUrl);

    const deadline = new AbortController();
    const timeout = t.mock.method(AbortSignal, "timeout", () => deadline.signal);
    let respond;
    const fetch = t.mock.method(globalThis, "fetch", (path, options) => {
      assert.equal(path, "/api/me");
      assert.equal(options.headers.Authorization, "Bearer fixture-token");
      assert.equal(options.cache, "no-store");
      return new Promise((resolve, reject) => {
        respond = resolve;
        if (options.signal.aborted) reject(options.signal.reason);
        else
          options.signal.addEventListener(
            "abort",
            () => reject(options.signal.reason),
            { once: true },
          );
      });
    });

    const caller = new AbortController();
    const pending = verifySession("fixture-token", caller.signal);
    assert.deepEqual(timeout.mock.calls[0].arguments, [
      production ? 90_000 : 8_000,
    ]);
    // Simulate a reply after the development deadline without a real timer.
    if (production) {
      respond(Response.json({ id: "fixture-user", email: null }));
      assert.deepEqual(await pending, { id: "fixture-user", email: null });
    } else {
      deadline.abort(new DOMException("Deadline expired", "TimeoutError"));
      await assert.rejects(pending, { name: "TimeoutError" });
    }

    timeout.mock.mockImplementation(() => new AbortController().signal);
    const cancelled = verifySession("fixture-token", caller.signal);
    caller.abort();
    await assert.rejects(cancelled, { name: "AbortError" });

    const unauthorized = verifySession("fixture-token", new AbortController().signal);
    respond(new Response(null, { status: 401 }));
    await assert.rejects(unauthorized, SessionRejectedError);
    assert.equal(fetch.mock.callCount(), 3);
  });
}
