import { readFile } from "node:fs/promises";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";

export class SesEmailProvider {
  constructor({ region, from, client = null } = {}) {
    if (!region || !from) throw new Error("SES requires AWS_REGION and a verified EMAIL_FROM address.");
    this.from = from;
    this.client = client || new SESv2Client({ region });
  }

  async send({ to, subject, text, html, attachments = [] }) {
    const recipients = String(to || "").split(",").map((value) => value.trim()).filter(Boolean);
    if (!recipients.length || recipients.length > 50) throw new Error("SES requires between 1 and 50 recipients.");
    const prepared = await Promise.all(attachments.map(async (attachment) => {
      const bytes = attachment.content
        ? Buffer.isBuffer(attachment.content) ? attachment.content : Buffer.from(String(attachment.content))
        : attachment.path ? await readFile(attachment.path) : null;
      if (!bytes?.length) throw new Error("SES attachment has no readable content.");
      return {
        FileName: attachment.filename || attachment.fileName || "attachment.bin",
        ContentType: attachment.contentType || attachment.type || "application/octet-stream",
        ContentDisposition: "ATTACHMENT",
        RawContent: bytes
      };
    }));
    const response = await this.client.send(new SendEmailCommand({
      FromEmailAddress: this.from,
      Destination: { ToAddresses: recipients },
      Content: { Simple: {
        Subject: { Data: String(subject || "") },
        Body: {
          Text: { Data: String(text || "") },
          ...(html ? { Html: { Data: String(html) } } : {})
        },
        ...(prepared.length ? { Attachments: prepared } : {})
      } }
    }));
    return { sent: true, provider: "ses", message_id: response.MessageId || null };
  }
}
