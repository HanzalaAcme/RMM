const PLACEHOLDER_PATTERN = /^(replace-with|your_|change-me|todo|sample|example)/i;

function envValue(env, name) {
  return String(env?.[name] || "").trim();
}

export function hasUsableEnv(env, name) {
  const value = envValue(env, name);
  return Boolean(value) && !PLACEHOLDER_PATTERN.test(value);
}

function groupConfigured(env, group) {
  return group.every((name) => hasUsableEnv(env, name));
}

function configuredByAnyGroup(env, groups = []) {
  return groups.some((group) => groupConfigured(env, group));
}

function missingNames(env, groups = []) {
  if (!groups.length) return [];
  const completeGroup = groups.find((group) => groupConfigured(env, group));
  if (completeGroup) return [];
  const shortestMissing = groups
    .map((group) => group.filter((name) => !hasUsableEnv(env, name)))
    .sort((a, b) => a.length - b.length)[0];
  return [...new Set(shortestMissing || [])];
}

function credentialValues(env, groups = []) {
  const names = [...new Set(groups.flat())];
  return names.map((name) => ({
    key: name,
    configured: hasUsableEnv(env, name)
  }));
}

export const PROVIDER_CATALOG = [
  {
    key: "aws-cognito",
    name: "Amazon Cognito",
    category: "Identity",
    adapter_contract: "IWorkforceIdentityProvider",
    feature_flag: null,
    local_mode: "setup-token bootstrap and SQL staff sessions",
    env_groups: [["COGNITO_USER_POOL_ID", "COGNITO_CLIENT_ID", "AWS_REGION"]]
  },
  {
    key: "aws-cognito-client",
    name: "Amazon Cognito Client Users",
    category: "Identity",
    adapter_contract: "IExternalIdentityProvider",
    feature_flag: null,
    local_mode: "candidate OTP sessions",
    env_groups: [["CLIENT_COGNITO_USER_POOL_ID", "CLIENT_COGNITO_CLIENT_ID", "AWS_REGION"]]
  },
  {
    key: "eventbridge-scheduler",
    name: "Amazon EventBridge Scheduler",
    category: "Scheduling",
    adapter_contract: "ISchedulerProvider",
    feature_flag: null,
    local_mode: "SQL planner/interview slots",
    env_groups: [["EVENTBRIDGE_BUS_NAME", "AWS_REGION"]]
  },
  {
    key: "aws-sqs",
    name: "Amazon SQS Outbox",
    category: "Queue",
    adapter_contract: "IMessageBusProvider",
    feature_flag: null,
    local_mode: "SQL outbox_events table",
    env_groups: [["SQS_OUTBOX_QUEUE_URL", "AWS_REGION"]]
  },
  {
    key: "entra",
    name: "Microsoft Entra ID",
    category: "Identity",
    adapter_contract: "IWorkforceIdentityProvider",
    feature_flag: null,
    local_mode: "setup-token bootstrap and SQL staff sessions",
    env_groups: [["ENTRA_TENANT_ID", "ENTRA_CLIENT_ID", "ENTRA_CLIENT_SECRET"], ["MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"]]
  },
  {
    key: "external-id",
    name: "Microsoft Entra External ID",
    category: "Identity",
    adapter_contract: "IExternalIdentityProvider",
    feature_flag: null,
    local_mode: "candidate OTP sessions",
    env_groups: [["ENTRA_EXTERNAL_ID_TENANT_ID", "ENTRA_EXTERNAL_ID_CLIENT_ID", "ENTRA_EXTERNAL_ID_CLIENT_SECRET"]]
  },
  {
    key: "graph-mail",
    name: "Microsoft Graph Mail",
    category: "Messaging",
    adapter_contract: "IGraphMailProvider",
    feature_flag: null,
    local_mode: "SMTP/SendGrid email fallback",
    env_groups: [["GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET"], ["MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"]]
  },
  {
    key: "graph-calendar",
    name: "Microsoft Graph Calendar",
    category: "Scheduling",
    adapter_contract: "IGraphCalendarProvider",
    feature_flag: null,
    local_mode: "SQL planner/interview slots",
    env_groups: [["GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET"], ["MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"]]
  },
  {
    key: "graph-teams",
    name: "Microsoft Graph Teams",
    category: "Scheduling",
    adapter_contract: "IGraphTeamsProvider",
    feature_flag: null,
    local_mode: "manual/placeholder meeting URL",
    env_groups: [["GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET"], ["MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"]]
  },
  {
    key: "sharepoint",
    name: "Microsoft SharePoint",
    category: "Documents",
    adapter_contract: "ISharePointRepositoryProvider",
    feature_flag: null,
    local_mode: "S3 document storage remains system of record",
    env_groups: [["GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET", "SHAREPOINT_SITE_ID"], ["MICROSOFT_TENANT_ID", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET", "SHAREPOINT_SITE_ID"]]
  },
  {
    key: "aws-s3",
    name: "Amazon S3 Documents",
    category: "Documents",
    adapter_contract: "IDocumentStorageProvider",
    feature_flag: null,
    local_mode: "local filesystem document storage",
    env_groups: [["DOCUMENT_STORAGE_PROVIDER", "S3_DOCUMENT_BUCKET", "AWS_REGION"], ["DOCUMENT_STORAGE_PROVIDER", "S3_DOCUMENT_BUCKET", "S3_REGION"]]
  },
  {
    key: "rds-postgres",
    name: "Amazon RDS PostgreSQL",
    category: "Database",
    adapter_contract: "IRelationalDatabaseProvider",
    feature_flag: null,
    local_mode: "PostgreSQL runtime via the shared synchronous adapter",
    env_groups: [["RMM_DB_DRIVER", "DATABASE_URL", "PGSSL"]]
  },
  {
    key: "cloudwatch",
    name: "Amazon CloudWatch",
    category: "Observability",
    adapter_contract: "ITelemetryProvider",
    feature_flag: null,
    local_mode: "local console/file logs",
    env_groups: [["AWS_REGION", "CLOUDWATCH_LOG_GROUP"]]
  },
  {
    key: "smtp",
    name: "Amazon SES / SMTP / SendGrid Email",
    category: "Messaging",
    adapter_contract: "IEmailProvider",
    feature_flag: null,
    local_mode: "notification outbox and disabled-send safety",
    env_groups: [["EMAIL_PROVIDER", "AWS_REGION", "EMAIL_FROM"], ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"], ["SENDGRID_API_KEY", "EMAIL_FROM"]]
  },
  {
    key: "docusign",
    name: "DocuSign",
    category: "E-signature",
    adapter_contract: "IESignatureProvider",
    feature_flag: null,
    local_mode: "offer approval workflow without envelope send",
    env_groups: [["DOCUSIGN_INTEGRATION_KEY", "DOCUSIGN_USER_ID", "DOCUSIGN_ACCOUNT_ID", "DOCUSIGN_BASE_URI", "DOCUSIGN_PRIVATE_KEY"]]
  },
  {
    key: "adobe-sign",
    name: "Adobe Sign",
    category: "E-signature",
    adapter_contract: "IESignatureProvider",
    feature_flag: "esign.adobe",
    local_mode: "stub adapter only",
    env_groups: [["ADOBE_SIGN_CLIENT_ID", "ADOBE_SIGN_CLIENT_SECRET", "ADOBE_SIGN_REFRESH_TOKEN"]]
  },
  {
    key: "twilio-sms",
    name: "Twilio SMS",
    category: "Messaging",
    adapter_contract: "ISmsProvider",
    feature_flag: null,
    local_mode: "communication draft only",
    env_groups: [["TWILIO_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_SMS_FROM"], ["TWILIO_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"]]
  },
  {
    key: "twilio-whatsapp",
    name: "Twilio WhatsApp Messaging",
    category: "Messaging",
    adapter_contract: "IWhatsAppProvider",
    feature_flag: null,
    local_mode: "communication draft only",
    env_groups: [["TWILIO_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"]]
  },
  {
    key: "twilio-voice",
    name: "Twilio Voice AI Calling",
    category: "Calling",
    adapter_contract: "IVoiceCallProvider",
    feature_flag: null,
    local_mode: "AI call script and transcript simulator",
    env_groups: [["TWILIO_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VOICE_FROM"], ["TWILIO_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"]]
  },
  {
    key: "linkedin",
    name: "LinkedIn Job Posting",
    category: "Job Board",
    adapter_contract: "IJobBoardProvider",
    feature_flag: "jobboards.linkedin",
    local_mode: "SQL job posting state",
    env_groups: [["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LINKEDIN_ORGANIZATION_ID"]]
  },
  {
    key: "bayt",
    name: "Bayt",
    category: "Job Board",
    adapter_contract: "IJobBoardProvider",
    feature_flag: "jobboards.bayt",
    local_mode: "SQL job posting state",
    env_groups: [["BAYT_API_KEY", "BAYT_EMPLOYER_ID"]]
  },
  {
    key: "gulftalent",
    name: "GulfTalent",
    category: "Job Board",
    adapter_contract: "IJobBoardProvider",
    feature_flag: "jobboards.gulftalent",
    local_mode: "SQL job posting state",
    env_groups: [["GULFTALENT_API_KEY", "GULFTALENT_EMPLOYER_ID"]]
  },
  {
    key: "naukrigulf",
    name: "NaukriGulf",
    category: "Job Board",
    adapter_contract: "IJobBoardProvider",
    feature_flag: "jobboards.naukrigulf",
    local_mode: "SQL job posting state",
    env_groups: [["NAUKRIGULF_API_KEY", "NAUKRIGULF_EMPLOYER_ID"]]
  },
  {
    key: "assessment",
    name: "Assessment Provider",
    category: "Assessment",
    adapter_contract: "IAssessmentProvider",
    feature_flag: "screening.assessments",
    local_mode: "normalized imported assessment results",
    env_groups: [["ASSESSMENT_API_BASE_URL", "ASSESSMENT_API_KEY"]]
  },
  {
    key: "background-check",
    name: "Background Check Provider",
    category: "Screening",
    adapter_contract: "IBackgroundCheckProvider",
    feature_flag: "screening.background_checks",
    local_mode: "normalized imported background-check results",
    env_groups: [["BACKGROUND_CHECK_API_BASE_URL", "BACKGROUND_CHECK_API_KEY"]]
  },
  {
    key: "azure-openai",
    name: "Azure OpenAI / OpenAI-compatible",
    category: "AI",
    adapter_contract: "IAiGenerationProvider",
    feature_flag: "recommendations.semantic_match",
    env_groups: [
      ["AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT"],
      ["OPENAI_API_KEY"],
    ],
    local_mode: "Deterministic rules ranker",
  },
  {
    key: "amazon-bedrock",
    name: "Amazon Bedrock",
    category: "AI",
    adapter_contract: "IAiGenerationProvider",
    feature_flag: "recommendations.semantic_match",
    local_mode: "deterministic rules ranker and reviewed local parsing fallback",
    env_groups: [["AI_PROVIDER", "AWS_REGION", "BEDROCK_MODEL_ID"], ["BEDROCK_ENABLED", "AWS_REGION", "BEDROCK_MODEL_ID"], ["AI_PROVIDER", "BEDROCK_REGION", "BEDROCK_MODEL_ID"]]
  },
  {
    key: "amazon-textract",
    name: "Amazon Textract",
    category: "AI Documents",
    adapter_contract: "IDocumentTextExtractionProvider",
    feature_flag: null,
    enabled_env: "TEXTRACT_ENABLED",
    local_mode: "Manual entry when Amazon Textract is unavailable",
    env_groups: [["TEXTRACT_ENABLED", "AWS_REGION", "TEXTRACT_RESUME_BUCKET"]]
  },
  {
    key: "amazon-comprehend",
    name: "Amazon Comprehend",
    category: "AI Language",
    adapter_contract: "ILanguageIntelligenceProvider",
    feature_flag: null,
    enabled_env: "COMPREHEND_ENABLED",
    local_mode: "deterministic PII masking and keyword extraction",
    env_groups: [["COMPREHEND_ENABLED", "AWS_REGION"]]
  },
  {
    key: "amazon-transcribe",
    name: "Amazon Transcribe",
    category: "AI Speech",
    adapter_contract: "IInterviewTranscriptionProvider",
    feature_flag: null,
    enabled_env: "TRANSCRIBE_ENABLED",
    local_mode: "reviewed transcript import and AI call simulator",
    env_groups: [["TRANSCRIBE_ENABLED", "AWS_REGION", "TRANSCRIBE_OUTPUT_BUCKET"]]
  },
  {
    key: "bedrock-knowledge-bases",
    name: "Amazon Bedrock Knowledge Bases",
    category: "AI Retrieval",
    adapter_contract: "IKnowledgeRetrievalProvider",
    feature_flag: null,
    enabled_env: "BEDROCK_KNOWLEDGE_BASE_ENABLED",
    local_mode: "tenant-scoped SQL search and document metadata",
    env_groups: [["BEDROCK_KNOWLEDGE_BASE_ENABLED", "AWS_REGION", "BEDROCK_KNOWLEDGE_BASE_ID"]]
  },
  {
    key: "amazon-sagemaker",
    name: "Amazon SageMaker",
    category: "AI Models",
    adapter_contract: "ICandidateScoringProvider",
    feature_flag: null,
    enabled_env: "SAGEMAKER_ENABLED",
    local_mode: "explainable deterministic ranking model",
    env_groups: [["SAGEMAKER_ENABLED", "AWS_REGION", "SAGEMAKER_ENDPOINT_NAME"]]
  },
];

function latestCall(db, tenantId, providerKey) {
  const direct = db.prepare(`
    SELECT created_at, status, error_code
    FROM provider_call_logs
    WHERE tenant_id = ? AND provider_key = ?
    ORDER BY created_at DESC
    LIMIT 1
  `).get(tenantId, providerKey);
  if (direct) return direct;

  if (providerKey === "twilio-sms" || providerKey === "twilio-whatsapp") {
    return db.prepare(`
      SELECT created_at, status, error_code
      FROM provider_call_logs
      WHERE tenant_id = ? AND provider_key = 'twilio'
      ORDER BY created_at DESC
      LIMIT 1
    `).get(tenantId);
  }
  return null;
}

function providerDbRow(db, tenantId, providerKey) {
  return db.prepare(`
    SELECT provider_key, provider_name, category, priority, status, feature_flag, adapter_contract, last_checked_at
    FROM integration_providers
    WHERE tenant_id = ? AND provider_key = ?
  `).get(tenantId, providerKey);
}

function featureEnabled(db, tenantId, flagName) {
  if (!flagName) return true;
  const row = db.prepare("SELECT enabled FROM feature_flags WHERE tenant_id = ? AND flag_name = ?").get(tenantId, flagName);
  return Boolean(row?.enabled);
}

export function providerReadiness({ db, tenantId, env = process.env }) {
  return PROVIDER_CATALOG.map((provider) => {
    const toggleEnabled = provider.enabled_env
      ? envValue(env, provider.enabled_env).toLowerCase() === "true"
      : true;
    const configured = toggleEnabled && configuredByAnyGroup(env, provider.env_groups);
    const dbRow = providerDbRow(db, tenantId, provider.key);
    const lastCall = latestCall(db, tenantId, provider.key);
    const enabled = featureEnabled(db, tenantId, provider.feature_flag) && toggleEnabled;
    const deploymentMode = envValue(env, "RMM_ENVIRONMENT") || envValue(env, "NODE_ENV");
    const mode = configured && enabled
      ? deploymentMode === "staging" ? "staging" : "production"
      : provider.local_mode ? "local" : "mock";
    const status = configured && enabled
      ? "configured"
      : enabled
        ? "credential_required"
        : "feature_disabled";
    const healthStatus = configured && enabled
      ? lastCall?.status === "failed" || lastCall?.status === "error" ? "failed" : "ready_for_validation"
      : provider.local_mode ? "local_fallback_active" : "not_configured";

    return {
      provider_key: provider.key,
      provider_name: dbRow?.provider_name || provider.name,
      category: dbRow?.category || provider.category,
      adapter_contract: dbRow?.adapter_contract || provider.adapter_contract,
      feature_flag: provider.feature_flag,
      enabled,
      mode,
      status,
      configured,
      credential_source: configured ? "environment" : "not_configured",
      validation_status: lastCall
        ? lastCall.status
        : configured && enabled ? "pending_validation" : "not_validated",
      health_status: healthStatus,
      local_capability: provider.local_mode,
      credential_values: credentialValues(env, provider.env_groups),
      last_health_check: dbRow?.last_checked_at || null,
      last_validation_result: lastCall ? {
        status: lastCall.status,
        error_summary: lastCall.error_code || null,
        checked_at: lastCall.created_at
      } : null,
      last_provider_call_at: lastCall?.created_at || null,
      last_provider_call_status: lastCall?.status || null,
      last_error_summary: lastCall?.error_code || null
    };
  });
}
