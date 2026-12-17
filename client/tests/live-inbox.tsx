import React, { act } from "react";
import "../src/index.css";
import { createRoot } from "react-dom/client";
import { WorkspaceInbox } from "../src/features/live/WorkspaceInbox";
import { inboxApi } from "../src/features/live/api";
import { ConnectedAccounts } from "../src/features/live/ConnectedAccounts";

async function run() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  container.style.height = "100dvh";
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
  let aiStatus = 200;
  let saved: import("../src/features/live/api").ReplySuggestion | null = null;
  let allowReplace = false;
  window.confirm = () => allowReplace;
  let aiSignal: AbortSignal | undefined;
  let finishAi: (() => void) | undefined;
  const requests: string[] = [];
  let enabled = false;
  let finishSend: (() => void) | undefined;
  const sent: string[] = [];
  let sendResult: { status: string; uncertain?: boolean } = { status: "sent" };
  const summary = (id: string) => ({
    id,
    canSend: enabled,
    contactDisplayName: null,
    subject: id,
    channel: id === "Privat" ? "linkedin" : "email",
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
        return reply({
          status: connection,
          provider: action.includes("/linkedin/") ? "linkedin" : "google",
        });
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
          sendingEnabled: true,
          canSend: false,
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
        {
          id: "li",
          displayName: "Ida Test",
          provider: "linkedin",
          status: "active",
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
      if (path.includes("channel=linkedin")) return reply([summary("Privat")]);
      if (path.includes("channel=email")) return reply([summary("Mail")]);
      return reply(
        path.endsWith("offset=0")
          ? Array.from({ length: 25 }, (_, i) => summary("Samtale " + i))
          : [summary("Sidste samtale")],
      );
    }
    const id = decodeURIComponent(path.split("/")[5]);
    if (path.endsWith("/send")) {
      sent.push(String(init?.body));
      await new Promise<void>((resolve) => {
        finishSend = resolve;
      });
      if (JSON.parse(sent.at(-1)!).draftId) saved = null;
      return reply(sendResult);
    }
    if (path.endsWith("/ai/draft"))
      return reply(saved?.conversationId === id ? saved : null);
    if (path.includes("/ai/drafts/")) {
      const body = JSON.parse(String(init?.body));
      if (
        !saved ||
        saved.id !== path.split("/")[8] ||
        body.version !== saved.version
      )
        return reply({}, 409);
      if (aiStatus !== 200) return reply({}, aiStatus);
      if (path.endsWith("/discard")) saved = null;
      else
        saved = {
          ...saved,
          version: saved.version + 1,
          status: body.text ? "available" : "approved",
          text: body.text ?? saved.text,
          editedAt: body.text ? "today" : saved.editedAt,
        };
      return reply(saved);
    }
    if (path.endsWith("/ai/generate")) {
      check(init?.method === "POST", "AI method");
      requests.push(String(init.body));
      aiSignal = init.signal ?? undefined;
      const number = requests.length;
      await new Promise<void>((resolve) => {
        finishAi = resolve;
      });
      if (aiStatus === 200 && !init.signal?.aborted)
        saved = {
          id: "draft" + number,
          version: 1,
          status: "available",
          outdated: false,
          editedAt: null,
          approvedAt: null,
          ...JSON.parse(String(init.body)),
          conversationId: id,
          basedOnMessageId: "basis",
          generatedAt: "2026-01-02T10:00:00Z",
          text: "<em>Forslag " + number + "</em>",
        };
      return reply(saved, aiStatus);
    }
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
        ...(enabled && sendResult.status === "failed"
          ? [
              {
                id: "failed",
                direction: "outgoing",
                status: "failed",
                body: "igen",
                sendRequestId: JSON.parse(sent.at(-1)!).sendRequestId,
                attempt: 1,
                createdAt: "2026-01-01T10:00:00Z",
              },
            ]
          : []),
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
          logoutControl={<button type="button">Log ud</button>}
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
  const mobile = location.pathname === "/mobile";
  const openSettings = async () => {
    const trigger = Array.from(container.querySelectorAll("button")).find(
      (button) =>
        button.textContent === "Indstillinger" && button.getClientRects().length,
    );
    check(trigger, "Visible settings button");
    await act(async () => trigger!.click());
    check(
      container.querySelector("dialog")?.open &&
        container.querySelector("dialog h3")?.textContent === "Forbundne konti",
      "Settings shows connected accounts",
    );
  };
  await openSettings();
  const logoutButtons = Array.from(container.querySelectorAll("button")).filter(
    (button) =>
      button.textContent === "Log ud" && button.getClientRects().length,
  );
  check(
    logoutButtons.length === 1 &&
      Boolean(logoutButtons[0].closest("aside")) === !mobile,
    "Logout is visible once and in the desktop sidebar",
  );
  await click("Luk");
  const assistant = () =>
    container.querySelector<HTMLElement>('aside[aria-label="AI-assistent"]')!;
  const visible = (el: HTMLElement) => el.getClientRects().length > 0;
  check(mobile === innerWidth < 768, "Viewport " + innerWidth);
  check(visible(assistant()) === !mobile, "Responsive assistant");
  await click("Samtale 0");
  if (mobile) await click("Åbn AI-assistent");
  check(
    visible(assistant()) && text().includes("OpenAI"),
    "Accessible disclosure",
  );
  await click("Tilpas svar");
  await click("Venlig");
  await click("Kort");
  check(!requests.length, "Generation requires explicit action");
  const generate =
    assistant().querySelector<HTMLButtonElement>("button.bg-primary")!;
  generate.scrollIntoView();
  const rect = generate.getBoundingClientRect();
  check(
    rect.width > 0 &&
      rect.left >= 0 &&
      rect.right <= innerWidth &&
      rect.bottom <= innerHeight,
    "Generation control in viewport",
  );
  await click("Generer svar");
  await act(async () => generate.click());
  check(
    requests.length === 1 &&
      requests[0] === '{"tone":"friendly","length":"short"}' &&
      calls.at(-1) ===
        "/api/workspaces/a/conversations/Samtale%200/ai/generate" &&
      generate.disabled &&
      text().includes("Genererer svar") &&
      control("Venlig").matches(":disabled"),
    "Loading and duplicate protection",
  );
  await act(async () => finishAi?.());
  check(
    text().includes("<em>Forslag 1</em>") &&
      !assistant().querySelector("em") &&
      text().includes("Venlig · Kort"),
    "Plain text suggestion",
  );
  await click("Tilpas svar");
  await click("Afslappet");
  await click("Uddybende");
  check(
    text().includes("Ikke anvendt") && text().includes("Venlig · Kort"),
    "Applied settings",
  );
  aiStatus = 503;
  await click("Generer igen");
  await act(async () => finishAi?.());
  check(
    text().includes("ikke tilgængelig i øjeblikket") &&
      text().includes("Forslag 1"),
    "Failed regeneration preserves suggestion",
  );
  aiStatus = 200;
  await click("Prøv igen");
  await act(async () => finishAi?.());
  check(
    requests[2] ===
      '{"tone":"casual","length":"detailed","draftId":"draft1","version":1}' &&
      text().includes("Forslag 3"),
    "Retry with new settings",
  );
  await click("Generer igen");
  if (mobile) {
    await act(async () => assistant().querySelector("button")!.click());
    check(!visible(assistant()), "Back to conversation");
    await click("Tilbage til indbakken");
  }
  await click("Samtale 2");
  await act(async () => finishAi?.());
  check(
    aiSignal?.aborted &&
      !text().includes("<em>Forslag") &&
      !JSON.stringify(localStorage).includes("Forslag"),
    "Discard late reply after conversation switch",
  );
  await click("Samtale 0");
  check(text().includes("Forslag 3"), "Restore persisted draft");
  if (mobile) await click("Åbn AI-assistent");
  await click("Rediger svar");
  const editor = () => container.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(editor(), "Min tekst");
    editor().dispatchEvent(new Event("input", { bubbles: true }));
  });
  check(text().includes("Ændringer ikke gemt"), "Unsaved edit");
  await click("Generer igen");
  check(requests.length === 4, "Cancel replacement");
  await click("Samtale 2");
  check(!editor(), "Isolated editor");
  await click("Samtale 0");
  check(editor().value === "Min tekst", "Recover local edit");
  aiStatus = 503;
  await click("Gem ændringer");
  check(
    editor().value === "Min tekst" &&
      assistant().querySelector('[role="alert"]'),
    "Failed save",
  );
  aiStatus = 409;
  await click("Gem ændringer");
  aiStatus = 200;
  function updateSaved() {
    if (saved) saved = { ...saved, version: 2, text: "Ny version" };
  }
  updateSaved();
  await click("Hent seneste version");
  check(
    editor().value === "Min tekst" && text().includes("Ny version"),
    "Conflict comparison",
  );
  await click("Brug min tekst");
  await click("Gem ændringer");
  await click("Godkend svar");
  check(text().includes("godkendt, men er endnu ikke sendt"), "Approval");
  await render("remount");
  check(
    text().includes("Min tekst") && text().includes("godkendt, men"),
    "Restore after remount",
  );
  function markOutdated() {
    if (saved) saved = { ...saved, outdated: true };
  }
  markOutdated();
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  check(
    text().includes("muligvis forældet") && !text().includes("godkendt, men"),
    "Freshness refresh",
  );
  allowReplace = true;
  await click("Kassér udkast");
  check(
    !text().includes("Min tekst") && text().includes("Generer svar"),
    "Discard",
  );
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
  const linkedInFilter = Array.from(
    container.querySelectorAll<HTMLButtonElement>("aside nav button"),
  ).find((button) => button.textContent?.trim() === "LinkedIn");
  check(linkedInFilter, "Missing LinkedIn channel");
  await act(async () => linkedInFilter!.click());
  check(
    calls.includes(
      "/api/workspaces/a/conversations?limit=25&offset=0&channel=linkedin",
    ) &&
      text().includes("Historik Privat") &&
      text().includes("Direkte besked") &&
      !text().includes("Sidste samtale"),
    "LinkedIn filter starts from page one and switches the thread",
  );
  const mobileChannel = container.querySelector<HTMLButtonElement>(
    '[aria-label="Kanal"] button:nth-child(2)',
  );
  await act(async () => mobileChannel!.click());
  check(
    text().includes("Historik Mail") && !text().includes("Historik Privat"),
    "Mobile email filter",
  );
  enabled = true;
  rows.push({ id: "b", name: "Andet" });
  localStorage.setItem("brevra.workspace.second", "b");
  await render("second");
  check(
    text().includes("Ingen samtaler i arbejdsområdet") &&
      !text().includes("Historik"),
    "Restored owned workspace",
  );
  await openSettings();
  const select = () => container.querySelector("dialog select")!;
  await act(async () => {
    select().value = "a";
    select().dispatchEvent(new Event("change", { bubbles: true }));
  });
  check(text().includes("Historik Samtale 0"), "Workspace switch");
  await click("Samtale 0");
  const composer = () =>
    container.querySelector<HTMLTextAreaElement>("#manual-reply")!;
  const typeReply = async (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(composer(), value);
      composer().dispatchEvent(new Event("input", { bubbles: true }));
    });
  await typeReply("manuel");
  await click("Samtale 2");
  check(!composer().value, "Separate manual buffers");
  await click("Samtale 0");
  check(
    composer().value === "manuel" && visible(composer()),
    "Restore composer",
  );
  const sendButton = () =>
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="Send svar"]',
    )!;
  await act(async () => {
    sendButton().click();
    sendButton().click();
  });
  check(
    sent.length === 1 &&
      JSON.parse(sent[0]).text === "manuel" &&
      text().includes("Sender…") &&
      sendButton().disabled,
    "Single manual request",
  );
  await act(async () => finishSend?.());
  check(!composer().value && text().includes("Sendt"), "Confirmed manual");
  for (const result of [
    { status: "pending" },
    { status: "failed" },
    { status: "pending", uncertain: true },
  ]) {
    sendResult = result;
    await typeReply("igen");
    await act(async () => sendButton().click());
    await act(async () => finishSend?.());
    check(
      text().includes(
        result.uncertain
          ? "kunne ikke bekræftes"
          : result.status === "failed"
            ? "Afsendelse mislykkedes"
            : "Afventer bekræftelse",
      ),
      "Dispatch outcome",
    );
    if (result.status === "failed") {
      const failed = JSON.parse(sent.at(-1)!);
      await click("Prøv igen");
      const retry = JSON.parse(sent.at(-1)!);
      check(
        retry.sendRequestId === failed.sendRequestId &&
          retry.retryAttempt === 1 &&
          !retry.text,
        "Explicit immutable retry",
      );
      sendResult = { status: "sent" };
      await act(async () => finishSend?.());
    }
  }
  sendResult = { status: "sent" };
  await click("Åbn AI-assistent");
  await click("Generer svar");
  await act(async () => finishAi?.());
  await click("Godkend svar");
  check(sent.length === 5, "Approval must not dispatch");
  await click("Send godkendt svar");
  const approved = JSON.parse(sent.at(-1)!);
  check(
    approved.draftId && approved.version && !approved.text,
    "Only persisted approval",
  );
  await act(async () => finishSend?.());
  check(!text().includes("Send godkendt svar"), "Retired draft");
  await typeReply("private");

  if (mobile) await click("Tilbage til indbakken");
  await openSettings();
  check(
    text().includes("one@example.test") && text().includes("Login påkrævet"),
    "Gmail accounts",
  );
  check(text().includes("Tillad afsendelse"), "Gmail upgrade");
  await click("Luk");
  await act(async () => control("Behandlet").click());
  await click("Generer svar");
  await openSettings();
  await act(async () => {
    select().value = "b";
    select().dispatchEvent(new Event("change", { bubbles: true }));
  });
  check(!composer(), "Workspace isolation");
  await act(async () => finishUpdate?.());
  await act(async () => finishAi?.());
  check(
    aiSignal?.aborted && !text().includes("<em>Forslag"),
    "Discard old workspace reply",
  );
  check(
    updateSignal?.aborted && !container.querySelector("fieldset"),
    "Old workspace update discarded",
  );
  check(
    !text().includes("Uddrag") && !text().includes("Historik"),
    "Workspace isolation",
  );
  await openSettings();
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
  await click("Generer svar");
  await render("replacement");
  await act(async () => finishAi?.());
  check(
    aiSignal?.aborted && !text().includes("<em>Forslag"),
    "Discard prior session reply",
  );
  let navigated = "";
  const accountPanel = async (id: string) => {
    const settings = React.createRef<{ open: () => void }>();
    await act(async () =>
      root.render(
        <ConnectedAccounts
          settingsRef={settings}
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
    await act(async () => settings.current!.open());
  };
  await accountPanel("connect");
  check(text().includes("LinkedIn · Ida Test"), "LinkedIn account label");
  await click("Forbind LinkedIn");
  check(
    action === "/api/workspaces/a/accounts/linkedin/connect",
    "Classic Hosted Auth",
  );
  connection = "connected";
  history.replaceState(null, "", "/#linkedin=pending");
  await render("fourth");
  check(
    container.querySelector("dialog")?.open &&
      text().includes("LinkedIn-kontoen er forbundet"),
    "LinkedIn return",
  );
  connection = "pending";
  await accountPanel("gmail");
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
  await openSettings();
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
  await openSettings();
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
