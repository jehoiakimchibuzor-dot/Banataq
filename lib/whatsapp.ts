import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/env";

export function verifyMetaSignature(
  rawBody: string,
  signatureHeader?: string | null,
): boolean {
  if (!signatureHeader) return false;

  const expected = `sha256=${createHmac("sha256", config.metaAppSecret())
    .update(rawBody)
    .digest("hex")}`;

  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  return a.length === b.length && timingSafeEqual(a, b);
}

type TemplateComponent = {
  type: "body";
  parameters: Array<{ type: "text"; text: string }>;
};

async function postMessage(payload: Record<string, unknown>) {
  const url = `https://graph.facebook.com/${config.metaApiVersion()}/${config.whatsappPhoneId()}/messages`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.whatsappToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      ...payload,
    }),
  });

  const json = (await response.json()) as {
    messages?: Array<{ id: string }>;
    error?: unknown;
  };

  if (!response.ok) {
    throw new Error(`WhatsApp send failed: ${JSON.stringify(json.error ?? json)}`);
  }

  return json.messages?.[0]?.id;
}

export function sendWhatsAppTemplate(args: {
  to: string;
  templateName: string;
  language?: string;
  components: TemplateComponent[];
}): Promise<string | undefined> {
  return postMessage({
    to: args.to,
    type: "template",
    template: {
      name: args.templateName,
      language: { code: args.language ?? "en" },
      components: args.components,
    },
  });
}

export function sendWhatsAppText(args: {
  to: string;
  body: string;
}): Promise<string | undefined> {
  return postMessage({
    to: args.to,
    type: "text",
    text: { body: args.body },
  });
}

export function bodyParams(values: string[]): TemplateComponent[] {
  return [
    {
      type: "body",
      parameters: values.map((text) => ({ type: "text", text })),
    },
  ];
}
