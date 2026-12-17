import { useCallback, useEffect, useRef, useState } from "react";
import { ReplyComposer } from "../conversation/ReplyComposer";
import {
  useSending,
  uncertain,
  type Sending,
  type ReplyState,
} from "./useSending";
import { Sidebar } from "../../components/layout/Sidebar";
import { MobileInboxHeader } from "../../components/layout/MobileInboxHeader";
import { MobileNavigation } from "../../components/layout/MobileNavigation";
import type {
  InboxScope,
  WorkspaceView,
} from "../../components/layout/navigation";
import { DesignIcon } from "../../components/ui/DesignIcon";
import { InboxFilters } from "../inbox/InboxFilters";
import {
  channelLabels,
  formatTimestamp,
  type InboxFilter,
} from "../inbox/inboxUtils";
import {
  displaySummary,
  type ConversationUpdate,
  type InboxApi,
  type EditBuffer,
  type Summary,
} from "./api";
import { usePages } from "./usePages";
import { LiveAssistant } from "./LiveAssistant";

type Context = { workspace: string; api: InboxApi; revision: number };
const action =
  "my-2 rounded-lg bg-mint-soft px-3 py-2 text-sm font-semibold text-primary";
const statuses = {
  received: "Modtaget",
  pending: "Afventer bekræftelse",
  sent: "Sendt",
  failed: "Afsendelse mislykkedes",
};

function PageControls({
  page,
  label,
}: {
  page: Pick<
    ReturnType<typeof usePages>,
    "loading" | "error" | "more" | "moreRows" | "retry"
  >;
  label: string;
}) {
  if (page.loading)
    return (
      <p role="status" className="p-2 text-sm">
        Henter {label}…
      </p>
    );
  if (page.error)
    return (
      <div>
        <p role="alert">{page.error}</p>
        <button className={action} onClick={page.retry}>
          Prøv igen
        </button>
      </div>
    );
  return (
    page.more && (
      <button className={action} onClick={page.moreRows}>
        Hent flere {label}
      </button>
    )
  );
}

function Thread({
  api,
  workspace,
  revision,
  sending,
  summary,
  saving,
  error,
  save,
  showAssistant,
}: Context & {
  showAssistant: () => void;
  sending: Sending;
  summary: Summary;
  saving: boolean;
  error?: string;
  save: (patch: ConversationUpdate) => void;
}) {
  const id = summary.id;
  const detail = usePages(
    useCallback(
      async (_: number, signal: AbortSignal) => [
        await api.detail(workspace, id, signal),
      ],
      [api, workspace, id],
    ),
    false,
  );
  const history = usePages(
    useCallback(
      (offset: number, signal: AbortSignal) =>
        api.messages(workspace, id, offset, signal),
      [api, workspace, id],
    ),
    true,
    revision,
  );
  const scroll = useRef<HTMLDivElement>(null);
  const latest = history.rows[0]?.id;
  useEffect(() => {
    const el = scroll.current;
    if (el && latest) el.scrollTop = el.scrollHeight;
  }, [latest, detail.rows]);
  const fetched = detail.rows[0];
  if (!fetched) return <PageControls page={detail} label="samtale" />;
  const row = fetched.updatedAt > summary.updatedAt ? fetched : summary;
  const { name, subject } = displaySummary(row);
  return (
    <>
      <header className="border-b border-line p-5">
        <h2 className="text-xl font-semibold">{name}</h2>
        <p>{subject}</p>
        <small>{channelLabels[row.channel]}</small>
        <fieldset
          disabled={saving}
          className="mt-2 flex flex-wrap gap-2 text-xs"
        >
          <legend className="sr-only">Samtalens egenskaber</legend>
          {(
            [
              ["Ulæst", row.isUnread, { isUnread: !row.isUnread }],
              ["Prioriteret", row.isPriority, { isPriority: !row.isPriority }],
              ["Kræver svar", row.needsReply, { needsReply: !row.needsReply }],
              [
                "Behandlet",
                row.status === "resolved",
                { status: row.status === "resolved" ? "open" : "resolved" },
              ],
            ] as const
          ).map(([label, active, patch]) => (
            <button
              type="button"
              key={label}
              aria-pressed={active}
              onClick={() => save(patch)}
              className="rounded-lg border border-line px-2 py-2 aria-pressed:bg-mint-soft disabled:opacity-50"
            >
              {label}
              {active ? " ✓" : ""}
            </button>
          ))}
        </fieldset>
        {saving && <small role="status">Gemmer…</small>}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </header>
      <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto p-4">
        <PageControls page={history} label="beskeder" />
        {[...history.rows].reverse().map((m) => (
          <article
            key={m.id}
            className={`mb-3 w-fit max-w-[90%] rounded-xl p-3 ${m.direction === "outgoing" ? "ml-auto bg-mint-soft" : "bg-panel"}`}
          >
            <p className="text-xs font-semibold">
              {m.direction === "outgoing" ? "Dig" : name}
            </p>
            <p className="whitespace-pre-wrap break-words">{m.body}</p>
            <small>
              {m.uncertain
                ? uncertain
                : m.status === "failed"
                  ? "Afsendelse mislykkedes. Anmodningen blev afvist."
                  : statuses[m.status]}{" "}
              · {m.sentAt ? "" : "Oprettet "}
              {new Date(m.sentAt ?? m.createdAt).toLocaleString("da-DK")}
            </small>
            {m.status === "failed" &&
              m.sendRequestId &&
              !!m.attempt &&
              row.canSend && (
                <button
                  className={action}
                  disabled={sending.busy}
                  onClick={() =>
                    sending.submit({
                      sendRequestId: m.sendRequestId!,
                      retryAttempt: m.attempt!,
                    })
                  }
                >
                  Prøv igen
                </button>
              )}
          </article>
        ))}
        {!history.rows.length && !history.loading && !history.error && (
          <p>Ingen beskeder endnu.</p>
        )}
      </div>
      <footer className="max-h-[42%] shrink-0 overflow-auto border-t border-line px-3 py-2 text-sm text-muted">
        <button
          type="button"
          className="mb-2 block min-h-11 w-full rounded-xl bg-primary font-semibold text-white xl:hidden"
          onClick={showAssistant}
        >
          Åbn AI-assistent
        </button>
        {sending.notice && <p role="status">{sending.notice}</p>}
        {row.canSend ? (
          <ReplyComposer
            draft={sending.text}
            disabled={sending.busy}
            onChange={sending.change}
            onSend={sending.manual}
          />
        ) : row.needsSendPermission ? (
          "Vælg Tillad afsendelse under Indstillinger > Forbundne konti."
        ) : (
          "Afsendelse er ikke tilgængelig."
        )}
      </footer>
    </>
  );
}

type InboxContext = Context & {
  onSettings: () => void;
  logoutControl: React.ReactNode;
  edits: Map<string, EditBuffer>;
  replies: Map<string, ReplyState>;
  refreshInbox: () => void;
};
export function LiveInbox(props: InboxContext) {
  const [scope, setScope] = useState<InboxScope>("inbox");
  const channel = scope === "email" || scope === "linkedin" ? scope : undefined;
  // Each channel has independent pagination and pending requests.
  return (
    <InboxView
      key={channel ?? "all"}
      {...props}
      channel={channel}
      scope={scope}
      setScope={setScope}
    />
  );
}

function InboxView({
  onSettings,
  logoutControl,
  replies,
  refreshInbox,
  edits,
  workspace,
  api,
  revision,
  channel,
  scope,
  setScope,
}: InboxContext & {
  channel?: Summary["channel"];
  scope: InboxScope;
  setScope: (scope: InboxScope) => void;
}) {
  const list = usePages(
    useCallback(
      (offset: number, signal: AbortSignal) =>
        api.conversations(workspace, offset, signal, channel),
      [api, workspace, channel],
    ),
    true,
    revision,
  );
  const [chosen, choose] = useState<string>();
  const [view, setView] = useState<WorkspaceView>("inbox");
  const [query, search] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const selected = list.rows.find((row) => row.id === chosen) ?? list.rows[0];
  const sending = useSending(
    api,
    workspace,
    selected?.id,
    replies,
    refreshInbox,
  );
  const pending = useRef<AbortController | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ id: string; message: string }>();
  useEffect(() => () => pending.current?.abort(), []);
  async function save(patch: ConversationUpdate) {
    if (!selected || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setFailure(undefined);
    try {
      const updated = await api.updateConversation(
        workspace,
        selected.id,
        patch,
        controller.signal,
      );
      if (!controller.signal.aborted) list.replaceRow(updated);
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure({
          id: selected.id,
          message:
            error instanceof Error
              ? error.message
              : "Kunne ikke gemme ændringen.",
        });
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setSaving(false);
      }
    }
  }
  const visible = list.rows.filter((row) => {
    if ((scope === "needs-reply" || filter === "unanswered") && !row.needsReply)
      return false;
    if (filter === "priority" && !row.isPriority) return false;
    if (scope === "processed" && row.status !== "resolved") return false;
    const { name, subject, preview } = displaySummary(row);
    return [name, subject, preview, channelLabels[row.channel]]
      .join(" ")
      .toLocaleLowerCase("da")
      .includes(query.trim().toLocaleLowerCase("da"));
  });
  return (
    <main className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[minmax(300px,38%)_1fr] xl:grid-cols-[190px_minmax(260px,336fr)_minmax(320px,514fr)_minmax(240px,400fr)]">
      <Sidebar
        onSettings={onSettings}
        logoutControl={logoutControl}
        scope={scope}
        onScopeChange={(s) => {
          setScope(s);
          setFilter("all");
        }}
        needsReplyCount={list.rows.filter((r) => r.needsReply).length}
      />
      <section
        className={`${view === "inbox" ? "flex" : "hidden"} min-h-0 min-w-0 flex-col border-r border-line bg-white md:flex`}
      >
        <MobileInboxHeader onSettings={onSettings} />
        <header className="border-b border-line p-4">
          <h1 className="text-2xl font-semibold">Smart indbakke</h1>
          <div
            role="group"
            aria-label="Kanal"
            className="mt-2 flex gap-1 xl:hidden"
          >
            {(["inbox", "email", "linkedin"] as const).map((id) => (
              <button
                type="button"
                key={id}
                aria-pressed={scope === id}
                onClick={() => {
                  setScope(id);
                  setFilter("all");
                }}
                className="min-h-10 rounded-lg px-2 text-sm aria-pressed:bg-mint-soft aria-pressed:font-semibold"
              >
                {id === "inbox" ? "Alle kanaler" : channelLabels[id]}
              </button>
            ))}
          </div>
          <input
            aria-label="Søg i indlæste samtaler"
            placeholder="Søg i indlæste samtaler"
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            className="mt-3 w-full rounded-xl border border-line bg-panel p-2 text-sm"
          />
          <InboxFilters value={filter} onChange={setFilter} />
        </header>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {visible.map((row) => {
            const { name, subject, preview, activity } = displaySummary(row);
            return (
              <button
                key={row.id}
                aria-pressed={selected?.id === row.id}
                onClick={() => {
                  choose(row.id);
                  setView("conversation");
                }}
                className="block w-full rounded-xl border border-line p-3 text-left text-sm aria-pressed:border-selected-border aria-pressed:bg-selected"
              >
                <span className="flex items-center gap-2">
                  <DesignIcon name={row.channel} />
                  <strong className="min-w-0 flex-1 truncate">{name}</strong>
                  {activity && (
                    <small>
                      {formatTimestamp(activity, new Date().toISOString())}
                    </small>
                  )}
                </span>
                <span className="block truncate font-semibold">{subject}</span>
                <span className="block truncate text-muted">{preview}</span>
                <small>
                  {[
                    channelLabels[row.channel],
                    row.status === "resolved" ? "Behandlet" : "Åben",
                    row.isUnread && "Ulæst",
                    row.isPriority && "Prioriteret",
                    row.needsReply && "Kræver svar",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </button>
            );
          })}
          {!visible.length && !list.loading && !list.error && (
            <p>
              {list.rows.length
                ? "Ingen match blandt indlæste samtaler."
                : channel
                  ? "Ingen samtaler på denne kanal endnu."
                  : "Ingen samtaler i arbejdsområdet endnu."}
            </p>
          )}
          <PageControls page={list} label="samtaler" />
        </div>
        <MobileNavigation
          view={view}
          onViewChange={setView}
          onSettings={onSettings}
        />
      </section>
      <section
        className={`${view === "conversation" ? "flex" : "hidden"} ${view !== "assistant" ? "md:flex" : ""} min-h-0 min-w-0 flex-col bg-white xl:flex`}
      >
        <button
          className="p-2 text-left text-sm text-primary md:hidden"
          onClick={() => setView("inbox")}
        >
          ‹ Tilbage til indbakken
        </button>
        {selected ? (
          <Thread
            key={selected.id}
            revision={revision}
            workspace={workspace}
            api={api}
            sending={sending}
            summary={selected}
            saving={saving}
            save={save}
            showAssistant={() => setView("assistant")}
            error={failure?.id === selected.id ? failure.message : undefined}
          />
        ) : (
          <p className="p-5">Vælg en samtale.</p>
        )}
      </section>
      <LiveAssistant
        sending={sending}
        edits={edits}
        refresh={list.refreshCount}
        key={workspace + ":" + selected?.id}
        api={api}
        workspace={workspace}
        conversation={selected}
        active={view === "assistant"}
        onBack={() => setView(selected ? "conversation" : "inbox")}
      />
    </main>
  );
}
