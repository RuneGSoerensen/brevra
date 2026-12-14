import { useEffect, useRef, useState } from "react";
import { pageSize } from "./api";

// Each mounted caller owns one workspace/conversation. Keep previous pages during retries.
export function usePages<T extends { id: string }>(
  load: (offset: number, signal: AbortSignal) => Promise<T[]>,
  paged = true,
  revision = 0,
) {
  const refreshed = useRef(revision);
  const [refreshCount, setRefreshCount] = useState(0);
  const [request, setRequest] = useState({ offset: 0 });
  const [state, setState] = useState<{
    rows: T[];
    completed?: typeof request;
    more: boolean;
    error?: string;
    next: number;
  }>({
    rows: [],
    more: false,
    next: 0,
  });
  useEffect(() => {
    const controller = new AbortController();
    load(request.offset, controller.signal)
      .then((batch) => {
        if (controller.signal.aborted) return;
        setState((previous) => {
          const rows = new Map(
            (request.offset ? previous.rows : []).map((row) => [row.id, row]),
          );
          for (const row of batch) rows.set(row.id, row);
          return {
            rows: [...rows.values()],
            completed: request,
            next: request.offset + batch.length,
            more: paged && batch.length === pageSize,
          };
        });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted)
          setState((previous) => ({
            ...previous,
            completed: request,
            error: error.message,
          }));
      });
    return () => controller.abort();
  }, [load, request, paged]);
  useEffect(() => {
    if (!paged || state.completed !== request) return;
    const controller = new AbortController();
    let running = false;
    async function refreshVisiblePages() {
      if (document.hidden || running) return;
      running = true;
      try {
        const rows = new Map<string, T>();
        let offset = 0;
        let more = false;
        do {
          const batch = await load(offset, controller.signal);
          if (controller.signal.aborted) return;
          for (const row of batch) rows.set(row.id, row);
          offset += batch.length;
          more = batch.length === pageSize;
        } while (more && offset < state.next);
        setRefreshCount((count) => count + 1);
        setState((previous) => ({
          ...previous,
          rows: [...rows.values()],
          next: offset,
          more,
        }));
      } catch {
        /* Keep the last successful page until connectivity returns. */
      } finally {
        running = false;
      }
    }
    if (refreshed.current !== revision) {
      refreshed.current = revision;
      void refreshVisiblePages();
    }
    const timer = window.setInterval(refreshVisiblePages, 60000);
    document.addEventListener("visibilitychange", refreshVisiblePages);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisiblePages);
    };
  }, [paged, load, request, state.completed, state.next, revision]);
  return {
    refreshCount,
    rows: state.rows,
    replaceRow: (updated: T) =>
      setState((previous) => ({
        ...previous,
        rows: previous.rows.map((row) =>
          row.id === updated.id ? updated : row,
        ),
      })),
    loading: state.completed !== request,
    more: state.more,
    error: state.completed === request ? state.error : undefined,
    retry: () => setRequest({ ...request }),
    moreRows: () => setRequest({ offset: state.next }),
    refresh: () => setRequest({ offset: 0 }),
  };
}
