import assert from "node:assert/strict";
import { SesEmailProvider } from "../../server/services/ses-email.service.js";

let input;
const provider = new SesEmailProvider({ region: "eu-west-1", from: "verified@example.com", client: {
  async send(command) {
    input = command.input;
    return { MessageId: "ses-123" };
  }
} });
const result = await provider.send({
  to: "one@example.com, two@example.com",
  subject: "Interview invitation",
  text: "Your interview is scheduled.",
  html: "<p>Your interview is scheduled.</p>",
  attachments: [{ filename: "brief.pdf", contentType: "application/pdf", content: Buffer.from("pdf") }]
});
assert.equal(result.message_id, "ses-123");
assert.deepEqual(input.Destination.ToAddresses, ["one@example.com", "two@example.com"]);
assert.equal(input.Content.Simple.Attachments[0].RawContent.toString(), "pdf");
await assert.rejects(provider.send({ to: "", subject: "Missing recipient" }), /recipient/);
console.log("SES email provider checks passed");
