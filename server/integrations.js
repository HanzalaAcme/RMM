import nodemailer from "nodemailer";
import { SesEmailProvider } from "./services/ses-email.service.js";
import OpenAI from "openai";
import docusign from "docusign-esign";
import pg from "pg";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bedrockConfig } from "./ai/bedrock-config.js";
import { openAiConfig } from "./ai/openai-config.js";
import { awsAiConfig } from "./ai/aws-ai-config.js";
import { twilioRuntimeStatus } from "./services/notification.service.js";
import { createBedrockAiProvider } from "./providers/ai/bedrock.provider.js";
import { createOpenAiProvider } from "./providers/ai/openai.provider.js";
import { redactForAi } from "./ai/pii-redaction.service.js";

const { Pool } = pg;

function env(name) {
  return process.env[name]?.trim() || "";
}

function hasValue(name) {
  const value = env(name);
  return Boolean(value) && !/^replace-with|^your_|change-me/.test(value);
}

function maskedValue(name) {
  const value = env(name);
  if (!value) return "";
  if (/SECRET|TOKEN|KEY|PASS|PASSWORD|DATABASE_URL|PRIVATE|URL/i.test(name)) {
    if (value.length <= 12) return "*".repeat(Math.max(4, value.length));
    return `${value.slice(0, 6)}...${value.slice(-4)}`;
  }
  return value;
}

function configValues(names) {
  return names.map((name) => ({
    key: name,
    configured: hasValue(name),
    value: maskedValue(name)
  }));
}

export function integrationRuntimeStatus() {
  const bedrock = bedrockConfig(process.env);
  const openai = openAiConfig(process.env);
  const awsAi = awsAiConfig(process.env);
  const requestedEmailProvider = env("EMAIL_PROVIDER").toLowerCase();
  const emailProvider = requestedEmailProvider === "ses" ? "ses"
    : requestedEmailProvider === "sendgrid" ? "sendgrid" : "smtp";
  return {
    bedrock: {
      configured: bedrock.configured,
      enabled: bedrock.enabled,
      model: bedrock.modelId,
      region: bedrock.region,
      config_values: configValues(["AI_PROVIDER", "BEDROCK_ENABLED", "AWS_REGION", "BEDROCK_REGION", "BEDROCK_MODEL_ID", "BEDROCK_GUARDRAIL_ID"])
    },
    textract: {
      ...awsAi.textract,
      region: awsAi.region,
      config_values: configValues(["TEXTRACT_ENABLED", "AWS_REGION", "TEXTRACT_MAX_SYNC_BYTES"])
    },
    comprehend: {
      ...awsAi.comprehend,
      region: awsAi.region,
      config_values: configValues(["COMPREHEND_ENABLED", "AWS_REGION", "COMPREHEND_LANGUAGE_CODE"])
    },
    transcribe: {
      ...awsAi.transcribe,
      region: awsAi.region,
      config_values: configValues(["TRANSCRIBE_ENABLED", "AWS_REGION", "TRANSCRIBE_OUTPUT_BUCKET", "TRANSCRIBE_LANGUAGE_CODE"])
    },
    bedrock_knowledge_base: {
      ...awsAi.knowledgeBase,
      region: awsAi.region,
      config_values: configValues(["BEDROCK_KNOWLEDGE_BASE_ENABLED", "AWS_REGION", "BEDROCK_KNOWLEDGE_BASE_ID", "BEDROCK_KNOWLEDGE_BASE_RESULTS"])
    },
    sagemaker: {
      ...awsAi.sagemaker,
      region: awsAi.region,
      config_values: configValues(["SAGEMAKER_ENABLED", "AWS_REGION", "SAGEMAKER_ENDPOINT_NAME"])
    },
    cognito: {
      configured: hasValue("COGNITO_USER_POOL_ID") && hasValue("COGNITO_CLIENT_ID") && hasValue("AWS_REGION"),
      client_configured: hasValue("CLIENT_COGNITO_USER_POOL_ID") && hasValue("CLIENT_COGNITO_CLIENT_ID") && hasValue("AWS_REGION"),
      region: env("AWS_REGION"),
      config_values: configValues(["COGNITO_USER_POOL_ID", "COGNITO_CLIENT_ID", "CLIENT_COGNITO_USER_POOL_ID", "CLIENT_COGNITO_CLIENT_ID", "AWS_REGION"])
    },
    eventbridge: {
      configured: hasValue("EVENTBRIDGE_BUS_NAME") && hasValue("AWS_REGION"),
      bus_name: env("EVENTBRIDGE_BUS_NAME"),
      region: env("AWS_REGION"),
      config_values: configValues(["EVENTBRIDGE_BUS_NAME", "AWS_REGION"])
    },
    sqs: {
      configured: hasValue("SQS_OUTBOX_QUEUE_URL") && hasValue("AWS_REGION"),
      queue_configured: hasValue("SQS_OUTBOX_QUEUE_URL"),
      region: env("AWS_REGION"),
      config_values: configValues(["SQS_OUTBOX_QUEUE_URL", "AWS_REGION"])
    },
    cloudwatch: {
      configured: hasValue("CLOUDWATCH_LOG_GROUP") && hasValue("AWS_REGION"),
      log_group: env("CLOUDWATCH_LOG_GROUP"),
      region: env("AWS_REGION"),
      config_values: configValues(["CLOUDWATCH_LOG_GROUP", "AWS_REGION"])
    },
    microsoft: {
      configured: (hasValue("MICROSOFT_TENANT_ID") && hasValue("MICROSOFT_CLIENT_ID") && hasValue("MICROSOFT_CLIENT_SECRET"))
        || (hasValue("GRAPH_TENANT_ID") && hasValue("GRAPH_CLIENT_ID") && hasValue("GRAPH_CLIENT_SECRET")),
      graph_configured: (hasValue("GRAPH_TENANT_ID") && hasValue("GRAPH_CLIENT_ID") && hasValue("GRAPH_CLIENT_SECRET"))
        || (hasValue("MICROSOFT_TENANT_ID") && hasValue("MICROSOFT_CLIENT_ID") && hasValue("MICROSOFT_CLIENT_SECRET")),
      sharepoint_configured: hasValue("SHAREPOINT_SITE_ID"),
      config_values: configValues(["MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET", "GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET", "SHAREPOINT_SITE_ID", "SHAREPOINT_LIBRARY_ID"])
    },
    openai: {
      configured: openai.configured,
      model: env("OPENAI_MODEL") || "gpt-4o-mini",
      config_values: configValues(["OPENAI_API_KEY", "OPENAI_MODEL"])
    },
    email: {
      configured: emailProvider === "ses" ? hasValue("AWS_REGION") && hasValue("EMAIL_FROM")
        : emailProvider === "sendgrid" ? hasValue("SENDGRID_API_KEY") && hasValue("EMAIL_FROM")
          : hasValue("SMTP_HOST") && hasValue("SMTP_USER") && hasValue("SMTP_PASS") && hasValue("EMAIL_FROM"),
      provider: emailProvider,
      host: env("SMTP_HOST"),
      from: env("EMAIL_FROM"),
      config_values: configValues(["EMAIL_PROVIDER", "AWS_REGION", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM", "SENDGRID_API_KEY"])
    },
    postgres: {
      configured: hasValue("DATABASE_URL") && env("DATABASE_URL").startsWith("postgresql://"),
      provider: env("RMM_DB_DRIVER") || "postgres",
      database: env("RDS_DATABASE") || env("NEON_DATABASE"),
      config_values: configValues(["RMM_DB_DRIVER", "DATABASE_URL", "PGSSL", "RDS_DATABASE", "NEON_PROJECT_ID", "NEON_BRANCH_ID", "NEON_DATABASE"])
    },
    document_storage: {
      configured: env("DOCUMENT_STORAGE_PROVIDER") === "s3"
        ? hasValue("S3_DOCUMENT_BUCKET") && (hasValue("AWS_REGION") || hasValue("S3_REGION"))
        : env("DOCUMENT_STORAGE_PROVIDER") === "vercel-blob"
        ? hasValue("BLOB_READ_WRITE_TOKEN")
        : true,
      provider: env("DOCUMENT_STORAGE_PROVIDER") || "local",
      access: env("BLOB_ACCESS") || "private",
      config_values: configValues(["DOCUMENT_STORAGE_PROVIDER", "S3_DOCUMENT_BUCKET", "S3_REGION", "AWS_REGION", "BLOB_READ_WRITE_TOKEN", "BLOB_ACCESS"])
    },
    docusign: {
      configured: ["DOCUSIGN_INTEGRATION_KEY", "DOCUSIGN_USER_ID", "DOCUSIGN_ACCOUNT_ID", "DOCUSIGN_BASE_URI", "DOCUSIGN_PRIVATE_KEY"].every(hasValue),
      base_uri: env("DOCUSIGN_BASE_URI"),
      webhook_configured: hasValue("DOCUSIGN_WEBHOOK_SECRET"),
      config_values: configValues(["DOCUSIGN_INTEGRATION_KEY", "DOCUSIGN_USER_ID", "DOCUSIGN_ACCOUNT_ID", "DOCUSIGN_BASE_URI", "DOCUSIGN_PRIVATE_KEY", "DOCUSIGN_WEBHOOK_SECRET"])
    },
    twilio: {
      ...twilioRuntimeStatus(process.env),
      config_values: configValues(["TWILIO_ENABLED", "TWILIO_MODE", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_SMS_FROM", "TWILIO_FROM_NUMBER", "TWILIO_WHATSAPP_FROM", "TWILIO_VOICE_FROM", "TWILIO_VOICE_TWIML_BASE_URL", "APP_BASE_URL", "TWILIO_WEBHOOK_SECRET"]),
      whatsapp_config_values: configValues(["TWILIO_ENABLED", "TWILIO_MODE", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM", "TWILIO_WEBHOOK_SECRET"]),
      voice_config_values: configValues(["TWILIO_ENABLED", "TWILIO_MODE", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VOICE_FROM", "TWILIO_FROM_NUMBER", "TWILIO_VOICE_TWIML_BASE_URL", "APP_BASE_URL", "TWILIO_WEBHOOK_SECRET"])
    }
  };
}

export function outboxEventEnvelope(event) {
  return {
    schema: "acme.rmm.outbox.v1",
    event_id: event.id,
    dispatch_key: event.dispatch_key,
    aggregate_type: event.aggregate_type,
    aggregate_id: event.aggregate_id,
    event_type: event.event_type,
    created_at: event.created_at || new Date().toISOString()
  };
}

export async function publishOutboxEventToSqs(event) {
  const status = integrationRuntimeStatus().sqs;
  if (!status.configured) {
    return { published: false, skipped: true, reason: "sqs_not_configured" };
  }
  const { SQSClient, SendMessageCommand } = await import("@aws-sdk/client-sqs");
  const client = new SQSClient({ region: status.region || env("AWS_REGION") || env("AWS_DEFAULT_REGION") });
  const envelope = outboxEventEnvelope(event);
  const response = await client.send(new SendMessageCommand({
    QueueUrl: env("SQS_OUTBOX_QUEUE_URL"),
    MessageBody: JSON.stringify(envelope),
    MessageAttributes: {
      event_type: { DataType: "String", StringValue: String(event.event_type || "unknown") },
      aggregate_type: { DataType: "String", StringValue: String(event.aggregate_type || "unknown") },
      dispatch_key: { DataType: "String", StringValue: String(event.dispatch_key || "") }
    }
  }));
  return { published: true, provider: "aws-sqs", message_id: response.MessageId || null };
}

export async function sendEmail({ to, subject, text, html, attachments = [] }) {
  const status = integrationRuntimeStatus().email;
  if (!status.configured) {
    return { sent: false, provider: status.provider || "smtp", skipped: true, reason: "email_not_configured" };
  }
  try {
    if (status.provider === "ses") {
      return await new SesEmailProvider({ region: env("AWS_REGION"), from: env("EMAIL_FROM") })
        .send({ to, subject, text, html, attachments });
    }
    if (status.provider === "sendgrid") {
      const encodedAttachments = attachments.map((attachment) => {
        const content = attachment.content
          ? Buffer.isBuffer(attachment.content)
            ? attachment.content.toString("base64")
            : Buffer.from(String(attachment.content)).toString("base64")
          : attachment.path
            ? readFileSync(attachment.path).toString("base64")
            : "";
        return {
          content,
          filename: attachment.filename || attachment.fileName || "attachment",
          type: attachment.contentType || attachment.type || "application/octet-stream",
          disposition: "attachment"
        };
      }).filter((attachment) => attachment.content);
      const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env("SENDGRID_API_KEY")}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          personalizations: [{ to: String(to).split(",").map((email) => ({ email: email.trim() })).filter((item) => item.email) }],
          from: { email: env("EMAIL_FROM") },
          subject,
          content: [
            { type: "text/plain", value: text || "" },
            ...(html ? [{ type: "text/html", value: html }] : [])
          ],
          ...(encodedAttachments.length ? { attachments: encodedAttachments } : {})
        })
      });
      if (!response.ok) {
        return {
          sent: false,
          provider: "sendgrid",
          skipped: false,
          reason: "sendgrid_send_failed",
          status: response.status
        };
      }
      return {
        sent: true,
        provider: "sendgrid",
        message_id: response.headers.get("x-message-id") || null,
        status: response.status
      };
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
  } catch (error) {
    return {
      sent: false,
      provider: status.provider || "smtp",
      skipped: false,
      reason: error.code || "email_delivery_failed"
    };
  }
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
  const bedrock = bedrockConfig(process.env);
  if (bedrock.configured) {
    try {
      const provider = createBedrockAiProvider({ env: process.env });
      const response = await provider.generateJson({
        system: "Explain the candidate-to-requisition match as strict JSON. Return keys: summary, factors, guardrails, hard_filters, human_review_required. Use only the supplied payload. Avoid unnecessary PII.",
        payload
      });
      return {
        used: true,
        model: response.model,
        promptVersion: "bedrock-match-explanation-v1",
        requestId: response.requestId,
        usage: response.usage,
        provider: "bedrock",
        guardrail: response.guardrail,
        explanation: response.parsed
      };
    } catch (error) {
      if (error?.code === "BEDROCK_GUARDRAIL_INTERVENED") {
        return {
          used: false,
          provider: "bedrock",
          reason: "guardrail_intervened",
          requestId: error.requestId || null,
          usage: error.usage || {},
          guardrail: error.guardrail,
          result: {
            summary: "The AI explanation was blocked by the configured safety policy and requires human review.",
            factors,
            guardrails,
            hard_filters,
            human_review_required: true
          }
        };
      }
      // Fall through to OpenAI/local fallback; business workflow must not fail because AI is temporarily unavailable.
    }
  }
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
  const safePayload = redactForAi(payload);
  const bedrock = bedrockConfig(process.env);
  if (bedrock.configured) {
    try {
      const provider = createBedrockAiProvider({ env: process.env });
      const response = await provider.generateJson({
        system: `${system} Return only JSON. Never include names, emails, phone numbers, ID numbers, or other unnecessary PII.`,
        payload: { operation, payload: safePayload }
      });
      return {
        used: true,
        provider: "bedrock",
        model: response.model,
        requestId: response.requestId,
        usage: response.usage,
        guardrail: response.guardrail,
        result: response.parsed
      };
    } catch (error) {
      if (error?.code === "BEDROCK_GUARDRAIL_INTERVENED") {
        return {
          used: false,
          provider: "bedrock",
          reason: "guardrail_intervened",
          requestId: error.requestId || null,
          usage: error.usage || {},
          guardrail: error.guardrail,
          result: fallback
        };
      }
      // Continue to OpenAI/local fallback below.
    }
  }
  const status = integrationRuntimeStatus().openai;
  if (!status.configured) {
    return { used: false, reason: "openai_not_configured", result: fallback };
  }
  const client = new OpenAI({ apiKey: env("OPENAI_API_KEY") });
  try {
    const completion = await client.chat.completions.create({
      model: status.model,
      temperature: 0.2,
      store: false,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${system} Return only JSON. Never include names, emails, phone numbers, ID numbers, or other unnecessary PII.`
        },
        {
          role: "user",
          content: JSON.stringify({ operation, payload: safePayload })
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

export async function testPostgresConnection() {
  const status = integrationRuntimeStatus().postgres;
  if (!status.configured) return { connected: false, skipped: true, reason: "database_url_not_configured" };
  const pool = new Pool({
    connectionString: env("DATABASE_URL"),
    max: 1,
    ssl: { rejectUnauthorized: true },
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

export const testNeonConnection = testPostgresConnection;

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
