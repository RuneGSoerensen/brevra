import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { inboxApi, selectedWorkspace, type EditBuffer } from "./api";
import { usePages } from "./usePages";
import { LiveInbox } from "./LiveInbox";
import { ConnectedAccounts } from "./ConnectedAccounts";

export function WorkspaceInbox({
  userId,
  token,
  onUnauthorized,
}: {
  userId: string;
  token: string;
  onUnauthorized: () => void;
}) {
  const api = useMemo(
    () => inboxApi(token, onUnauthorized),
    [token, onUnauthorized],
  );
  const load = useCallback(
    (_: number, signal: AbortSignal) => api.workspaces(signal),
    [api],
  );
  const list = usePages(load, false);
  const storageKey = "brevra.workspace." + userId;
  const [revision, setRevision] = useState(0);
  const [replies] = useState(
    () => new Map<string, import("./useSending").ReplyState>(),
  );
  const [edits] = useState(() => new Map<string, EditBuffer>());
  const imported = useCallback(() => setRevision((value) => value + 1), []);
  const [preferred, setPreferred] = useState(() => {
    try {
      if (/^#(gmail|linkedin)=/.test(location.hash)) {
        const returning = sessionStorage.getItem(
          "brevra.connection.workspace." + userId,
        );
        if (returning) return returning;
      }
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const workspace = selectedWorkspace(list.rows, preferred);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function select(id: string) {
    setPreferred(id);
    try {
      localStorage.setItem(storageKey, id);
    } catch {
      /* Selection still works in memory. */
    }
  }
  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setCreating(true);
    setFailure("");
    try {
      const row = await api.create(name.trim(), controller.signal);
      if (!controller.signal.aborted) {
        select(row.id);
        list.refresh();
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setFailure(
          error instanceof Error
            ? error.message
            : "Kunne ikke oprette arbejdsområdet.",
        );
        list.refresh(); // Check whether the write succeeded before offering another attempt.
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setCreating(false);
      }
    }
  }

  if (list.loading)
    return (
      <p role="status" className="p-5">
        Henter arbejdsområder…
      </p>
    );
  if (list.error)
    return (
      <div className="p-5">
        <p role="alert">{list.error}</p>
        <button onClick={list.retry}>Prøv igen</button>
      </div>
    );
  if (!workspace)
    return (
      <form
        onSubmit={create}
        className="mx-auto mt-12 grid max-w-sm gap-4 rounded-xl border border-line bg-white p-6"
      >
        <h1 className="text-xl font-semibold">
          Opret dit første arbejdsområde
        </h1>
        <label>
          Navn på arbejdsområde
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-line p-2"
          />
        </label>
        {failure && <p role="alert">{failure}</p>}
        <button
          disabled={creating || !name.trim()}
          className="rounded-lg bg-primary p-2 text-white disabled:opacity-50"
        >
          {creating ? "Opretter…" : "Opret arbejdsområde"}
        </button>
      </form>
    );
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line bg-white px-4 py-1 text-sm">
        {list.rows.length > 1 ? (
          <label className="max-w-full">
            Arbejdsområde{" "}
            <select
              className="max-w-full"
              value={workspace.id}
              onChange={(e) => select(e.target.value)}
            >
              {list.rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="truncate">{workspace.name}</span>
        )}
        <ConnectedAccounts
          key={workspace.id}
          workspace={workspace.id}
          userId={userId}
          api={api}
          onImported={imported}
        />
      </div>
      <LiveInbox
        replies={replies}
        refreshInbox={imported}
        edits={edits}
        key={workspace.id}
        workspace={workspace.id}
        api={api}
        revision={revision}
      />
    </div>
  );
}
