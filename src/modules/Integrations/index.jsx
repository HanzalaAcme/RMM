import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Database, KeyRound, Link2, Save } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api } from "../../services/api.js";

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

const providerBrandMap = {
  openai: { label: "OpenAI", logo: "/brands/openai-mark.svg", tone: "dark" },
  bedrock: { label: "Bedrock", logo: "/brands/aws-mark.svg", tone: "gold" },
  "amazon-bedrock": { label: "Bedrock", logo: "/brands/aws-mark.svg", tone: "gold" },
  textract: { label: "Textract", logo: "/brands/aws-mark.svg", tone: "blue" },
  "amazon-textract": { label: "Textract", logo: "/brands/aws-mark.svg", tone: "blue" },
  comprehend: { label: "Comprehend", logo: "/brands/aws-mark.svg", tone: "violet" },
  "amazon-comprehend": { label: "Comprehend", logo: "/brands/aws-mark.svg", tone: "violet" },
  transcribe: { label: "Transcribe", logo: "/brands/aws-mark.svg", tone: "green" },
  "amazon-transcribe": { label: "Transcribe", logo: "/brands/aws-mark.svg", tone: "green" },
  "bedrock-knowledge-bases": { label: "Bedrock Knowledge Bases", logo: "/brands/aws-mark.svg", tone: "gold" },
  sagemaker: { label: "SageMaker", logo: "/brands/aws-mark.svg", tone: "blue" },
  "amazon-sagemaker": { label: "SageMaker", logo: "/brands/aws-mark.svg", tone: "blue" },
  cognito: { label: "Cognito", logo: "/brands/aws-mark.svg", tone: "blue" },
  "aws-cognito": { label: "Cognito", logo: "/brands/assessment-mark.svg", tone: "blue" },
  "aws-cognito-client": { label: "Cognito", logo: "/brands/assessment-mark.svg", tone: "blue" },
  "aws-s3": { label: "S3", logo: "/brands/assessment-mark.svg", tone: "green" },
  "aws-sqs": { label: "SQS", logo: "/brands/assessment-mark.svg", tone: "violet" },
  "aws-workflow": { label: "AWS", logo: "/brands/assessment-mark.svg", tone: "violet" },
  "aws-storage": { label: "S3", logo: "/brands/assessment-mark.svg", tone: "green" },
  "eventbridge-scheduler": { label: "EventBridge", logo: "/brands/assessment-mark.svg", tone: "violet" },
  postgres: { label: "RDS", logo: "/brands/assessment-mark.svg", tone: "green" },
  "rds-postgres": { label: "RDS", logo: "/brands/assessment-mark.svg", tone: "green" },
  cloudwatch: { label: "CloudWatch", logo: "/brands/assessment-mark.svg", tone: "blue" },
  microsoft: { label: "Microsoft", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  email: { label: "SMTP", logo: "/brands/smtp-mark.svg", tone: "slate" },
  neon: { label: "Neon", logo: "/brands/neon.svg", tone: "green" },
  docusign: { label: "DocuSign", logo: "/brands/docusign-mark.svg", tone: "gold" },
  twilio: { label: "Twilio", logo: "/brands/twilio-mark.svg", tone: "red" },
  "twilio-sms": { label: "Twilio", logo: "/brands/twilio-mark.svg", tone: "red" },
  "twilio-whatsapp": { label: "WhatsApp", logo: "/brands/twilio-mark.svg", tone: "green" },
  "twilio-voice": { label: "Twilio Voice", logo: "/brands/twilio-mark.svg", tone: "red" },
  entra: { label: "Microsoft", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "external-id": { label: "Microsoft", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "graph-mail": { label: "Graph Mail", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "graph-calendar": { label: "Graph Calendar", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "graph-teams": { label: "Graph Teams", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  sharepoint: { label: "SharePoint", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "assessment-provider": { label: "Assessment", logo: "/brands/assessment-mark.svg", tone: "violet" },
  smtp: { label: "SMTP", logo: "/brands/smtp-mark.svg", tone: "slate" }
};

const integrationFamilyDefinitions = [
  {
    key: "aws-ai",
    eyebrow: "AWS intelligence",
    title: "AWS AI and machine learning",
    copy: "Document extraction, language intelligence, transcription, generative AI, grounded retrieval, and custom model endpoints.",
    providerKeys: [
      "bedrock", "amazon-bedrock",
      "textract", "amazon-textract",
      "comprehend", "amazon-comprehend",
      "transcribe", "amazon-transcribe",
      "bedrock-knowledge-bases",
      "sagemaker", "amazon-sagemaker"
    ]
  },
  {
    key: "aws-platform",
    eyebrow: "AWS foundation",
    title: "AWS platform and operations",
    copy: "Identity, storage, queues, scheduling, monitoring, and production database services supporting the recruitment workflows.",
    providerKeys: ["cognito", "aws-cognito", "aws-cognito-client", "aws-s3", "aws-sqs", "aws-workflow", "aws-storage", "eventbridge-scheduler", "postgres", "rds-postgres", "cloudwatch"]
  },
  {
    key: "microsoft",
    eyebrow: "Microsoft ecosystem",
    title: "Microsoft 365 and identity",
    copy: "Enterprise identity, mail, calendar, Teams, and SharePoint adapters.",
    providerKeys: ["microsoft", "entra", "external-id", "graph-mail", "graph-calendar", "graph-teams", "sharepoint"]
  },
  {
    key: "communications",
    eyebrow: "Candidate communications",
    title: "Messaging, email, and voice",
    copy: "Delivery adapters for email, SMS, WhatsApp, and consented interview calls.",
    providerKeys: ["email", "smtp", "twilio", "twilio-sms", "twilio-whatsapp", "twilio-voice"]
  }
];

function groupIntegrationCards(cards, keySelector) {
  const assignedKeys = new Set();
  const groups = integrationFamilyDefinitions.map((definition) => {
    const familyKeys = new Set(definition.providerKeys);
    const familyCards = cards.filter((card) => familyKeys.has(keySelector(card)));
    familyCards.forEach((card) => assignedKeys.add(keySelector(card)));
    return { ...definition, cards: familyCards };
  }).filter((group) => group.cards.length > 0);
  const otherCards = cards.filter((card) => !assignedKeys.has(keySelector(card)));

  if (otherCards.length > 0) {
    groups.push({
      key: "other",
      eyebrow: "Extended ecosystem",
      title: "Other connected providers",
      copy: "Specialist provider adapters and supporting services available to the recruitment platform.",
      cards: otherCards
    });
  }

  return groups;
}

const runtimeProviderEquivalents = {
  bedrock: ["amazon-bedrock"],
  textract: ["amazon-textract"],
  comprehend: ["amazon-comprehend"],
  transcribe: ["amazon-transcribe"],
  "bedrock-knowledge-bases": ["bedrock-knowledge-bases"],
  sagemaker: ["amazon-sagemaker"],
  "aws-storage": ["aws-s3"],
  postgres: ["rds-postgres"],
  cloudwatch: ["cloudwatch"],
  email: ["smtp"]
};

function providerKeysRepresentedByRuntime(cards) {
  return new Set(cards.flatMap((card) => runtimeProviderEquivalents[card.key] || []));
}

const configGuideMap = {
  openai: {
    title: "OpenAI setup required",
    paragraph: "Provide a project API key and enable the runtime flag so live AI explanations, recommendations, and optimizers can replace the local deterministic fallback.",
    items: ["OPENAI_API_KEY", "Optional model override", "OPENAI_ENABLED=true for live mode"]
  },
  "amazon-bedrock": {
    title: "Amazon Bedrock setup required",
    paragraph: "Production AI routes through Bedrock for resume parsing, JD analysis, candidate summaries, screening support, and AI insights.",
    items: ["AI_PROVIDER=bedrock", "AWS_REGION", "BEDROCK_MODEL_ID"]
  },
  "amazon-textract": {
    title: "Amazon Textract setup required",
    paragraph: "Textract extracts structured text from uploaded CVs, certificates, contracts, and offer documents before the recruitment AI workflow interprets them.",
    items: ["TEXTRACT_ENABLED=true", "AWS_REGION", "Optional TEXTRACT_MAX_SYNC_BYTES"]
  },
  "amazon-comprehend": {
    title: "Amazon Comprehend setup required",
    paragraph: "Comprehend provides governed entity, phrase, and language signals for resume intake, job descriptions, and recruitment communications.",
    items: ["COMPREHEND_ENABLED=true", "AWS_REGION", "COMPREHEND_LANGUAGE_CODE"]
  },
  "amazon-transcribe": {
    title: "Amazon Transcribe setup required",
    paragraph: "Transcribe converts consented interview recordings into text for scorecards, summaries, and recruiter review.",
    items: ["TRANSCRIBE_ENABLED=true", "AWS_REGION", "TRANSCRIBE_OUTPUT_BUCKET"]
  },
  "bedrock-knowledge-bases": {
    title: "Bedrock Knowledge Bases setup required",
    paragraph: "Knowledge Bases retrieves governed recruitment policies, role standards, and reusable guidance for grounded AI answers.",
    items: ["BEDROCK_KNOWLEDGE_BASE_ENABLED=true", "AWS_REGION", "BEDROCK_KNOWLEDGE_BASE_ID"]
  },
  "amazon-sagemaker": {
    title: "Amazon SageMaker setup required",
    paragraph: "SageMaker exposes an optional managed endpoint for custom recruitment scoring models without replacing the core human-reviewed workflow.",
    items: ["SAGEMAKER_ENABLED=true", "AWS_REGION", "SAGEMAKER_ENDPOINT_NAME"]
  },
  "aws-cognito": {
    title: "Amazon Cognito setup required",
    paragraph: "Staff identity should use Cognito or an approved AWS identity broker before production access is enabled.",
    items: ["COGNITO_USER_POOL_ID", "COGNITO_CLIENT_ID", "AWS_REGION"]
  },
  "aws-cognito-client": {
    title: "Amazon Cognito client setup required",
    paragraph: "Client portal users need a Cognito user pool so each client sees only their own requirements, submissions, interviews, invoices, and notifications.",
    items: ["CLIENT_COGNITO_USER_POOL_ID", "CLIENT_COGNITO_CLIENT_ID", "AWS_REGION"]
  },
  "aws-s3": {
    title: "Amazon S3 setup required",
    paragraph: "CVs, offer letters, invoices, onboarding files, and client documents should live in a private S3 bucket and be served only through authorized signed access.",
    items: ["DOCUMENT_STORAGE_PROVIDER=s3", "S3_DOCUMENT_BUCKET", "AWS_REGION"]
  },
  "aws-sqs": {
    title: "Amazon SQS setup required",
    paragraph: "Workflow notifications, email delivery, reminders, provider retries, and AI jobs should move through a durable SQS-backed outbox.",
    items: ["SQS_OUTBOX_QUEUE_URL", "Dead-letter queue", "Worker task role"]
  },
  "aws-workflow": {
    title: "AWS workflow setup required",
    paragraph: "SQS and EventBridge should be configured together for durable background jobs, reminders, and workflow movement across both portals.",
    items: ["SQS_OUTBOX_QUEUE_URL", "EVENTBRIDGE_BUS_NAME", "AWS_REGION"]
  },
  "eventbridge-scheduler": {
    title: "Amazon EventBridge setup required",
    paragraph: "Interview reminders, invoice due reminders, and scheduled workflow checks should be managed through EventBridge schedules.",
    items: ["EVENTBRIDGE_BUS_NAME", "Scheduler role", "Reminder rules"]
  },
  "aws-storage": {
    title: "Amazon S3 setup required",
    paragraph: "Production uploads should use the S3 document provider for CVs, offers, invoices, onboarding files, and client documents.",
    items: ["DOCUMENT_STORAGE_PROVIDER=s3", "S3_DOCUMENT_BUCKET", "AWS_REGION"]
  },
  "rds-postgres": {
    title: "Amazon RDS PostgreSQL setup required",
    paragraph: "Production data should run on private RDS or Aurora PostgreSQL with backups, monitoring, encryption, and migration validation.",
    items: ["RMM_DB_DRIVER=postgres", "DATABASE_URL from Secrets Manager", "PGSSL=true"]
  },
  postgres: {
    title: "Amazon RDS PostgreSQL setup required",
    paragraph: "Production data should run on private RDS or Aurora PostgreSQL with backups, monitoring, encryption, and migration validation.",
    items: ["RMM_DB_DRIVER=postgres", "DATABASE_URL from Secrets Manager", "PGSSL=true"]
  },
  cloudwatch: {
    title: "Amazon CloudWatch setup required",
    paragraph: "Production logging and alarms should flow to CloudWatch so backend health, provider failures, queues, and latency are visible after deployment.",
    items: ["CLOUDWATCH_LOG_GROUP", "AWS_REGION", "ECS task log driver"]
  },
  email: {
    title: "SMTP setup required",
    paragraph: "Email delivery needs a live SMTP host, port, authentication, and sender address before OTP, notifications, and signature fallback emails can reach recipients.",
    items: ["SMTP_HOST and SMTP_PORT", "SMTP_USER and SMTP_PASS", "EMAIL_FROM"]
  },
  neon: {
    title: "Neon Postgres setup required",
    paragraph: "The live SQL layer needs a valid connection string and a reachable database before the software can run enterprise persistence, migrations, and audit-safe workflows.",
    items: ["DATABASE_URL", "Reachable Neon project", "Schema migrated"]
  },
  docusign: {
    title: "DocuSign setup required",
    paragraph: "Signature workflows need an application client id, client secret, account context, and redirect configuration before envelopes can be created and tracked live.",
    items: ["Client id and client secret", "Account id or base URI", "Webhook or redirect handling"]
  },
  twilio: {
    title: "Twilio setup required",
    paragraph: "Messaging requires an account SID, auth token, sender identity, and enabled mode before SMS or WhatsApp notifications can be delivered safely.",
    items: ["Account SID", "Auth token", "Sender number or sandbox sender"]
  },
  "twilio-sms": {
    title: "Twilio SMS setup required",
    paragraph: "SMS fallback for candidates and clients requires Twilio credentials plus a verified sender number.",
    items: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_SMS_FROM or TWILIO_FROM_NUMBER"]
  },
  "twilio-whatsapp": {
    title: "Twilio WhatsApp setup required",
    paragraph: "WhatsApp delivery needs a Twilio account, an approved WhatsApp sender or sandbox sender, and candidate opt-in before messages can be sent.",
    items: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"]
  },
  "twilio-voice": {
    title: "Twilio Voice setup required",
    paragraph: "AI interview calling uses Twilio Programmable Voice to place calls, serve the generated TwiML script, and post transcripts back into RMM scoring.",
    items: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VOICE_FROM or TWILIO_FROM_NUMBER"]
  },
  entra: {
    title: "Microsoft Entra ID setup required",
    paragraph: "The AWS-hosted backend can still federate staff login through Microsoft Entra when ACME wants Microsoft 365 identity for employees.",
    items: ["Tenant id", "Client id", "Client secret or certificate"]
  },
  "external-id": {
    title: "Microsoft Entra External ID setup required",
    paragraph: "Client or candidate identity can remain optional; AWS Cognito is the preferred AWS path, while this adapter preserves the PDF's Microsoft option.",
    items: ["External tenant", "Client id", "Client secret or certificate"]
  },
  "graph-mail": {
    title: "Microsoft Graph Mail setup required",
    paragraph: "Outlook email notifications can be sent from an approved service mailbox while AWS remains the hosting platform.",
    items: ["Graph app credentials", "Mail.Send permission", "Service mailbox policy"]
  },
  "graph-calendar": {
    title: "Microsoft Graph Calendar setup required",
    paragraph: "Interview scheduling can write to Outlook calendars when Graph permissions and organizer rules are approved.",
    items: ["Graph app credentials", "Calendar permissions", "Organizer policy"]
  },
  "graph-teams": {
    title: "Microsoft Graph Teams setup required",
    paragraph: "Teams meeting links can be generated for interviews after online meeting permissions are approved.",
    items: ["Graph app credentials", "Online meeting permissions", "Admin consent"]
  },
  sharepoint: {
    title: "Microsoft SharePoint setup required",
    paragraph: "SharePoint can remain an optional resume/source repository while S3 remains the production document system of record.",
    items: ["Site id", "Library id", "Sites.Selected or approved file permission"]
  },
  microsoft: {
    title: "Microsoft 365 plugin setup required",
    paragraph: "Only the PDF-approved Microsoft connectors remain: Entra, Graph Mail, Graph Calendar, Graph Teams, and SharePoint.",
    items: ["MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"]
  },
  "assessment-provider": {
    title: "Assessment provider setup required",
    paragraph: "Assessment workflows need a live external provider connection or approved internal adapter before tests can be assigned to candidates.",
    items: ["Provider endpoint", "API credential", "Assignment callback handling"]
  },
  smtp: {
    title: "SMTP setup required",
    paragraph: "Email delivery needs a live SMTP host, port, authentication, and sender address before notifications and fallback messages can be delivered.",
    items: ["SMTP host", "SMTP user and password", "Sender address"]
  }
};

function brandMetaFor(key) {
  return providerBrandMap[key] || { label: "Adapter", logo: "/brands/assessment-mark.svg", tone: "neutral" };
}

function configGuideFor(key) {
  return configGuideMap[key] || {
    title: "Configuration required",
    paragraph: "This adapter still needs environment-level credentials or connection settings before it can take part in live workflows.",
    items: ["Credential", "Endpoint", "Validation"]
  };
}

function ProviderBrand({ providerKey, title }) {
  const brand = brandMetaFor(providerKey);
  return (
    <div className={cx("provider-brand-badge", brand.tone && `tone-${brand.tone}`)} title={title || brand.label}>
      <img src={brand.logo} alt="" aria-hidden="true" />
      <strong>{brand.label}</strong>
    </div>
  );
}

function SelectorCard({ icon: Icon, label, helper, value, active, onClick, tone = "blue" }) {
  return (
    <button className={cx("master-data-button", "integration-selector-button", active && "active", tone && `tone-${tone}`)} type="button" onClick={onClick} aria-pressed={active}>
      <div className="master-data-button__icon"><Icon size={16} /></div>
      <div className="master-data-button__content">
        <span>{label}</span>
        <small>{helper}</small>
      </div>
      <strong>{value}</strong>
    </button>
  );
}

function ConfigValuesTable({ rows = [], title = "Configuration values" }) {
  const visibleRows = uniqueConfigRows(rows);
  if (!visibleRows.length) return null;
  return (
    <div className="provider-values-table-wrap">
      <div className="provider-values-table-title">{title}</div>
      <table className="provider-values-table">
        <thead>
          <tr>
            <th>Key</th>
            <th>Status</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row) => (
            <tr key={row.key || row.label}>
              <td>{row.key || row.label}</td>
              <td><StatusPill value={row.configured ? "Configured" : "Missing"} /></td>
              <td>{row.value || "Not set"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function uniqueConfigRows(rows = []) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = row?.key || row?.label;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function IntegrationsModule({ data, loading, search }) {
  const [neonTest, setNeonTest] = useState(null);
  const [testingNeon, setTestingNeon] = useState(false);
  const [savingDbCredentials, setSavingDbCredentials] = useState(false);
  const [credentialMessage, setCredentialMessage] = useState(null);
  const [savingRuntimeSecrets, setSavingRuntimeSecrets] = useState(false);
  const [runtimeSecretMessage, setRuntimeSecretMessage] = useState(null);
  const [secretDrafts, setSecretDrafts] = useState({});
  const [secretOverrides, setSecretOverrides] = useState({});
  const [dbCredentialForm, setDbCredentialForm] = useState({
    driver: "neon",
    database_url: "",
    pgssl: "true",
    neon_project_id: "",
    neon_branch_id: "",
    neon_database: "neondb"
  });
  const [twilioTest, setTwilioTest] = useState(null);
  const [testingTwilio, setTestingTwilio] = useState(false);
  const [selectedReadinessKey, setSelectedReadinessKey] = useState("production");
  const [selectedRuntimeKey, setSelectedRuntimeKey] = useState("bedrock");
  const [selectedProviderKey, setSelectedProviderKey] = useState("");
  const readiness = data?.readiness || [];
  const providers = (readiness.length ? readiness : (data?.providers || [])).filter((provider) => {
    const haystack = `${provider.provider_name} ${provider.provider_key} ${provider.category} ${provider.status} ${provider.adapter_contract} ${provider.mode || ""} ${provider.configured}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const readinessSummary = readiness.length ? {
    production: readiness.filter((provider) => provider.mode === "production").length,
    local: readiness.filter((provider) => provider.mode === "local").length,
    missing: readiness.filter((provider) => provider.status === "credential_required").length
  } : null;
  const runtime = data?.runtime || {};

  const readinessCards = useMemo(() => readinessSummary ? ({
    production: {
      label: "Production configured",
      helper: "Live enterprise adapters",
      icon: CheckCircle2,
      tone: "green",
      value: readinessSummary.production,
      paragraph: readinessSummary.production
        ? `${readinessSummary.production} provider adapters are configured for production use. These are the integrations currently ready for live workflow operations, such as identity, scheduling, messaging, storage, or queueing.`
        : "No provider adapters are ready for production yet. Complete credentials, validation, and health checks before relying on live enterprise traffic.",
      items: providers
        .filter((provider) => provider.mode === "production")
        .map((provider) => ({ label: provider.provider_name, providerKey: provider.provider_key }))
    },
    local: {
      label: "Local or demo mode",
      helper: "Fallback or simulation adapters",
      icon: Database,
      tone: "blue",
      value: readinessSummary.local,
      paragraph: readinessSummary.local
        ? `${readinessSummary.local} adapters are running in local or demo mode. These help the software stay usable during development, sandbox testing, or phased rollout before production credentials are available.`
        : "No adapters are currently marked for local or demo mode. This usually means the environment is operating fully through production or is not configured yet.",
      items: providers
        .filter((provider) => provider.mode === "local")
        .map((provider) => ({ label: provider.provider_name, providerKey: provider.provider_key }))
    },
    missing: {
      label: "Credentials needed",
      helper: "Configuration still blocked",
      icon: AlertTriangle,
      tone: "amber",
      value: readinessSummary.missing,
      paragraph: readinessSummary.missing
        ? `${readinessSummary.missing} providers still require credentials or environment keys. These integrations remain visible in the platform, but they are not ready for live execution until the missing secrets are supplied.`
        : "No providers are currently blocked by missing credentials. This environment is fully credentialed for the adapters that are enabled.",
      items: providers
        .filter((provider) => provider.status === "credential_required")
        .map((provider) => ({
          label: `${provider.provider_name}${(provider.missing_environment_variables || provider.missing_credential_names || []).length ? ` - ${(provider.missing_environment_variables || provider.missing_credential_names || []).join(", ")}` : ""}`,
          providerKey: provider.provider_key
        }))
    }
  }) : null, [providers, readinessSummary]);

  const runtimeCards = useMemo(() => ([
    {
      key: "bedrock",
      eyebrow: "AI",
      title: "Amazon Bedrock",
      status: runtime.bedrock?.configured ? "Active" : "Configuration required",
      copy: runtime.bedrock?.configured
        ? `Bedrock model routing is ready in ${runtime.bedrock.region || "AWS"}.`
        : "Add the AWS Bedrock environment keys before live AI parsing, screening, insights, and recommendations go to production.",
      paragraph: runtime.bedrock?.configured
        ? "Bedrock is the production AI adapter for resume parsing, candidate summaries, JD analysis, screening support, and AI insights. The local parser remains available as a controlled fallback."
        : "The platform keeps local deterministic analysis available while Bedrock credentials are pending, but production AI should run through the AWS provider.",
      facts: [
        { label: "Configured", value: runtime.bedrock?.configured ? "Yes" : "No" },
        { label: "Model", value: runtime.bedrock?.model || "Not set" },
        { label: "Region", value: runtime.bedrock?.region || "Not set" }
      ],
      configRows: runtime.bedrock?.config_values || []
    },
    {
      key: "textract",
      eyebrow: "AWS AI document intelligence",
      title: "Amazon Textract",
      status: runtime.textract?.configured ? "Active" : runtime.textract?.enabled ? "Degraded" : "Disabled",
      copy: runtime.textract?.configured
        ? `Textract is enabled for document extraction in ${runtime.textract.region || "AWS"}.`
        : "Enable Textract to extract reliable text and layout signals from CVs, certificates, contracts, and offer documents.",
      paragraph: "Textract is an intake adapter. It supplies extracted document content to the existing parser and AI providers while candidate creation and final decisions remain governed by the RMM.",
      facts: [
        { label: "Enabled", value: runtime.textract?.enabled ? "Yes" : "No" },
        { label: "Configured", value: runtime.textract?.configured ? "Yes" : "No" },
        { label: "Region", value: runtime.textract?.region || "Not set" }
      ],
      configRows: runtime.textract?.config_values || []
    },
    {
      key: "comprehend",
      eyebrow: "AWS AI language intelligence",
      title: "Amazon Comprehend",
      status: runtime.comprehend?.configured ? "Active" : runtime.comprehend?.enabled ? "Degraded" : "Disabled",
      copy: runtime.comprehend?.configured
        ? `Comprehend is ready for ${runtime.comprehend.languageCode || "en"} language analysis.`
        : "Enable Comprehend for entity, phrase, and language signals used by recruitment text workflows.",
      paragraph: "Comprehend augments resume, job-description, and communication analysis. It does not automatically reject, rank, or move candidates.",
      facts: [
        { label: "Enabled", value: runtime.comprehend?.enabled ? "Yes" : "No" },
        { label: "Configured", value: runtime.comprehend?.configured ? "Yes" : "No" },
        { label: "Language", value: runtime.comprehend?.languageCode || "en" }
      ],
      configRows: runtime.comprehend?.config_values || []
    },
    {
      key: "transcribe",
      eyebrow: "AWS AI speech intelligence",
      title: "Amazon Transcribe",
      status: runtime.transcribe?.configured ? "Active" : runtime.transcribe?.enabled ? "Degraded" : "Disabled",
      copy: runtime.transcribe?.configured
        ? `Transcribe is ready with output storage in ${runtime.transcribe.outputBucket}.`
        : "Enable Transcribe and configure its output bucket for consented interview transcription.",
      paragraph: "Transcribe converts approved interview recordings into reviewable text. Recruiters retain control of scorecards, outcomes, and candidate movement.",
      facts: [
        { label: "Enabled", value: runtime.transcribe?.enabled ? "Yes" : "No" },
        { label: "Output bucket", value: runtime.transcribe?.outputBucket || "Not set" },
        { label: "Language", value: runtime.transcribe?.languageCode || "en-US" }
      ],
      configRows: runtime.transcribe?.config_values || []
    },
    {
      key: "bedrock-knowledge-bases",
      eyebrow: "AWS AI grounded retrieval",
      title: "Bedrock Knowledge Bases",
      status: runtime.bedrock_knowledge_base?.configured ? "Active" : runtime.bedrock_knowledge_base?.enabled ? "Degraded" : "Disabled",
      copy: runtime.bedrock_knowledge_base?.configured
        ? "Grounded retrieval is configured for recruitment knowledge and policy context."
        : "Enable a Bedrock Knowledge Base to ground AI answers in approved recruitment policies and role standards.",
      paragraph: "The adapter retrieves governed context for Bedrock prompts. It remains feature-gated and does not expose unapproved documents or bypass tenant boundaries.",
      facts: [
        { label: "Enabled", value: runtime.bedrock_knowledge_base?.enabled ? "Yes" : "No" },
        { label: "Knowledge base", value: runtime.bedrock_knowledge_base?.knowledgeBaseId || "Not set" },
        { label: "Result limit", value: runtime.bedrock_knowledge_base?.resultCount || 5 }
      ],
      configRows: runtime.bedrock_knowledge_base?.config_values || []
    },
    {
      key: "sagemaker",
      eyebrow: "AWS AI custom models",
      title: "Amazon SageMaker",
      status: runtime.sagemaker?.configured ? "Active" : runtime.sagemaker?.enabled ? "Degraded" : "Disabled",
      copy: runtime.sagemaker?.configured
        ? `The ${runtime.sagemaker.endpointName} endpoint is available to governed recruitment workflows.`
        : "Enable SageMaker only when a reviewed custom recruitment model endpoint is ready.",
      paragraph: "SageMaker is an optional adapter for custom scoring models. The system keeps explainability, audit evidence, tenant isolation, and human review around every result.",
      facts: [
        { label: "Enabled", value: runtime.sagemaker?.enabled ? "Yes" : "No" },
        { label: "Endpoint", value: runtime.sagemaker?.endpointName || "Not set" },
        { label: "Region", value: runtime.sagemaker?.region || "Not set" }
      ],
      configRows: runtime.sagemaker?.config_values || []
    },
    {
      key: "cognito",
      eyebrow: "Identity",
      title: "Amazon Cognito",
      status: runtime.cognito?.configured && runtime.cognito?.client_configured ? "Active" : "Configuration required",
      copy: runtime.cognito?.configured || runtime.cognito?.client_configured
        ? "At least one Cognito user pool is configured. Complete both staff and client pools before production go-live."
        : "Cognito is the AWS identity layer for staff and client portal accounts.",
      paragraph: "Staff login and client login are separated so client dashboards can remain scoped to the registered company while RMM staff keep role-based access.",
      facts: [
        { label: "Staff pool", value: runtime.cognito?.configured ? "Configured" : "Not set" },
        { label: "Client pool", value: runtime.cognito?.client_configured ? "Configured" : "Not set" },
        { label: "Region", value: runtime.cognito?.region || "Not set" }
      ],
      configRows: runtime.cognito?.config_values || []
    },
    {
      key: "aws-workflow",
      eyebrow: "Workflow",
      title: "SQS and EventBridge",
      status: runtime.sqs?.configured && runtime.eventbridge?.configured ? "Active" : "Configuration required",
      copy: "SQS handles durable workflow/email jobs and EventBridge handles reminders, interview nudges, invoice checks, and scheduled workflow events.",
      paragraph: "These adapters keep both portals from depending on fragile browser actions for downstream notifications and scheduled work.",
      facts: [
        { label: "SQS", value: runtime.sqs?.configured ? "Configured" : "Not set" },
        { label: "EventBridge", value: runtime.eventbridge?.configured ? "Configured" : "Not set" },
        { label: "Region", value: runtime.sqs?.region || runtime.eventbridge?.region || "Not set" }
      ],
      configRows: [...(runtime.sqs?.config_values || []), ...(runtime.eventbridge?.config_values || [])]
    },
    {
      key: "aws-storage",
      eyebrow: "Documents",
      title: "Amazon S3",
      status: runtime.document_storage?.provider === "s3" && runtime.document_storage?.configured ? "Active" : "Configuration required",
      copy: runtime.document_storage?.provider === "s3"
        ? "Document storage is set to S3. Validate bucket access before production upload flows."
        : "Set DOCUMENT_STORAGE_PROVIDER=s3 so resumes, offer letters, invoices, and client files use AWS document storage.",
      paragraph: "S3 is the production document system of record. Microsoft SharePoint can remain an optional external repository, but uploaded application files should be stored through S3.",
      facts: [
        { label: "Provider", value: runtime.document_storage?.provider || "local" },
        { label: "Configured", value: runtime.document_storage?.configured ? "Yes" : "No" },
        { label: "Access", value: runtime.document_storage?.access || "private" }
      ],
      configRows: runtime.document_storage?.config_values || []
    },
    {
      key: "postgres",
      eyebrow: "Database",
      title: "Amazon RDS PostgreSQL",
      status: neonTest?.connected ? "Active" : runtime.postgres?.configured ? "Configured" : "Configuration required",
      copy: neonTest?.connected
        ? `${neonTest.database} responded in ${neonTest.latency_ms} ms.`
        : runtime.postgres?.configured
          ? "The connection string is saved. Run a live check before schema or migration work."
          : "DATABASE_URL is required before the application can use RDS PostgreSQL.",
      paragraph: runtime.postgres?.configured
        ? "RDS or Aurora PostgreSQL is the live SQL store for enterprise records, workflow state, and auditability. The test confirms reachability only; it does not modify business data."
        : "This environment is not wired to production PostgreSQL yet. Until it is configured, the software keeps using the local development database.",
      facts: [
        { label: "Configured", value: runtime.postgres?.configured ? "Yes" : "No" },
        { label: "Provider", value: runtime.postgres?.provider || "postgres" },
        { label: "Live test", value: neonTest?.connected ? "Reachable" : "Not yet run" }
      ],
      configRows: runtime.postgres?.config_values || [],
      action: {
        label: testingNeon ? "Testing" : "Test connection",
        onClick: testNeon,
        disabled: testingNeon || !runtime.postgres?.configured
      }
    },
    {
      key: "cloudwatch",
      eyebrow: "Observability",
      title: "Amazon CloudWatch",
      status: runtime.cloudwatch?.configured ? "Active" : "Configuration required",
      copy: runtime.cloudwatch?.configured
        ? `Logs are pointed at ${runtime.cloudwatch.log_group}.`
        : "CloudWatch log group and AWS region are required before production monitoring is complete.",
      paragraph: "CloudWatch should capture API health, provider failures, queue failures, and latency signals for both the RMM and client portal.",
      facts: [
        { label: "Configured", value: runtime.cloudwatch?.configured ? "Yes" : "No" },
        { label: "Log group", value: runtime.cloudwatch?.log_group || "Not set" },
        { label: "Region", value: runtime.cloudwatch?.region || "Not set" }
      ],
      configRows: runtime.cloudwatch?.config_values || []
    },
    {
      key: "microsoft",
      eyebrow: "Microsoft Plugins",
      title: "Graph, Teams, and SharePoint",
      status: runtime.microsoft?.configured ? "Active" : "Configuration required",
      copy: runtime.microsoft?.configured
        ? "Microsoft Graph credentials are present for retained Microsoft 365 workflows."
        : "Keep the PDF-approved Microsoft plugins only: Entra, Graph Mail, Graph Calendar, Graph Teams, and SharePoint.",
      paragraph: "These are external Microsoft 365 connectors retained by the AWS architecture. They do not replace AWS hosting, storage, queues, database, or Bedrock AI.",
      facts: [
        { label: "Graph", value: runtime.microsoft?.graph_configured ? "Configured" : "Not set" },
        { label: "SharePoint", value: runtime.microsoft?.sharepoint_configured ? "Configured" : "Not set" },
        { label: "Role", value: "Optional Microsoft 365 connector" }
      ],
      configRows: runtime.microsoft?.config_values || []
    },
    {
      key: "email",
      eyebrow: "Messaging",
      title: "SMTP / SendGrid Email",
      status: runtime.email?.configured ? "Active" : "Configuration required",
      copy: runtime.email?.configured
        ? `Email delivery is configured from ${runtime.email.from}.`
        : "SMTP or SendGrid settings are required for OTP, workflow notifications, reminders, and applicant communications.",
      paragraph: runtime.email?.configured
        ? "This adapter handles operational messaging across both portals, including client updates and reminder emails."
        : "Without email credentials, workflow actions are recorded locally but users will not receive outbound email updates.",
      facts: [
        { label: "Configured", value: runtime.email?.configured ? "Yes" : "No" },
        { label: "Provider", value: runtime.email?.provider || "smtp" },
        { label: "From address", value: runtime.email?.from || "Not set" }
      ],
      configRows: runtime.email?.config_values || []
    },
    {
      key: "twilio",
      eyebrow: "Candidate messaging",
      title: "Twilio SMS / WhatsApp",
      status: runtime.twilio?.configured ? "Active" : "Configuration required",
      copy: runtime.twilio?.configured
        ? "Twilio is ready for live candidate SMS and WhatsApp delivery."
        : "Add Twilio credentials and a WhatsApp sender before AI screening messages can be delivered outside the local outbox.",
      paragraph: "This adapter sends candidate-facing WhatsApp screening outreach, AI interview links, reminders, and SMS fallback messages while keeping the RMM audit trail intact.",
      facts: [
        { label: "Configured", value: runtime.twilio?.configured ? "Yes" : "No" },
        { label: "WhatsApp", value: runtime.twilio?.whatsapp_configured ? "Configured" : "Not set" },
        { label: "SMS", value: runtime.twilio?.sms_configured ? "Configured" : "Not set" }
      ],
      configRows: runtime.twilio?.config_values || []
    },
    {
      key: "twilio-whatsapp",
      eyebrow: "WhatsApp Messaging",
      title: "Twilio WhatsApp Messaging",
      status: runtime.twilio?.whatsapp_configured ? "Active" : "Configuration required",
      copy: runtime.twilio?.whatsapp_configured
        ? "WhatsApp sender is ready for AI screening links, reminders, and candidate nudges."
        : "Add Twilio credentials and a WhatsApp sender before the RMM can send candidate WhatsApp messages.",
      paragraph: "This is the WhatsApp channel candidates will receive for AI screening links, interview reminders, and status nudges. Free-form WhatsApp replies still depend on Meta's 24-hour service window; production outreach should use approved templates when needed.",
      facts: [
        { label: "Configured", value: runtime.twilio?.whatsapp_configured ? "Yes" : "No" },
        { label: "Mode", value: runtime.twilio?.mode || "sandbox" },
        { label: "Webhook", value: runtime.twilio?.webhook_configured ? "Configured" : "Not set" }
      ],
      configRows: runtime.twilio?.whatsapp_config_values || runtime.twilio?.config_values || []
    },
    {
      key: "twilio-voice",
      eyebrow: "AI Calling",
      title: "Twilio Voice AI Interview Calls",
      status: runtime.twilio?.voice_configured ? "Active" : "Configuration required",
      copy: runtime.twilio?.voice_configured
        ? "Voice sender is ready for AI interview calls and transcript callbacks."
        : "Add Twilio Voice credentials and a voice-capable sender before live AI calling can be placed.",
      paragraph: "This powers the AI interview calling flow: the system queues a candidate call, serves a TwiML interview script, records the candidate's answers, and posts the transcript back for AI evaluation.",
      facts: [
        { label: "Configured", value: runtime.twilio?.voice_configured ? "Yes" : "No" },
        { label: "Script endpoint", value: runtime.twilio?.voice_script_configured ? "Configured" : "Local route ready" },
        { label: "Transcript webhook", value: runtime.twilio?.webhook_configured ? "Configured" : "Not set" }
      ],
      configRows: runtime.twilio?.voice_config_values || runtime.twilio?.config_values || [],
      action: {
        label: testingTwilio ? "Testing" : "Test Twilio",
        onClick: testTwilio,
        disabled: testingTwilio || !runtime.twilio?.configured
      }
    }
  ]), [runtime, neonTest, testingNeon, testingTwilio]);

  const runtimeCardGroups = useMemo(
    () => groupIntegrationCards(runtimeCards, (card) => card.key),
    [runtimeCards]
  );
  const additionalProviders = useMemo(() => {
    const representedProviderKeys = providerKeysRepresentedByRuntime(runtimeCards);
    return providers.filter((provider) => !representedProviderKeys.has(provider.provider_key));
  }, [providers, runtimeCards]);
  const providerCardGroups = useMemo(
    () => groupIntegrationCards(additionalProviders, (provider) => provider.provider_key),
    [additionalProviders]
  );
  const selectedReadiness = readinessCards?.[selectedReadinessKey] || null;
  const SelectedReadinessIcon = selectedReadiness?.icon || CheckCircle2;
  const selectedRuntime = runtimeCards.find((card) => card.key === selectedRuntimeKey) || runtimeCards[0];
  const selectedProvider = providers.find((provider) => provider.provider_key === selectedProviderKey) || providers[0] || null;
  const selectedGuide = selectedProvider ? configGuideFor(selectedProvider.provider_key) : null;
  const selectedRuntimeRows = uniqueConfigRows((selectedRuntime.configRows || []).map((row) => secretOverrides[row.key] ? { ...row, ...secretOverrides[row.key] } : row));

  useEffect(() => {
    if (!providers.length) {
      setSelectedProviderKey("");
      return;
    }
    if (!providers.some((provider) => provider.provider_key === selectedProviderKey)) {
      setSelectedProviderKey(providers[0].provider_key);
    }
  }, [providers, selectedProviderKey]);

  async function testNeon() {
    setTestingNeon(true);
    try {
      setNeonTest(await api("/api/integrations/postgres/test", { method: "POST", body: JSON.stringify({}) }));
    } catch (err) {
      setNeonTest({ connected: false, error: err.message });
    } finally {
      setTestingNeon(false);
    }
  }
  async function saveDbCredentials(event) {
    event.preventDefault();
    setSavingDbCredentials(true);
    setCredentialMessage(null);
    try {
      const result = await api("/api/integrations/postgres/credentials", {
        method: "POST",
        body: JSON.stringify(dbCredentialForm)
      });
      setCredentialMessage({ tone: "success", text: `${result.provider === "neon" ? "Neon" : "Postgres"} credentials saved. Run Test connection to validate.` });
    } catch (err) {
      setCredentialMessage({ tone: "error", text: err.message });
    } finally {
      setSavingDbCredentials(false);
    }
  }

  async function saveRuntimeSecrets(event) {
    event.preventDefault();
    const draft = secretDrafts[selectedRuntime.key] || {};
    const values = Object.fromEntries(Object.entries(draft).filter(([, value]) => String(value || "").trim()));
    setRuntimeSecretMessage(null);
    if (!Object.keys(values).length) {
      setRuntimeSecretMessage({ tone: "error", text: "Enter at least one value before saving." });
      return;
    }
    setSavingRuntimeSecrets(true);
    try {
      const result = await api("/api/integrations/credentials", {
        method: "POST",
        body: JSON.stringify({ provider_key: selectedRuntime.key, values })
      });
      const overrides = Object.fromEntries(Object.entries(result.credentials || {}).map(([key, item]) => [key, {
        configured: item.configured,
        value: item.value || "Saved"
      }]));
      setSecretOverrides((current) => ({ ...current, ...overrides }));
      setSecretDrafts((current) => ({ ...current, [selectedRuntime.key]: {} }));
      setRuntimeSecretMessage({ tone: "success", text: `Saved ${result.saved_keys?.length || Object.keys(values).length} value(s) into secrets.` });
    } catch (err) {
      setRuntimeSecretMessage({ tone: "error", text: err.message });
    } finally {
      setSavingRuntimeSecrets(false);
    }
  }
  async function testTwilio() {
    setTestingTwilio(true);
    try {
      setTwilioTest(await api("/api/integrations/twilio/test", { method: "POST", body: JSON.stringify({}) }));
    } catch (err) {
      setTwilioTest({ connected: false, error: err.message });
    } finally {
      setTestingTwilio(false);
    }
  }
  return (
    <>
      <ModuleHeader
        eyebrow="Provider operations"
        title="Integrations Hub"
        description="Track adapter contracts, provider status, feature flags, webhook readiness, and outbound-call diagnostics."
      />
      {readinessSummary && (
        <section className="panel integration-readiness-banner" id="provider-readiness" data-action-target="provider-readiness" tabIndex={-1}>
          <div className="panel-heading">
            <div>
              <span>Divisional readiness</span>
              <h2>Enterprise provider status</h2>
            </div>
            <StatusPill value={`${readinessSummary.production} production`} />
          </div>
          <div className="master-data-stack">
            <div className="master-data-actions integration-summary-actions">
              {Object.entries(readinessCards || {}).map(([key, card]) => (
                <SelectorCard
                  key={key}
                  icon={card.icon}
                  label={card.label}
                  helper={card.helper}
                  value={card.value}
                  tone={card.tone}
                  active={selectedReadinessKey === key}
                  onClick={() => setSelectedReadinessKey(key)}
                />
              ))}
            </div>
            {selectedReadiness && (
              <section className="master-data-detail provider-detail-panel" aria-live="polite">
                <div className="master-data-detail__header">
                  <div>
                    <span>Selected provider view</span>
                    <h3>{selectedReadiness.label}</h3>
                  </div>
                  <div className="master-data-detail__badge">
                    <SelectedReadinessIcon size={14} />
                    <strong>{selectedReadiness.value}</strong>
                  </div>
                </div>
                <p>{selectedReadiness.paragraph}</p>
                <div className="master-data-name-list">
                  {selectedReadiness.items?.map((item) => (
                    <button
                      className="master-data-name-chip"
                      type="button"
                      key={item.label}
                      onClick={() => item.providerKey && setSelectedProviderKey(item.providerKey)}
                    >
                      {item.label}
                    </button>
                  ))}
                  {!selectedReadiness.items?.length && <span className="muted-copy">There are no providers in this category right now.</span>}
                </div>
              </section>
            )}
          </div>
        </section>
      )}
      {selectedRuntime && (
        <section className="master-data-detail provider-detail-panel runtime-detail-panel" aria-live="polite">
          <div className="master-data-detail__header">
            <div>
              <ProviderBrand providerKey={selectedRuntime.key} />
              <span>Selected runtime adapter</span>
              <h3>{selectedRuntime.title}</h3>
            </div>
            <div className="master-data-detail__badge">
              <strong>{selectedRuntime.status}</strong>
            </div>
          </div>
          <p>{selectedRuntime.paragraph}</p>
          <div className="provider-detail-facts">
            {selectedRuntime.facts.map((fact) => (
              <div key={fact.label}>
                <span>{fact.label}</span>
                <strong>{fact.value}</strong>
              </div>
            ))}
          </div>
          <ConfigValuesTable rows={selectedRuntimeRows} title={`${selectedRuntime.title} values`} />
          {selectedRuntimeRows.length > 0 && (
            <form className="provider-credential-form provider-values-editor" onSubmit={saveRuntimeSecrets}>
              <div className="provider-credential-form__heading">
                <KeyRound size={18} />
                <div>
                  <strong>Enter or update secrets</strong>
                  <span>Values save into the backend secret environment and return masked in the table.</span>
                </div>
              </div>
              {selectedRuntimeRows.map((row) => (
                <label key={row.key}>
                  <span>{row.key}</span>
                  <input
                    type={/SECRET|TOKEN|KEY|PASS|PASSWORD|DATABASE_URL|PRIVATE|URL/i.test(row.key) ? "password" : "text"}
                    autoComplete="off"
                    value={secretDrafts[selectedRuntime.key]?.[row.key] || ""}
                    onChange={(event) => setSecretDrafts((current) => ({
                      ...current,
                      [selectedRuntime.key]: {
                        ...(current[selectedRuntime.key] || {}),
                        [row.key]: event.target.value
                      }
                    }))}
                    placeholder={row.configured ? "Enter new value to replace" : "Enter value"}
                  />
                </label>
              ))}
              <div className="provider-credential-actions span-2">
                <button className="small-action primary" type="submit" disabled={savingRuntimeSecrets}>
                  <Save size={16} />
                  {savingRuntimeSecrets ? "Saving" : "Save to secrets"}
                </button>
              </div>
              {runtimeSecretMessage && <p className={cx("provider-credential-message", runtimeSecretMessage.tone)}>{runtimeSecretMessage.text}</p>}
            </form>
          )}
          {selectedRuntime.key === "postgres" && (
            <form className="provider-credential-form" onSubmit={saveDbCredentials}>
              <div className="provider-credential-form__heading">
                <KeyRound size={18} />
                <div>
                  <strong>Database credentials</strong>
                  <span>Save Neon or RDS connection settings into the local runtime environment.</span>
                </div>
              </div>
              <label>
                <span>Database target</span>
                <select value={dbCredentialForm.driver} onChange={(event) => setDbCredentialForm((current) => ({ ...current, driver: event.target.value }))}>
                  <option value="neon">Neon Postgres</option>
                  <option value="postgres">AWS RDS / Aurora PostgreSQL</option>
                </select>
              </label>
              <label className="span-2">
                <span>DATABASE_URL</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={dbCredentialForm.database_url}
                  onChange={(event) => setDbCredentialForm((current) => ({ ...current, database_url: event.target.value }))}
                  placeholder="postgresql://user:password@endpoint/neondb?sslmode=require"
                  required
                />
              </label>
              <label>
                <span>SSL</span>
                <select value={dbCredentialForm.pgssl} onChange={(event) => setDbCredentialForm((current) => ({ ...current, pgssl: event.target.value }))}>
                  <option value="true">PGSSL=true</option>
                  <option value="false">PGSSL=false</option>
                </select>
              </label>
              {dbCredentialForm.driver === "neon" && (
                <>
                  <label>
                    <span>Neon project ID</span>
                    <input
                      value={dbCredentialForm.neon_project_id}
                      onChange={(event) => setDbCredentialForm((current) => ({ ...current, neon_project_id: event.target.value }))}
                      placeholder="shiny-credit-61174595"
                    />
                  </label>
                  <label>
                    <span>Neon branch ID</span>
                    <input
                      value={dbCredentialForm.neon_branch_id}
                      onChange={(event) => setDbCredentialForm((current) => ({ ...current, neon_branch_id: event.target.value }))}
                      placeholder="br-twilight-fire-af7bzxm5"
                    />
                  </label>
                  <label>
                    <span>Neon database</span>
                    <input
                      value={dbCredentialForm.neon_database}
                      onChange={(event) => setDbCredentialForm((current) => ({ ...current, neon_database: event.target.value }))}
                      placeholder="neondb"
                    />
                  </label>
                </>
              )}
              <div className="provider-credential-actions span-2">
                <button className="small-action primary" type="submit" disabled={savingDbCredentials}>
                  <Save size={16} />
                  {savingDbCredentials ? "Saving" : "Save credentials"}
                </button>
                <button className="small-action" type="button" onClick={testNeon} disabled={testingNeon}>
                  <Database size={16} />
                  {testingNeon ? "Testing" : "Test connection"}
                </button>
              </div>
              {credentialMessage && <p className={cx("provider-credential-message", credentialMessage.tone)}>{credentialMessage.text}</p>}
              {neonTest && (
                <p className={cx("provider-credential-message", neonTest.connected ? "success" : "error")}>
                  {neonTest.connected
                    ? `Connected to ${neonTest.database || "Postgres"} in ${neonTest.latency_ms || 0} ms.`
                    : neonTest.reason || neonTest.error || "Connection was not completed."}
                </p>
              )}
            </form>
          )}
        </section>
      )}
      <div className="integration-family-stack" id={readinessSummary ? undefined : "provider-readiness"} data-action-target={readinessSummary ? undefined : "provider-readiness"} tabIndex={readinessSummary ? undefined : -1}>
        {runtimeCardGroups.map((group) => (
          <section className="integration-family" key={`runtime-${group.key}`}>
            <header className="integration-family__header">
              <span>{group.eyebrow}</span>
              <h2>{group.title}</h2>
              <p>{group.copy}</p>
            </header>
            <div className="integration-grid runtime-grid">
              {group.cards.map((card) => (
                <section
                  className={cx("panel", "integration-card", "interactive", selectedRuntimeKey === card.key && "selected")}
                  key={card.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedRuntimeKey(card.key)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedRuntimeKey(card.key);
                    }
                  }}
                >
                  <div className="panel-heading">
                    <div>
                      <div className="provider-card-brand-row">
                        <ProviderBrand providerKey={card.key} />
                        <span>{card.eyebrow}</span>
                      </div>
                      <h2>{card.title}</h2>
                    </div>
                    <StatusPill value={card.status} />
                  </div>
                  <p>{card.copy}</p>
                  <div className="provider-card-footnote">
                    <span
                      className="provider-config-pill"
                      data-tooltip={configGuideFor(card.key).items.join(" | ")}
                      title={configGuideFor(card.key).items.join(", ")}
                    >
                      {configGuideFor(card.key).title}
                    </span>
                  </div>
                  {card.action && (
                    <button className="small-action" type="button" onClick={(event) => { event.stopPropagation(); card.action.onClick(); }} disabled={card.action.disabled}>
                      {card.action.label}
                    </button>
                  )}
                </section>
              ))}
            </div>
          </section>
        ))}
      </div>
      {providerCardGroups.length > 0 && <div className="integration-family-stack integration-provider-catalog">
        {providerCardGroups.map((group) => (
          <section className="integration-family" key={`provider-${group.key}`}>
            <header className="integration-family__header">
              <span>{group.eyebrow}</span>
              <h2>{group.title}</h2>
              <p>{group.copy}</p>
            </header>
            <div className="integration-grid">
              {group.cards.map((provider) => (
                <section
                  className={cx("panel", "integration-card", "interactive", selectedProvider?.provider_key === provider.provider_key && "selected")}
                  key={provider.id || provider.provider_key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedProviderKey(provider.provider_key)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedProviderKey(provider.provider_key);
                    }
                  }}
                >
                  <div className="panel-heading">
                    <div>
                      <div className="provider-card-brand-row">
                        <ProviderBrand providerKey={provider.provider_key} />
                        <span>{provider.category}{provider.priority ? ` - ${provider.priority}` : provider.mode ? ` - ${provider.mode}` : ""}</span>
                      </div>
                      <h2>{provider.provider_name}</h2>
                    </div>
                    <StatusPill value={provider.status} />
                  </div>
                  <p>{provider.adapter_contract}</p>
                  {provider.local_capability && <p className="muted-copy">{provider.local_capability}</p>}
                  <div className="provider-card-footnote">
                    <span
                      className="provider-config-pill"
                      data-tooltip={configGuideFor(provider.provider_key).items.join(" | ")}
                      title={configGuideFor(provider.provider_key).items.join(", ")}
                    >
                      {configGuideFor(provider.provider_key).title}
                    </span>
                  </div>
                  <div className="provider-readiness-list">
                    <small>Enabled: {provider.enabled ? "Yes" : "No"}</small>
                    <small>Mode: {provider.mode || "local"}</small>
                    <small>Configured: {provider.configured ? "Yes" : "No"}</small>
                    <small>Health: {provider.health_status || provider.validation_status || provider.status}</small>
                    <small>{provider.feature_flag ? `Feature flag: ${provider.feature_flag}` : "Core provider"}</small>
                    <small>Missing config: {(provider.missing_environment_variables || provider.missing_credential_names || []).join(", ") || "Not exposed"}</small>
                    {provider.last_provider_call_at && <small>Last call: {provider.last_provider_call_status} at {formatDate(provider.last_provider_call_at)}</small>}
                    {provider.last_validation_result?.checked_at && <small>Last validation: {provider.last_validation_result.status} at {formatDate(provider.last_validation_result.checked_at)}</small>}
                    {provider.last_error_summary && <small>Last error: {provider.last_error_summary}</small>}
                  </div>
                </section>
              ))}
            </div>
          </section>
        ))}
      </div>}
      {selectedProvider && (
        <section className="master-data-detail provider-detail-panel" aria-live="polite">
          <div className="master-data-detail__header">
            <div>
              <ProviderBrand providerKey={selectedProvider.provider_key} />
              <span>Selected provider</span>
              <h3>{selectedProvider.provider_name}</h3>
            </div>
            <div className="master-data-detail__badge">
              <strong>{selectedProvider.status}</strong>
            </div>
          </div>
          <p>{selectedProvider.local_capability || selectedProvider.adapter_contract}. {selectedProvider.configured ? "This provider is configured in the current environment." : "This provider still needs setup before it can run live workflows."}</p>
          {selectedGuide && (
            <div className="provider-config-guide">
              <strong>{selectedGuide.title}</strong>
              <p>{selectedGuide.paragraph}</p>
              <div className="master-data-name-list">
                {selectedGuide.items.map((item) => <span className="master-data-name-chip" key={item}>{item}</span>)}
              </div>
            </div>
          )}
          <div className="provider-detail-facts">
            <div><span>Category</span><strong>{selectedProvider.category}</strong></div>
            <div><span>Mode</span><strong>{selectedProvider.mode || "local"}</strong></div>
            <div><span>Configured</span><strong>{selectedProvider.configured ? "Yes" : "No"}</strong></div>
            <div><span>Health</span><strong>{selectedProvider.health_status || selectedProvider.validation_status || selectedProvider.status}</strong></div>
            <div><span>Feature flag</span><strong>{selectedProvider.feature_flag || "Core provider"}</strong></div>
            <div><span>Missing configuration</span><strong>{(selectedProvider.missing_environment_variables || selectedProvider.missing_credential_names || []).join(", ") || "No missing keys exposed"}</strong></div>
          </div>
          <ConfigValuesTable rows={selectedProvider.credential_values || []} title={`${selectedProvider.provider_name} values`} />
          {(selectedProvider.last_error_summary || selectedProvider.last_provider_call_at || selectedProvider.last_validation_result?.checked_at) && (
            <div className="route-guidance-list provider-detail-notes">
              {selectedProvider.last_provider_call_at && <p><strong>Latest provider call.</strong> {selectedProvider.last_provider_call_status || "Recorded"} on {formatDate(selectedProvider.last_provider_call_at)}.</p>}
              {selectedProvider.last_validation_result?.checked_at && <p><strong>Latest validation.</strong> {selectedProvider.last_validation_result.status} on {formatDate(selectedProvider.last_validation_result.checked_at)}.</p>}
              {selectedProvider.last_error_summary && <p><strong>Last error summary.</strong> {selectedProvider.last_error_summary}</p>}
            </div>
          )}
        </section>
      )}
      {!loading && providers.length === 0 && (
        <EmptyModule icon={Link2} title="No integrations match the search" copy="Clear the search to see configured adapter contracts." framed />
      )}
    </>
  );
}

