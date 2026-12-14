import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { WorkspaceInbox } from "../src/features/live/WorkspaceInbox";
import { inboxApi } from "../src/features/live/api";
import { ConnectedAccounts } from "../src/features/live/ConnectedAccounts";

async function run() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let rows: { id: string; name: string }[] = [];
  let fail = false;
  let rejected = 0;
  let writes = 0;
  let delayed: (() => void) | undefined;
  let oldSignal: AbortSignal | undefined;
  let finishUpdate: (() => void) | undefined;
  let updateSignal: AbortSignal | undefined;
  let updateBody = "";
  const calls: string[] = [];
  let connection = "pending";
  let sync = "importing";
  let action = "";
  let recovery = false;
  let added = false;
  const summary = (id: string) => ({
    id,
    contactDisplayName: null,
    subject: id,
    channel: "email",
    status: "open",
    isPriority: true,
    isUnread: true,
    needsReply: false,
    lastMessagePreview: "Uddrag",
    lastMessageAt: null,
    createdAt: "2026-01-01T10:00:00Z",
  });
  const reply = (data: unknown, status = 200) =>
    ({
      status,
      ok: status >= 200 && status < 300,
      json: async () => structuredClone(data),
    }) as Response;
  globalThis.fetch = async (input, init) => {
    const path = String(input);
    if (new Headers(init?.headers).get("authorization") !== "Bearer fixture")
      throw Error("Missing bearer");
    calls.push(path);
    if (fail) return reply({}, 503);
    if (path.includes("/accounts")) {
      if (init?.method === "POST") {
        action = path;
        return reply(
          { connectionId: "session", url: "https://auth.unipile.com/fixture" },
          201,
        );
      }
      if (path.endsWith("/connections/session"))
        return reply({ status: connection });
      if (path.endsWith("/recoveries"))
        return reply(
          recovery && !added
            ? [{ id: "prior", displayName: "new@example.test" }]
            : [],
        );
      if (path.includes("/b/")) return reply([]);
      return reply([
        ...(added
          ? [
              {
                id: "three",
                displayName: "new@example.test",
                status: "active",
                sync: "ready",
              },
            ]
          : []),
        {
          id: "one",
          displayName: "one@example.test",
          provider: "google",
          status: "active",
          sync,
        },
        {
          id: "two",
          displayName: "two@example.test",
          provider: "google",
          status: "reauth_required",
          sync: "ready",
        },
      ]);
    }
    if (path === "/api/workspaces") {
      if (init?.method === "POST") {
        writes++;
        rows = [{ id: "a", name: JSON.parse(String(init.body)).name }];
        return reply(rows[0], 201);
      }
      return reply(rows);
    }
    if (path.includes("/b/conversations?")) return reply([]);
    if (path.includes("/conversations?")) {
      return reply(
        path.endsWith("offset=0")
          ? Array.from({ length: 25 }, (_, i) => summary("Samtale " + i))
          : [summary("Sidste samtale")],
      );
    }
    const id = decodeURIComponent(path.split("/")[5]);
    if (init?.method === "PATCH") {
      check(
        path === "/api/workspaces/a/conversations/Samtale%200",
        "PATCH target",
      );
      updateBody = String(init.body);
      updateSignal = init.signal ?? undefined;
      await new Promise<void>((resolve) => {
        finishUpdate = resolve;
      });
      return reply({
        ...summary(id),
        ...JSON.parse(updateBody),
        updatedAt: "2026-02-01",
      });
    }
    if (path.includes("/messages?")) {
      if (id === "Samtale 1") {
        oldSignal = init?.signal ?? undefined;
        await new Promise<void>((resolve) => {
          delayed = resolve;
        });
      }
      return reply([
        {
          id: "m",
          direction: "outgoing",
          status: "pending",
          body: "Historik " + id,
          sentAt: null,
          createdAt: "2026-01-01",
        },
      ]);
    }
    return reply(summary(id));
  };
  function check(condition: unknown, message: string) {
    if (!condition) throw Error(message);
  }
  const text = () => container.textContent ?? "";
  const click = async (label: string) => {
    const button = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes(label),
    );
    check(button, "Missing button " + label);
    await act(async () => button!.click());
  };
  const render = async (user: string) => {
    await act(async () =>
      root.render(
        <WorkspaceInbox
          key={user}
          userId={user}
          token="fixture"
          onUnauthorized={unauthorized}
        />,
      ),
    );
  };
  function unauthorized() {
    rejected++;
  }
  const signal = new AbortController().signal;
  await inboxApi("", unauthorized)
    .workspaces(signal)
    .catch(() => {});
  check(rejected === 1 && !calls.length, "Missing auth");
  await render("first");
  check(
    text().includes("Opret dit første") && writes === 0,
    "Empty workspace or automatic creation",
  );
  const input = container.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "Arbejde");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Opret arbejdsområde");
  check(
    writes === 1 && text().includes("Historik Samtale 0"),
    "Explicit creation and loading",
  );
  check(
    text().includes("Ukendt kontakt") &&
      text().includes("Uddrag") &&
      text().includes("Oprettet"),
    "Nullable mapping",
  );
  check(
    !container.querySelector("textarea") &&
      !text().includes("Godkend og send") &&
      text().includes("Afsendelse er ikke tilgængelig"),
    "Live write controls",
  );
  const control = (label: string) =>
    Array.from(
      container.querySelectorAll<HTMLButtonElement>("fieldset button"),
    ).find((button) => button.textContent?.startsWith(label))!;
  check(
    control("Ulæst").ariaPressed === "true" &&
      control("Kræver svar").ariaPressed === "false",
    "Confirmed toggle states",
  );
  await act(async () => control("Kræver svar").click());
  check(
    updateBody === '{"needsReply":true}' &&
      control("Kræver svar").matches(":disabled") &&
      control("Kræver svar").ariaPressed === "false",
    "Wait for PATCH confirmation",
  );
  await act(async () => finishUpdate?.());
  check(
    control("Kræver svar").ariaPressed === "true" &&
      container.querySelector(
        '[aria-label="1 kræver svar blandt indlæste samtaler"]',
      ),
    "Confirmed counter and state",
  );
  await click("Ubesvarede");
  check(
    !text().includes("Samtale 2") && text().includes("Samtale 0"),
    "Reply filter follows patch",
  );
  await click("Alle");
  fail = true;
  await act(async () => control("Ulæst").click());
  check(
    control("Ulæst").ariaPressed === "true" &&
      container.querySelector('[role="alert"]'),
    "Failed PATCH preserves state",
  );
  fail = false;
  await click("Hent flere samtaler");
  check(text().includes("Sidste samtale"), "List pagination");
  await click("Samtale 1");
  await click("Sidste samtale");
  check(
    oldSignal?.aborted && text().includes("Historik Sidste samtale"),
    "Conversation switch",
  );
  await act(async () => delayed?.());
  check(!text().includes("Historik Samtale 1"), "Stale response");
  rows.push({ id: "b", name: "Andet" });
  localStorage.setItem("brevra.workspace.second", "b");
  await render("second");
  check(
    text().includes("Ingen samtaler i arbejdsområdet") &&
      !text().includes("Historik"),
    "Restored owned workspace",
  );
  const select = container.querySelector("select")!;
  await act(async () => {
    select.value = "a";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  check(text().includes("Historik Samtale 0"), "Workspace switch");
  await click("Forbundne konti");
  check(
    text().includes("one@example.test") && text().includes("Login påkrævet"),
    "Gmail accounts",
  );
  await click("Luk");
  await act(async () => control("Behandlet").click());
  await act(async () => {
    select.value = "b";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => finishUpdate?.());
  check(
    updateSignal?.aborted && !container.querySelector("fieldset"),
    "Old workspace update discarded",
  );
  check(
    !text().includes("Uddrag") && !text().includes("Historik"),
    "Workspace isolation",
  );
  await click("Forbundne konti");
  check(
    !text().includes("one@example.test") && text().includes("ingen konti"),
    "Account isolation",
  );
  await click("Luk");
  fail = true;
  await render("third");
  check(!!container.querySelector('[role="alert"]'), "Failure");
  fail = false;
  await click("Prøv igen");
  check(text().includes("Uddrag"), "Retry");
  let navigated = "";
  const accountPanel = async (id: string) => {
    await act(async () =>
      root.render(
        <ConnectedAccounts
          key={id}
          api={inboxApi("fixture", unauthorized)}
          userId="fourth"
          workspace="a"
          onImported={() => {}}
          navigate={(url) => {
            navigated = url;
          }}
        />,
      ),
    );
    await click("Forbundne konti");
  };
  await accountPanel("connect");
  await click("Forbind Gmail");
  check(
    action === "/api/workspaces/a/accounts/connect" &&
      navigated === "https://auth.unipile.com/fixture" &&
      text().includes("Forbinder…"),
    "Hosted Auth redirect",
  );
  history.replaceState(null, "", "/#gmail=pending");
  await render("fourth");
  check(
    container.querySelector("dialog")?.open &&
      text().includes("venter på bekræftelse"),
    "Early callback",
  );
  await click("Luk");
  connection = "connected";
  await click("Forbundne konti");
  check(
    text().includes("Gmail-kontoen er forbundet") &&
      text().includes("Synkroniserer"),
    "Verified import",
  );
  const inboxLoads = () =>
    calls.filter((path) => path.includes("/a/conversations?")).length;
  const before = inboxLoads();
  sync = "ready";
  await click("Luk");
  await click("Forbundne konti");
  check(
    text().includes("Forbundet · Klar") && inboxLoads() > before,
    "Refresh after import",
  );
  await accountPanel("reconnect");
  await click("Genopret forbindelse");
  check(
    action === "/api/workspaces/a/accounts/two/reconnect",
    "Reconnect existing account",
  );
  connection = "expired";
  history.replaceState(null, "", "/#gmail=pending");
  await render("fourth");
  check(text().includes("udløbet"), "Expired authorization");
  for (const [result, message] of [
    ["cancelled", "blev afbrudt"],
    ["duplicate", "allerede tilknyttet"],
  ]) {
    history.replaceState(null, "", "/#gmail=" + result);
    await render(result);
    check(text().includes(message), "Failed authorization " + result);
  }
  recovery = true;
  await accountPanel("recover");
  check(
    text().includes("new@example.test") &&
      text().includes("endnu ikke forbundet"),
    "Incomplete Gmail access",
  );
  await click("Færdiggør forbindelse");
  check(
    action === "/api/workspaces/a/accounts/connections/prior/retry",
    "Retry signed connection",
  );
  await accountPanel("return");
  added = true;
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  check(
    !text().includes("Færdiggør forbindelse") &&
      text().includes("new@example.test"),
    "Refresh accounts on return",
  );
  globalThis.fetch = async () => reply({}, 401);
  await inboxApi("fixture", unauthorized)
    .workspaces(signal)
    .catch(() => {});
  check(rejected === 2, "Expired auth");
  await act(async () => root.unmount());
}
run()
  .then(() => document.body.setAttribute("data-result", "passed"))
  .catch((error) => document.body.setAttribute("data-failure", String(error)));
