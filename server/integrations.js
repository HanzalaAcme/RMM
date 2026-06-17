import nodemailer from "nodemailer";
import OpenAI from "openai";
import docusign from "docusign-esign";
import pg from "pg";
import { readFileSync } from "node:fs";
import path from "node:path";
import { twilioRuntimeStatus } from "./services/notification.service.js";
import { createOpenAiProvider } from "./providers/ai/openai.provider.js";

const { Pool } = pg;

function env(name) {
  return process.env[name]?.trim() || "";
}

function hasValue(name) {
  const value = env(name);
  return Boolean(value) && !/^replace-with|^your_|change-me/.test(value);
}

export function integrationRuntimeStatus() {
  return {
    openai: {
      configured: hasValue("OPENAI_API_KEY"),
      model: env("OPENAI_MODEL") || "gpt-4o-mini"
    },
    email: {
      configured: hasValue("SMTP_HOST") && hasValue("SMTP_USER") && hasValue("SMTP_PASS") && hasValue("EMAIL_FROM"),
      provider: env("EMAIL_PROVIDER") || "smtp",
      host: env("SMTP_HOST"),
      from: env("EMAIL_FROM")
    },
    neon: {
      configured: hasValue("DATABASE_URL") && env("DATABASE_URL").startsWith("postgresql://"),
      project_id: env("NEON_PROJECT_ID"),
      branch_id: env("NEON_BRANCH_ID"),
      database: env("NEON_DATABASE")
    },
    docusign: {
      configured: ["DOCUSIGN_INTEGRATION_KEY", "DOCUSIGN_USER_ID", "DOCUSIGN_ACCOUNT_ID", "DOCUSIGN_BASE_URI", "DOCUSIGN_PRIVATE_KEY"].every(hasValue),
      base_uri: env("DOCUSIGN_BASE_URI"),
      webhook_configured: hasValue("DOCUSIGN_WEBHOOK_SECRET")
    },
    twilio: {
      ...twilioRuntimeStatus(process.env)
    }
  };
}

export async function sendEmail({ to, subject, text, html, attachments = [] }) {
  const status = integrationRuntimeStatus().email;
  if (!status.configured) {
    return { sent: false, provider: "smtp", skipped: true, reason: "smtp_not_configured" };
  }
  const port = Number(env("SMTP_PORT") || 587);
  const host = env("SMTP_HOST");
  const pass = host.includes("gmail.com") ? env("SMTP_PASS").replace(/\s/g, "") : env("SMTP_PASS");
  const transport = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: {
      user: env("SMTP_USER"),
      pass
    }
  });
  const result = await transport.sendMail({
    from: env("EMAIL_FROM"),
    to,
    subject,
    text,
    html,
    attachments
  });
  return { sent: true, provider: "smtp", message_id: result.messageId };
}

function safeJson(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export async function generateMatchExplanation({ requisition, application, score, factors, guardrails, hard_filters = [] }) {
  const payload = {
    requisition: {
      title: requisition.title,
      grade: requisition.grade,
      department: requisition.department,
      required_skills: requisition.required_skills,
      nice_to_have: requisition.nice_to_have,
      jd_summary: requisition.jd_summary
    },
    candidate: {
      skills: application.candidate.skills,
      languages: application.candidate.languages,
      work_auth: application.candidate.work_auth,
      notice_period_days: application.candidate.notice_period_days,
      location: application.candidate.location
    },
    application: {
      stage: application.stage,
      source: application.source,
      matched_skills: application.matched_skills,
      missing_skills: application.missing_skills,
      score
    },
    factors,
    guardrails,
    hard_filters
  };
  try {
    return await createOpenAiProvider().recommendationExplanation({ payload });
  } catch (error) {
    return {
      used: false,
      reason: error?.status ? `openai_${error.status}` : "openai_request_failed",
      result: {
        summary: `Local ranking scored this candidate at ${score} based on matched skills, stage readiness, and configured guardrails.`,
        factors,
        guardrails,
        hard_filters,
        human_review_required: true
      }
    };
  }
}

export async function generateAssistantJson({ operation, system, payload, fallback }) {
  const status = integrationRuntimeStatus().openai;
  if (!status.configured) {
    return { used: false, reason: "openai_not_configured", result: fallback };
  }
  const client = new OpenAI({ apiKey: env("OPENAI_API_KEY") });
  try {
    const completion = await client.chat.completions.create({
      model: status.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${system} Return only JSON. Never include names, emails, phone numbers, ID numbers, or other unnecessary PII.`
        },
        {
          role: "user",
          content: JSON.stringify({ operation, payload })
        }
      ]
    });
    const content = completion.choices?.[0]?.message?.content || "{}";
    return { used: true, model: status.model, result: safeJson(content, fallback) };
  } catch (error) {
    return {
      used: false,
      reason: error?.status ? `openai_${error.status}` : "openai_request_failed",
      model: status.model,
      result: fallback
    };
  }
}

export async function testNeonConnection() {
  const status = integrationRuntimeStatus().neon;
  if (!status.configured) return { connected: false, skipped: true, reason: "database_url_not_configured" };
  const pool = new Pool({
    connectionString: env("DATABASE_URL"),
    max: 1,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000
  });
  const started = Date.now();
  try {
    const result = await pool.query("select current_database() as database, current_user as role, version() as version");
    return {
      connected: true,
      latency_ms: Date.now() - started,
      database: result.rows[0]?.database,
      role: result.rows[0]?.role,
      version: result.rows[0]?.version?.split(" ").slice(0, 2).join(" ")
    };
  } finally {
    await pool.end();
  }
}

function docusignPrivateKey() {
  return env("DOCUSIGN_PRIVATE_KEY").replace(/\\n/g, "\n");
}

export async function sendOfferForSignature({ candidateEmail, candidateName, requisitionTitle, offer, offerLetterFile }) {
  const status = integrationRuntimeStatus().docusign;
  if (!status.configured) {
    return { sent: false, skipped: true, reason: "docusign_not_configured" };
  }
  const apiClient = new docusign.ApiClient();
  const baseUri = env("DOCUSIGN_BASE_URI").replace(/\/$/, "");
  apiClient.setBasePath(baseUri);
  apiClient.setOAuthBasePath(env("DOCUSIGN_OAUTH_BASE_PATH") || (baseUri.includes("demo") ? "account-d.docusign.com" : "account.docusign.com"));
  const jwt = await apiClient.requestJWTUserToken(
    env("DOCUSIGN_INTEGRATION_KEY"),
    env("DOCUSIGN_USER_ID"),
    ["signature", "impersonation"],
    Buffer.from(docusignPrivateKey()),
    3600
  );
  apiClient.addDefaultHeader("Authorization", `Bearer ${jwt.body.access_token}`);
  const fallbackBody = [
    `Offer Letter - ${requisitionTitle}`,
    "",
    `Candidate: ${candidateName}`,
    `Base compensation: ${offer.currency} ${offer.base_amount}`,
    `Variable pay: ${offer.currency} ${offer.variable_pay || 0}`,
    `Expiry date: ${offer.expiry_date}`,
    "",
    "Please review and sign below.",
    "",
    "/sig1/"
  ].join("\n");
  const uploadedExtension = offerLetterFile?.originalname ? path.extname(offerLetterFile.originalname).replace(".", "").toLowerCase() : "";
  const document = docusign.Document.constructFromObject({
    documentBase64: offerLetterFile?.path
      ? readFileSync(offerLetterFile.path).toString("base64")
      : Buffer.from(fallbackBody, "utf8").toString("base64"),
    name: offerLetterFile?.originalname || "Offer Letter.txt",
    fileExtension: uploadedExtension || "txt",
    documentId: "1"
  });
  const signer = docusign.Signer.constructFromObject({
    email: candidateEmail,
    name: candidateName,
    recipientId: "1",
    routingOrder: "1",
    tabs: docusign.Tabs.constructFromObject({
      signHereTabs: [
        offerLetterFile?.path
          ? docusign.SignHere.constructFromObject({
            documentId: "1",
            pageNumber: "1",
            xPosition: "72",
            yPosition: "650"
          })
          : docusign.SignHere.constructFromObject({
            anchorString: "/sig1/",
            anchorUnits: "pixels",
            anchorXOffset: "20",
            anchorYOffset: "8"
          })
      ]
    })
  });
  const envelopeDefinition = docusign.EnvelopeDefinition.constructFromObject({
    emailSubject: `Offer letter for ${requisitionTitle}`,
    documents: [document],
    recipients: docusign.Recipients.constructFromObject({ signers: [signer] }),
    status: "sent"
  });
  const envelopesApi = new docusign.EnvelopesApi(apiClient);
  const envelope = await envelopesApi.createEnvelope(env("DOCUSIGN_ACCOUNT_ID"), { envelopeDefinition });
  return {
    sent: true,
    provider: "docusign",
    envelope_id: envelope.envelopeId,
    status: envelope.status
  };
}
