import { Resend } from "resend";
import { config } from "@/lib/env";

export async function sendEmail(args: {
  to: string;
  subject: string;
  html: string;
  replyTo?: string;
}): Promise<string | undefined> {
  const key = config.resendKey();
  if (!key) throw new Error("RESEND_API_KEY is required for email outreach");

  const resend = new Resend(key);
  const { data, error } = await resend.emails.send({
    from: config.emailFrom(),
    to: args.to,
    subject: args.subject,
    html: args.html,
    replyTo: args.replyTo,
  });

  if (error) throw new Error(`Resend failed: ${error.message}`);
  return data?.id;
}
