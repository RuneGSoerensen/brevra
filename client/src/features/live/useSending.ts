import { useState } from "react";
import { SendRejected, type InboxApi, type SendInput } from "./api";

export type ReplyState = {
  text: string;
  requestId?: string;
  busy?: boolean;
  notice?: string;
};
export const uncertain =
  "Afsendelsen kunne ikke bekræftes. Kontrollér samtalen, før du forsøger igen.";
export function useSending(
  api: InboxApi,
  workspace: string,
  id: string | undefined,
  replies: Map<string, ReplyState>,
  refresh: () => void,
) {
  const [, render] = useState(0);
  const key = workspace + ":" + id;
  const state = replies.get(key) ?? { text: "" };
  function update(value: ReplyState) {
    replies.set(key, value);
    render((n) => n + 1);
  }
  function change(text: string) {
    if (state.busy) return;
    if (
      state.requestId &&
      state.notice === uncertain &&
      !window.confirm("Kontrollér først samtalen. Vil du oprette en ny besked?")
    )
      return;
    update({ text });
  }
  async function submit(input: SendInput) {
    if (!id || replies.get(key)?.busy) return;
    const manual = "text" in input;
    const pending = {
      ...state,
      busy: true,
      notice: "Sender…",
      requestId: manual ? input.sendRequestId : state.requestId,
    };
    update(pending);
    try {
      const result = await api.send(
        workspace,
        id,
        input,
        AbortSignal.timeout(60000),
      );
      if (!["sent", "pending", "failed"].includes(result.status))
        throw Error(uncertain);
      update({
        ...pending,
        busy: false,
        ...(manual && { text: "", requestId: undefined }),
        notice:
          result.status === "sent"
            ? "Sendt"
            : result.status === "failed"
              ? "Afsendelse mislykkedes. Se beskeden i samtalen."
              : result.uncertain
                ? uncertain
                : "Afventer bekræftelse",
      });
    } catch (e) {
      update({
        ...pending,
        busy: false,
        notice: e instanceof SendRejected ? e.message : uncertain,
      });
    } finally {
      refresh();
    }
  }
  return {
    ...state,
    change,
    submit,
    manual: () =>
      submit({
        text: state.text,
        sendRequestId: state.requestId ?? crypto.randomUUID(),
      }),
  };
}
export type Sending = ReturnType<typeof useSending>;
