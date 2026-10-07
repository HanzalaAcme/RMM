function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

export function buildClientPortalEmail({ client, subject, lines = [], htmlLines = [], action = null }) {
  const greeting = client.primary_contact_name || client.name || "there";
  const text = [`Hi ${greeting},`, "", ...lines.filter(Boolean), "", "ACME Global Hub"].join("\n");
  const paragraphs = htmlLines.filter(Boolean).length ? htmlLines : lines;
  let actionLink = "";
  if (action?.url) {
    try {
      const url = new URL(action.url);
      if (["https:", "http:"].includes(url.protocol)) {
        actionLink = `<p><a href="${escapeHtml(url.href)}">${escapeHtml(action.label || "Open link")}</a></p>`;
      }
    } catch {
      // Keep the message readable even if an optional action URL is invalid.
    }
  }
  const html = [
    `<p>Hi ${escapeHtml(greeting)},</p>`,
    ...paragraphs.filter(Boolean).map((line) => `<p>${escapeHtml(line)}</p>`),
    actionLink,
    "<p>ACME Global Hub</p>"
  ].join("");
  return { subject: subject || "ACME Global Hub client portal update", text, html };
}
