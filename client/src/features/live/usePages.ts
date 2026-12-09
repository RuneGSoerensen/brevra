import { useEffect, useState } from "react";
import { pageSize } from "./api";

// Each mounted caller owns one workspace/conversation. Keep previous pages during retries.
export function usePages<T extends { id: string }>(
  load: (offset: number, signal: AbortSignal) => Promise<T[]>,
  paged = true,
) {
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
  return {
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
