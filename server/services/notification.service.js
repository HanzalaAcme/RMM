export const MESSAGE_TEMPLATES = {
  application_acknowledgement: "Thank you for applying. We received your application.",
  interview_invite: "You have been invited to an interview.",
  interview_reminder: "Reminder: your interview is coming up.",
  rejection: "Thank you for your interest. We will not proceed at this time.",
  offer_issued: "Your offer has been issued.",
  offer_reminder: "Reminder: your offer response is pending."
};

export function canSendCandidateChannel({ consent, channel }) {
  if (["sms", "whatsapp"].includes(channel)) return Boolean(consent);
  return true;
}

function envValue(env, name) {
  return String(env?.[name] || "").trim().replace(/^['"]|['"]$/g, "");
}

function hasValue(env, name) {
  const value = envValue(env, name);
  return Boolean(value) && !/^(replace-with|your_|change-me)/i.test(value);
}

function twilioFromForChannel(env, channel) {
  if (channel === "whatsapp") {
    const configured = envValue(env, "TWILIO_WHATSAPP_FROM");
    if (configured) return configured.startsWith("whatsapp:") ? configured : `whatsapp:${configured}`;
  }
  if (channel === "voice") {
    return envValue(env, "TWILIO_VOICE_FROM") || envValue(env, "TWILIO_FROM_NUMBER") || envValue(env, "TWILIO_SMS_FROM");
  }
  return envValue(env, "TWILIO_FROM_NUMBER") || envValue(env, "TWILIO_SMS_FROM");
}

function twilioToForChannel(to, channel) {
  if (channel === "whatsapp" && to && !to.startsWith("whatsapp:")) return `whatsapp:${to}`;
  return to;
}

export function twilioRuntimeStatus(env = process.env) {
  const enabled = envValue(env, "TWILIO_ENABLED") === "true";
  const mode = envValue(env, "TWILIO_MODE") || "sandbox";
  const accountSid = hasValue(env, "TWILIO_ACCOUNT_SID");
  const authToken = hasValue(env, "TWILIO_AUTH_TOKEN");
  const smsFrom = Boolean(twilioFromForChannel(env, "sms"));
  const whatsappFrom = Boolean(twilioFromForChannel(env, "whatsapp"));
  const voiceFrom = Boolean(twilioFromForChannel(env, "voice"));
  const configured = enabled && accountSid && authToken;
  return {
    enabled,
    mode,
    configured,
    sms_configured: configured && smsFrom,
    whatsapp_configured: configured && whatsappFrom,
    voice_configured: configured && voiceFrom,
    webhook_configured: hasValue(env, "TWILIO_WEBHOOK_SECRET"),
    from_number_configured: smsFrom,
    whatsapp_sender_configured: whatsappFrom,
    voice_sender_configured: voiceFrom,
    voice_script_configured: hasValue(env, "TWILIO_VOICE_TWIML_BASE_URL") || hasValue(env, "APP_BASE_URL")
  };
}

export class MockNotificationProvider {
  constructor({ reason = "notification_provider_not_configured" } = {}) {
    this.provider = "mock";
    this.reason = reason;
  }

  async send({ channel = "sms" } = {}) {
    return {
      sent: false,
      skipped: true,
      provider: this.provider,
      channel,
      reason: this.reason
    };
  }

  async testConnection() {
    return {
      connected: false,
      skipped: true,
      provider: this.provider,
      reason: this.reason
    };
  }
}

export class TwilioMessagingProvider {
  constructor({ env = process.env, fetchImpl = fetch } = {}) {
    this.env = env;
    this.fetchImpl = fetchImpl;
    this.provider = "twilio";
  }

  status() {
    return twilioRuntimeStatus(this.env);
  }

  async testConnection() {
    return testTwilioConnection({ env: this.env, fetchImpl: this.fetchImpl });
  }

  async send(payload) {
    return sendTwilioMessage({ ...payload, env: this.env, fetchImpl: this.fetchImpl });
  }
}

export function createTwilioNotificationProvider({ env = process.env, fetchImpl = fetch } = {}) {
  const status = twilioRuntimeStatus(env);
  if (!status.configured) {
    return new MockNotificationProvider({ reason: "twilio_not_configured" });
  }
  return new TwilioMessagingProvider({ env, fetchImpl });
}

export async function testTwilioConnection({ env = process.env, fetchImpl = fetch } = {}) {
  const status = twilioRuntimeStatus(env);
  if (!status.configured) {
    return {
      connected: false,
      skipped: true,
      reason: "twilio_not_configured",
      status
    };
  }
  const accountSid = envValue(env, "TWILIO_ACCOUNT_SID");
  const authToken = envValue(env, "TWILIO_AUTH_TOKEN");
  const started = Date.now();
  const response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}.json`, {
    headers: {
      authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      connected: false,
      latency_ms: Date.now() - started,
      status,
      error: body.code || body.message || `HTTP ${response.status}`
    };
  }
  return {
    connected: true,
    latency_ms: Date.now() - started,
    mode: status.mode,
    account_status: body.status || "unknown",
    account_type: body.type || null
  };
}

export async function sendTwilioMessage({ to, body, channel = "sms", env = process.env, fetchImpl = fetch }) {
  const status = twilioRuntimeStatus(env);
  const channelConfigured = channel === "whatsapp" ? status.whatsapp_configured : status.sms_configured;
  if (!channelConfigured) {
    return {
      sent: false,
      skipped: true,
      provider: "twilio",
      channel,
      reason: "twilio_channel_not_configured"
    };
  }
  const accountSid = envValue(env, "TWILIO_ACCOUNT_SID");
  const authToken = envValue(env, "TWILIO_AUTH_TOKEN");
  const form = new URLSearchParams();
  form.set("From", twilioFromForChannel(env, channel));
  form.set("To", twilioToForChannel(to, channel));
  form.set("Body", body);
  const response = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded"
    },
    body: form
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      sent: false,
      provider: "twilio",
      channel,
      error: payload.code || payload.message || `HTTP ${response.status}`
    };
  }
  return {
    sent: true,
    provider: "twilio",
    channel,
    sid: payload.sid,
    status: payload.status
  };
}
