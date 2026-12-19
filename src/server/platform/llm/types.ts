/**
 * Model provider contract (architecture 04). Business code depends on this interface only.
 * Public types: ModelProvider, ModelRequest, ModelResult, ModelStreamEvent, DataClass, Tier.
 */
import * as z from "zod/mini";

export const DATA_CLASSES = ["public", "personal", "sensitive", "secret"] as const;
export type DataClass = (typeof DATA_CLASSES)[number];

export const TIERS = ["guard", "light", "standard", "deep"] as const;
export type Tier = (typeof TIERS)[number];

export const toolCallSchema = z.object({
  id: z.string().check(z.minLength(1)),
  name: z.string().check(z.minLength(1)),
  arguments: z.record(z.string(), z.unknown()),
});
export type ToolCall = z.infer<typeof toolCallSchema>;

export type ChatMessage =
  | { role: "system" | "user" | "assistant"; content: string }
  | { role: "tool"; toolCallId: string; content: string };

export type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ModelRequest = {
  tier: Tier;
  /** The most sensitive class in the prompt. "secret" is rejected by every provider. */
  dataClass: DataClass;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  maxOutputTokens: number;
  signal?: AbortSignal;
};

export type TokenUsage = { inputTokens: number; outputTokens: number };

export type ModelResult = {
  text: string;
  toolCalls: ToolCall[];
  usage: TokenUsage;
  finishReason: "stop" | "tool_calls" | "length";
};

export type ModelStreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool_call"; call: ToolCall }
  | { type: "done"; usage: TokenUsage; finishReason: ModelResult["finishReason"] };

export type ModelProvider = {
  readonly id: string;
  generate(request: ModelRequest): Promise<ModelResult>;
  stream(request: ModelRequest): AsyncIterable<ModelStreamEvent>;
};
