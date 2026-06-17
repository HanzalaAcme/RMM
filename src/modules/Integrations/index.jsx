import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Database, Link2 } from "lucide-react";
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
  email: { label: "SMTP", logo: "/brands/smtp-mark.svg", tone: "slate" },
  neon: { label: "Neon", logo: "/brands/neon.svg", tone: "green" },
  docusign: { label: "DocuSign", logo: "/brands/docusign-mark.svg", tone: "gold" },
  twilio: { label: "Twilio", logo: "/brands/twilio-mark.svg", tone: "red" },
  entra: { label: "Microsoft", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "external-id": { label: "Microsoft", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "graph-calendar": { label: "Microsoft Graph", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "graph-teams": { label: "Microsoft Teams", logo: "/brands/microsoft-mark.svg", tone: "neutral" },
  "azure-blob": { label: "Azure", logo: "/brands/azure-mark.svg", tone: "blue" },
  "service-bus": { label: "Azure", logo: "/brands/azure-mark.svg", tone: "blue" },
  "application-insights": { label: "Azure", logo: "/brands/azure-mark.svg", tone: "blue" },
  "assessment-provider": { label: "Assessment", logo: "/brands/assessment-mark.svg", tone: "violet" },
  "azure-ai-search": { label: "Azure AI", logo: "/brands/azure-mark.svg", tone: "blue" },
  "azure-openai": { label: "Azure OpenAI", logo: "/brands/azure-mark.svg", tone: "blue" },
  smtp: { label: "SMTP", logo: "/brands/smtp-mark.svg", tone: "slate" }
};

const configGuideMap = {
  openai: {
    title: "OpenAI setup required",
    paragraph: "Provide a project API key and enable the runtime flag so live AI explanations, recommendations, and optimizers can replace the local deterministic fallback.",
    items: ["OPENAI_API_KEY", "Optional model override", "OPENAI_ENABLED=true for live mode"]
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
  entra: {
    title: "Microsoft Entra ID setup required",
    paragraph: "Staff identity needs tenant, client, and secret configuration so authenticated users can sign in through the enterprise identity provider.",
    items: ["Tenant id", "Client id", "Client secret"]
  },
  "external-id": {
    title: "Microsoft Entra External ID setup required",
    paragraph: "Candidate-facing identity flows need an external identity app configuration before OTP or delegated sign-in can be handled through Microsoft.",
    items: ["Tenant and policy context", "Client id", "Client secret"]
  },
  "graph-calendar": {
    title: "Microsoft Graph Calendar setup required",
    paragraph: "Calendar synchronization depends on Graph app credentials and the appropriate scheduling permissions before live interview slots can be written to calendars.",
    items: ["Graph application credentials", "Calendar permissions", "Validated service principal"]
  },
  "graph-teams": {
    title: "Microsoft Graph Teams setup required",
    paragraph: "Teams meeting creation requires Graph credentials plus meeting permissions before the platform can generate live interview links.",
    items: ["Graph application credentials", "Online meeting permissions", "Validated tenant consent"]
  },
  "azure-blob": {
    title: "Azure Blob Storage setup required",
    paragraph: "Document storage needs a storage account connection plus target container before CVs, letters, and evidence can be saved in a live document store.",
    items: ["Connection string", "Container name", "Storage account access"]
  },
  "service-bus": {
    title: "Azure Service Bus setup required",
    paragraph: "Asynchronous workflow events need a service bus namespace and queue configuration before background messaging can leave the application safely.",
    items: ["Namespace connection string", "Queue or topic name", "Send permission"]
  },
  "application-insights": {
    title: "Application Insights setup required",
    paragraph: "Observability requires a connection string so traces, exceptions, and operational telemetry can be written to Azure monitoring.",
    items: ["Connection string", "Instrumentation enabled", "Runtime export on"]
  },
  "assessment-provider": {
    title: "Assessment provider setup required",
    paragraph: "Assessment workflows need a live external provider connection or approved internal adapter before tests can be assigned to candidates.",
    items: ["Provider endpoint", "API credential", "Assignment callback handling"]
  },
  "azure-ai-search": {
    title: "Azure AI Search setup required",
    paragraph: "Semantic search features need a search service, index, and access key before recruiter search can run on live profile data.",
    items: ["Service endpoint", "Search key", "Provisioned index"]
  },
  "azure-openai": {
    title: "Azure OpenAI setup required",
    paragraph: "Azure-hosted model routing needs an endpoint, deployment name, and key before live enterprise AI calls can be routed through Azure.",
    items: ["Endpoint", "Deployment name", "API key"]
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

export default function IntegrationsModule({ data, loading, search }) {
  const [neonTest, setNeonTest] = useState(null);
  const [testingNeon, setTestingNeon] = useState(false);
  const [twilioTest, setTwilioTest] = useState(null);
  const [testingTwilio, setTestingTwilio] = useState(false);
  const [selectedReadinessKey, setSelectedReadinessKey] = useState("production");
  const [selectedRuntimeKey, setSelectedRuntimeKey] = useState("openai");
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
      key: "openai",
      eyebrow: "AI",
      title: "OpenAI",
      status: runtime.openai?.configured ? "Active" : "Configuration required",
      copy: runtime.openai?.configured
        ? `Model routing is ready. The current model is ${runtime.openai.model}.`
        : "Add OPENAI_API_KEY to enable live AI explanations, optimizers, and assistant features.",
      paragraph: runtime.openai?.configured
        ? "This adapter powers AI-assisted summaries, recommendations, and explainers. It is designed to layer onto the local deterministic fallback rather than replace the software’s core workflow safety."
        : "The software continues to run with local deterministic AI-style analysis when the OpenAI key is missing. Enabling the provider upgrades those experiences to live model-backed responses.",
      facts: [
        { label: "Configured", value: runtime.openai?.configured ? "Yes" : "No" },
        { label: "Model", value: runtime.openai?.model || "Not set" },
        { label: "Fallback", value: "Local deterministic analysis remains available" }
      ]
    },
    {
      key: "email",
      eyebrow: "Messaging",
      title: "Email SMTP",
      status: runtime.email?.configured ? "Active" : "Configuration required",
      copy: runtime.email?.configured
        ? `Email delivery is configured from ${runtime.email.from}.`
        : "SMTP settings are required for OTP, signature fallback, and applicant communications.",
      paragraph: runtime.email?.configured
        ? "This adapter handles core operational messaging, including one-time passwords, notifications, and non-DocuSign fallback delivery. It is a key dependency for live recruiter and candidate communication."
        : "Without SMTP, the product can still record workflow actions locally, but candidate-facing and staff-facing emails cannot be delivered from the platform.",
      facts: [
        { label: "Configured", value: runtime.email?.configured ? "Yes" : "No" },
        { label: "From address", value: runtime.email?.from || "Not set" },
        { label: "Use case", value: "OTP, alerts, signature fallback, applicant emails" }
      ]
    },
    {
      key: "neon",
      eyebrow: "Database",
      title: "Neon Postgres",
      status: neonTest?.connected ? "Active" : runtime.neon?.configured ? "Configured" : "Configuration required",
      copy: neonTest?.connected
        ? `${neonTest.database} responded in ${neonTest.latency_ms} ms.`
        : runtime.neon?.configured
          ? "The connection string is saved. Run a live check before schema or migration work."
          : "DATABASE_URL is required before the application can use Neon Postgres.",
      paragraph: runtime.neon?.configured
        ? "Neon provides the live SQL store for enterprise records, workflow state, and auditability. The test confirms reachability only; it does not modify business data."
        : "This environment is not wired to Neon yet. Until it is configured, the software cannot rely on Neon-backed persistence for live enterprise use.",
      facts: [
        { label: "Configured", value: runtime.neon?.configured ? "Yes" : "No" },
        { label: "Live test", value: neonTest?.connected ? "Reachable" : "Not yet run" },
        { label: "Latency", value: neonTest?.connected ? `${neonTest.latency_ms} ms` : "Not available" }
      ],
      action: {
        label: testingNeon ? "Testing" : "Test connection",
        onClick: testNeon,
        disabled: testingNeon || !runtime.neon?.configured
      }
    },
    {
      key: "docusign",
      eyebrow: "E-signature",
      title: "DocuSign",
      status: runtime.docusign?.configured ? "Active" : "Configuration required",
      copy: runtime.docusign?.configured
        ? "Sandbox credentials are ready for offer envelopes."
        : "DocuSign app credentials are required for live signature envelopes.",
      paragraph: runtime.docusign?.configured
        ? "DocuSign supports offer signature workflows and envelope tracking. The software can record requests locally even before a live signature provider is attached, but live signing depends on this adapter."
        : "When DocuSign is not configured, signature requests can still be logged and fall back to local workflow handling, but the recipient will not receive a live DocuSign envelope.",
      facts: [
        { label: "Configured", value: runtime.docusign?.configured ? "Yes" : "No" },
        { label: "Mode", value: runtime.docusign?.configured ? "Sandbox or production app" : "Not set" },
        { label: "Use case", value: "Offer envelope creation and signature tracking" }
      ]
    },
    {
      key: "twilio",
      eyebrow: "Messaging",
      title: "Twilio",
      status: twilioTest?.connected ? "Active" : runtime.twilio?.configured ? runtime.twilio.mode || "Configured" : "Configuration required",
      copy: twilioTest?.connected
        ? `The account responded in ${twilioTest.latency_ms} ms.`
        : runtime.twilio?.configured
          ? `SMS and WhatsApp credentials are loaded in ${runtime.twilio.mode || "sandbox"} mode. The validation checks the account only and does not send a message.`
          : "Add the Twilio SID, auth token, and sender number to enable SMS or WhatsApp delivery.",
      paragraph: runtime.twilio?.configured
        ? "Twilio extends recruiter and candidate communication beyond email. In sandbox mode, the software validates connectivity safely before full production messaging is enabled."
        : "Without Twilio, the platform can still run email and workflow logic, but SMS- and WhatsApp-based nudges remain unavailable.",
      facts: [
        { label: "Configured", value: runtime.twilio?.configured ? "Yes" : "No" },
        { label: "Mode", value: runtime.twilio?.mode || "Not set" },
        { label: "Live test", value: twilioTest?.connected ? "Reachable" : "Not yet run" }
      ],
      action: {
        label: testingTwilio ? "Testing" : "Test Twilio",
        onClick: testTwilio,
        disabled: testingTwilio || !runtime.twilio?.configured
      }
    }
  ]), [runtime, neonTest, testingNeon, twilioTest, testingTwilio]);

  const selectedReadiness = readinessCards?.[selectedReadinessKey] || null;
  const SelectedReadinessIcon = selectedReadiness?.icon || CheckCircle2;
  const selectedRuntime = runtimeCards.find((card) => card.key === selectedRuntimeKey) || runtimeCards[0];
  const selectedProvider = providers.find((provider) => provider.provider_key === selectedProviderKey) || providers[0] || null;
  const selectedGuide = selectedProvider ? configGuideFor(selectedProvider.provider_key) : null;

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
      setNeonTest(await api("/api/integrations/neon/test", { method: "POST", body: JSON.stringify({}) }));
    } catch (err) {
      setNeonTest({ connected: false, error: err.message });
    } finally {
      setTestingNeon(false);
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
              <span>Admin readiness</span>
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
      <div className="integration-grid runtime-grid" id={readinessSummary ? undefined : "provider-readiness"} data-action-target={readinessSummary ? undefined : "provider-readiness"} tabIndex={readinessSummary ? undefined : -1}>
        {runtimeCards.map((card) => (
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
        </section>
      )}
      <div className="integration-grid">
        {providers.map((provider) => (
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

