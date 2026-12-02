import OpenAI from "openai";
import type { z } from "zod";
import { config } from "@/lib/env";

let client: OpenAI | undefined;

function getClient(): OpenAI {
  const key = config.openaiKey();
  if (!key) throw new Error("OPENAI_API_KEY is required for AI extraction");
  const baseURL = config.openaiBaseUrl();
  client ??= new OpenAI({ apiKey: key, ...(baseURL ? { baseURL } : {}) });
  return client;
}

type StructuredArgs<T> = {
  schema: z.ZodType<T>;
  system: string;
  user: string;
  strong?: boolean;
  normalize?: (raw: Record<string, unknown>) => Record<string, unknown>;
};

export async function structuredExtract<T>(args: StructuredArgs<T>): Promise<T> {
  const completion = await getClient().chat.completions.create({
    model: args.strong ? config.strongModel() : config.model(),
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: args.system },
      { role: "user", content: args.user },
    ],
  });

  const content = completion.choices[0]?.message?.content ?? "{}";
  const raw = JSON.parse(content) as Record<string, unknown>;
  return args.schema.parse(args.normalize ? args.normalize(raw) : raw);
}
