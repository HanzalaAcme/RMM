import assert from "node:assert/strict";
import { createServer } from "node:net";
import { test } from "node:test";

function decodeMimePart(section) {
  const separator = section.indexOf("\r\n\r\n");
  assert.ok(separator >= 0, "MIME alternative should have headers and a body");
  const headers = section.slice(0, separator).replace(/\r\n[ \t]+/g, " ");
  const type = headers.match(/Content-Type:\s*([^;\r\n]+)/i)?.[1].toLowerCase();
  const encoding = headers.match(/Content-Transfer-Encoding:\s*([^\r\n]+)/i)?.[1].toLowerCase() || "7bit";
  let body = section.slice(separator + 4);
  if (encoding === "quoted-printable") {
    body = body.replace(/=\r\n/g, "").replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    body = Buffer.from(body, "latin1").toString("utf8");
  } else if (encoding === "base64") {
    body = Buffer.from(body, "base64").toString("utf8");
  } else {
    assert.ok(["7bit", "8bit"].includes(encoding), `Unexpected MIME encoding: ${encoding}`);
  }
  return { type, body };
}

test("real SMTP transport delivers both verification email alternatives and the actionable URL", { timeout: 15000 }, async (t) => {
  const sockets = new Set();
  const messages = [];
  const protocolErrors = [];
  const envelope = { from: null, to: null, authenticated: false };
  const syntheticUser = "smtp-registration-test";
  const syntheticPassword = "synthetic-smtp-password";
  const from = "registration-test@example.com";
  const to = "registration.owner@example.com";

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    socket.setTimeout(5000, () => socket.destroy());
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", (error) => protocolErrors.push(error.message));
    let buffer = "";
    let dataLines = null;
    let awaitingAuth = false;
    const authenticate = (encoded) => {
      const credentials = Buffer.from(encoded, "base64").toString("utf8").split("\0");
      envelope.authenticated = credentials[1] === syntheticUser && credentials[2] === syntheticPassword;
      socket.write(envelope.authenticated ? "235 2.7.0 Authenticated\r\n" : "535 5.7.8 Invalid credentials\r\n");
    };
    socket.write("220 localhost SMTP test receiver\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk;
      while (buffer.includes("\r\n")) {
        const index = buffer.indexOf("\r\n");
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (dataLines) {
          if (line === ".") {
            messages.push(dataLines.join("\r\n"));
            dataLines = null;
            socket.write("250 2.0.0 Message accepted\r\n");
          } else {
            dataLines.push(line.startsWith("..") ? line.slice(1) : line);
          }
        } else if (awaitingAuth) {
          awaitingAuth = false;
          authenticate(line);
        } else if (/^(EHLO|HELO)\b/i.test(line)) {
          // No STARTTLS: credentials are synthetic and the socket is loopback-only.
          socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
        } else if (/^AUTH PLAIN(?: |$)/i.test(line)) {
          const encoded = line.slice("AUTH PLAIN".length).trim();
          if (encoded) authenticate(encoded);
          else {
            awaitingAuth = true;
            socket.write("334 \r\n");
          }
        } else if (/^MAIL FROM:/i.test(line)) {
          envelope.from = line;
          socket.write("250 2.1.0 Sender accepted\r\n");
        } else if (/^RCPT TO:/i.test(line)) {
          envelope.to = line;
          socket.write("250 2.1.5 Recipient accepted\r\n");
        } else if (line.toUpperCase() === "DATA") {
          dataLines = [];
          socket.write("354 End with <CRLF>.<CRLF>\r\n");
        } else if (line.toUpperCase() === "QUIT") {
          socket.end("221 2.0.0 Goodbye\r\n");
        } else {
          protocolErrors.push(`Unexpected SMTP command: ${line.split(" ")[0]}`);
          socket.write("500 5.5.1 Unsupported command\r\n");
        }
      }
    });
  });

  const originalFetch = globalThis.fetch;
  const blockedRequests = [];
  globalThis.fetch = async () => {
    blockedRequests.push("unexpected HTTP request");
    throw new Error("HTTP traffic is disabled in the isolated SMTP test");
  };
  let deliveryTimer;
  t.after(async () => {
    clearTimeout(deliveryTimer);
    globalThis.fetch = originalFetch;
    for (const socket of sockets) socket.destroy();
    if (server.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  // Set every email setting before importing production code. Do not load .env
  // or inspect any existing credentials; node --test isolates this test process.
  process.env.NODE_ENV = "test";
  process.env.EMAIL_PROVIDER = "smtp";
  process.env.SENDGRID_API_KEY = "";
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(server.address().port);
  process.env.SMTP_USER = syntheticUser;
  process.env.SMTP_PASS = syntheticPassword;
  process.env.EMAIL_FROM = from;
  const [{ sendEmail }, { buildClientPortalEmail }] = await Promise.all([
    import("../../server/integrations.js"),
    import("../../server/services/client-portal-email.service.js")
  ]);
  const verificationUrl = "http://127.0.0.1:5173/client-register?view=verify-email&token=synthetic-smtp-verification-token";
  const email = buildClientPortalEmail({
    client: { primary_contact_name: "Registration Test Owner" },
    subject: "Verify your client email",
    lines: [`Verify your business email within 24 hours: ${verificationUrl}`],
    action: { url: verificationUrl, label: "Verify business email" }
  });
  const delivery = await Promise.race([
    sendEmail({ to, ...email }),
    new Promise((_, reject) => {
      deliveryTimer = setTimeout(() => reject(new Error("Loopback SMTP delivery timed out")), 8000);
    })
  ]);
  clearTimeout(deliveryTimer);
  assert.equal(delivery.sent, true, JSON.stringify(delivery));
  assert.equal(delivery.provider, "smtp");
  assert.ok(delivery.message_id);
  assert.equal(envelope.authenticated, true, "Nodemailer should authenticate with the synthetic credentials");
  assert.equal(envelope.from, `MAIL FROM:<${from}>`);
  assert.equal(envelope.to, `RCPT TO:<${to}>`);
  assert.equal(messages.length, 1, "SMTP should receive exactly one email");
  const rawMessage = messages[0];
  const headers = rawMessage.slice(0, rawMessage.indexOf("\r\n\r\n")).replace(/\r\n[ \t]+/g, " ");
  assert.match(headers, /Content-Type: multipart\/alternative;/i);
  const boundaryMatch = headers.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
  assert.ok(boundaryMatch, "multipart email should declare a MIME boundary");
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const parts = rawMessage.split(`--${boundary}`).slice(1, -1).map(decodeMimePart);
  assert.deepEqual(parts.map((part) => part.type).sort(), ["text/html", "text/plain"]);
  assert.ok(parts.find((part) => part.type === "text/plain").body.includes(verificationUrl));
  const html = parts.find((part) => part.type === "text/html").body;
  assert.ok(html.includes(`href="${verificationUrl.replaceAll("&", "&amp;")}"`), "SMTP HTML must retain the actionable verification URL");
  assert.ok(html.includes(">Verify business email</a>"));
  assert.deepEqual(protocolErrors, []);
  assert.deepEqual(blockedRequests, []);
});
