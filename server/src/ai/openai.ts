import OpenAI from "openai";
import type { Response } from "openai/resources/responses/responses";
import type { ReplyContext } from "./context.js";
import { replyInstructions, type Preferences } from "./prompt.js";

export class GenerationError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function extractReply(response: Response) {
  const invalid = new GenerationError(502, "Invalid AI suggestion");
  if (
    response.status !== "completed" ||
    response.error ||
    response.incomplete_details ||
    !Array.isArray(response.output)
  )
    throw invalid;
  const items = response.output.filter((item) => item.type !== "reasoning");
  const message = items[0];
  if (
    items.length !== 1 ||
    message.type !== "message" ||
    message.role !== "assistant" ||
    message.status !== "completed" ||
    message.content.length !== 1
  )
    throw invalid;
  const content = message.content[0];
  if (content.type !== "output_text" || typeof content.text !== "string")
    throw invalid;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.text);
  } catch {
    throw invalid;
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Object.keys(parsed).length !== 1 ||
    !("text" in parsed) ||
    typeof parsed.text !== "string" ||
    !parsed.text.trim() ||
    parsed.text.length > 4000
  )
    throw invalid;
  return parsed.text.trim();
}

export function openAIReplies(
  env: NodeJS.ProcessEnv = process.env,
  transport?: typeof fetch,
  timeout = 20_000,
) {
  return async (
    context: ReplyContext,
    preferences: Preferences,
    signal?: AbortSignal,
  ) => {
    const apiKey = env.OPENAI_API_KEY?.trim();
    const model = env.OPENAI_MODEL?.trim();
    if (!apiKey || !model) throw new GenerationError(503, "AI unavailable");

    const client = new OpenAI({
      apiKey,
      timeout,
      maxRetries: 0,
      logLevel: "off",
      fetch: transport,
    });
    const start = Date.now();
    try {
      const response = await client.responses.create(
        {
          model,
          store: false,
          instructions: replyInstructions(context.channel, preferences),
          input: context.input,
          max_output_tokens: 1200,
          reasoning: { effort: "none" },
          text: {
            format: {
              type: "json_schema",
              name: "reply",
              strict: true,
              schema: {
                type: "object",
                properties: { text: { type: "string" } },
                required: ["text"],
                additionalProperties: false,
              },
            },
          },
        },
        { signal },
      );
      const { input_tokens, output_tokens } = response.usage ?? {};
      console.info("AI response", {
        latencyMs: Date.now() - start,
        inputTokens:
          typeof input_tokens === "number" ? input_tokens : undefined,
        outputTokens:
          typeof output_tokens === "number" ? output_tokens : undefined,
      });
      return extractReply(response);
    } catch (error) {
      if (error instanceof GenerationError) throw error;
      if (error instanceof OpenAI.APIConnectionTimeoutError)
        throw new GenerationError(504, "AI timeout");
      if (error instanceof OpenAI.APIError) {
        if (
          error.code === "insufficient_quota" ||
          error.status === 401 ||
          error.status === 403
        )
          throw new GenerationError(503, "AI unavailable");
        if (error.status === 429)
          throw new GenerationError(429, "AI rate limit");
      }
      throw new GenerationError(502, "AI generation failed");
    }
  };
}
