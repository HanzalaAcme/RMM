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

export const PROVIDER_CATALOG = [
  {
    key: "entra",
    name: "Microsoft Entra ID",
    category: "Identity",
    adapter_contract: "IWorkforceIdentityProvider",
    feature_flag: null,
    local_mode: "setup-token bootstrap and SQL staff sessions",
    env_groups: [["ENTRA_TENANT_ID", "ENTRA_CLIENT_ID", "ENTRA_CLIENT_SECRET"]]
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
    key: "graph-calendar",
    name: "Microsoft Graph Calendar",
    category: "Scheduling",
    adapter_contract: "IGraphCalendarProvider",
    feature_flag: null,
    local_mode: "SQL interview slots",
    env_groups: [["GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET"]]
  },
  {
    key: "graph-teams",
    name: "Microsoft Graph Teams",
    category: "Scheduling",
    adapter_contract: "IGraphTeamsProvider",
    feature_flag: null,
    local_mode: "meeting URL placeholder attached to interview",
    env_groups: [["GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET"]]
  },
  {
    key: "azure-blob",
    name: "Azure Blob Storage",
    category: "Documents",
    adapter_contract: "IDocumentStorageProvider",
    feature_flag: null,
    local_mode: "local filesystem document storage",
    env_groups: [["AZURE_STORAGE_CONNECTION_STRING"], ["AZURE_BLOB_ACCOUNT", "AZURE_BLOB_CONTAINER"]]
  },
  {
    key: "service-bus",
    name: "Azure Service Bus",
    category: "Queue",
    adapter_contract: "IMessageBusProvider",
    feature_flag: null,
    local_mode: "SQL outbox_events table",
    env_groups: [["AZURE_SERVICE_BUS_CONNECTION_STRING"], ["AZURE_SERVICE_BUS_NAMESPACE", "AZURE_SERVICE_BUS_QUEUE"]]
  },
  {
    key: "smtp",
    name: "SMTP / SendGrid Email",
    category: "Messaging",
    adapter_contract: "IEmailProvider",
    feature_flag: null,
    local_mode: "notification outbox and disabled-send safety",
    env_groups: [["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"], ["SENDGRID_API_KEY", "EMAIL_FROM"]]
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
    feature_flag: "messaging.sms",
    local_mode: "communication draft only",
    env_groups: [["TWILIO_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]]
  },
  {
    key: "twilio-whatsapp",
    name: "Twilio WhatsApp",
    category: "Messaging",
    adapter_contract: "IWhatsAppProvider",
    feature_flag: "messaging.whatsapp",
    local_mode: "communication draft only",
    env_groups: [["TWILIO_ENABLED", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"]]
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
    name: "Azure OpenAI",
    category: "AI",
    adapter_contract: "IAiGenerationProvider",
    feature_flag: "recommendations.semantic_match",
    local_mode: "deterministic rules ranker and OpenAI-compatible fallback if configured",
    env_groups: [["AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT"], ["OPENAI_API_KEY"]]
  },
  {
    key: "azure-ai-search",
    name: "Azure AI Search",
    category: "AI",
    adapter_contract: "IVectorSearchProvider",
    feature_flag: "recommendations.semantic_match",
    local_mode: "SQL lexical semantic-search fallback",
    env_groups: [["AZURE_AI_SEARCH_ENDPOINT", "AZURE_AI_SEARCH_API_KEY", "AZURE_AI_SEARCH_INDEX"]]
  },
  {
    key: "power-bi",
    name: "Power BI",
    category: "Analytics",
    adapter_contract: "IAnalyticsExportProvider",
    feature_flag: "analytics.powerbi",
    local_mode: "SQL reports and CSV-ready export data",
    env_groups: [["POWERBI_TENANT_ID", "POWERBI_CLIENT_ID", "POWERBI_CLIENT_SECRET", "POWERBI_WORKSPACE_ID"]]
  }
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

  if (providerKey === "azure-openai") {
    return db.prepare(`
      SELECT created_at, status, error_code
      FROM provider_call_logs
      WHERE tenant_id = ? AND provider_key IN ('azure-openai', 'openai')
      ORDER BY created_at DESC
      LIMIT 1
    `).get(tenantId);
  }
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
    const configured = configuredByAnyGroup(env, provider.env_groups);
    const dbRow = providerDbRow(db, tenantId, provider.key);
    const lastCall = latestCall(db, tenantId, provider.key);
    const enabled = featureEnabled(db, tenantId, provider.feature_flag);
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
