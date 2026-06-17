import { useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function compactSourceTag(value = "") {
  const parts = String(value).split(":").filter(Boolean);
  return parts.length > 1 ? parts.slice(-2).join(":") : value || "Not set";
}

function providerPostingUrl(posting) {
  const rawUrl = String(posting?.url || "").trim();
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const role = encodeURIComponent(posting?.requisition_title || "recruitment");
  const location = encodeURIComponent([posting?.city, posting?.country].filter(Boolean).join(", "));
  const channel = String(posting?.channel || "").toLowerCase();
  if (channel.includes("linkedin")) return `https://www.linkedin.com/jobs/search/?keywords=${role}&location=${location}`;
  if (channel.includes("bayt")) return `https://www.bayt.com/en/international/jobs/?q=${role}&location=${location}`;
  if (channel.includes("career")) return `${window.location.origin}/#careers`;
  return `${window.location.origin}/app/job-postings/${posting?.id || ""}#provider-page`;
}

function openProviderPosting(posting, onNavigate) {
  const target = providerPostingUrl(posting);
  const opened = window.open(target, "_blank", "noopener,noreferrer");
  if (!opened) {
    if (target.startsWith(window.location.origin)) onNavigate?.(target.replace(window.location.origin, ""));
    else window.location.href = target;
  }
}

function PostingQueueCard({ posting, selected, onSelect, onPublish, onAction, onNavigate }) {
  return (
    <article className={`posting-queue-card${selected ? " selected" : ""}`}>
      <button className="posting-queue-main" type="button" onClick={() => onSelect(posting.id)}>
        <div>
          <span className="posting-eyebrow">{posting.req_code}</span>
          <strong>{posting.requisition_title}</strong>
          <small>{posting.department} - {posting.city}, {posting.country}</small>
        </div>
        <div className="posting-channel-block">
          <span>{posting.channel}</span>
          <small>{posting.locale}</small>
        </div>
        <div className="posting-tag-block">
          <span>Source tag</span>
          <strong title={posting.source_tag}>{compactSourceTag(posting.source_tag)}</strong>
        </div>
      </button>
      <div className="posting-card-actions">
        <span className="posting-card-state">
          <StatusPill value={posting.status} />
          <small>{formatDate(posting.posted_at)}</small>
        </span>
        {posting.channel === "Career Site" && posting.status !== "Published" && (
          <button className="small-action" type="button" onClick={() => onPublish(posting)}>Publish</button>
        )}
        <button className="small-action" type="button" onClick={() => onAction(posting, "sync")}>Sync provider</button>
        <button className="small-action ghost-action" type="button" onClick={() => onNavigate?.(`/app/job-postings/${posting.id}`)}>Details</button>
        {posting.status === "Published" && (
          <button className="small-action ghost-action" type="button" onClick={() => onAction(posting, "withdraw")}>Withdraw</button>
        )}
      </div>
    </article>
  );
}

export default function JobPostingsModule({ data, loading, search, onPublish, onAction, onEditRequisition, onRepostRequisition, onNavigate }) {
  const [selectedPostingId, setSelectedPostingId] = useState(null);
  const [busyAction, setBusyAction] = useState("");
  const [lastProviderAction, setLastProviderAction] = useState(data?.last_action || null);
  const [providerNotice, setProviderNotice] = useState("");
  const postings = (data?.postings || []).filter((posting) => {
    const haystack = `${posting.req_code} ${posting.requisition_title} ${posting.channel} ${posting.status} ${posting.department} ${posting.country}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const selectedPosting = postings.find((posting) => posting.id === selectedPostingId) || postings[0] || null;

  useEffect(() => {
    if (!selectedPosting && postings[0]) setSelectedPostingId(postings[0].id);
  }, [postings, selectedPosting]);

  useEffect(() => {
    if (window.location.hash !== "#provider-sync") return;
    const syncSection = document.getElementById("provider-sync");
    if (!syncSection) return;
    const timer = window.setTimeout(() => {
      syncSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [selectedPosting?.id, lastProviderAction?.checked_at]);

  useEffect(() => {
    if (!providerNotice) return undefined;
    const timer = window.setTimeout(() => setProviderNotice(""), 2400);
    return () => window.clearTimeout(timer);
  }, [providerNotice]);

  async function runPostingAction(posting, action) {
    setBusyAction(`${action}-${posting.id}`);
    try {
      const result = await onAction(posting, action);
      setLastProviderAction(result?.last_action || {
        posting_id: posting.id,
        action,
        checked_at: new Date().toISOString(),
        summary: `${action} request completed for ${posting.channel}.`
      });
      if (action === "sync") {
        setProviderNotice(`${posting.channel} provider page synced for ${posting.requisition_title}.`);
      }
    } finally {
      setBusyAction("");
    }
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Sourcing channels"
        title="Job Postings"
        description="Manage channel publishing, posting localization, source tags, expiry status, and job-board adapter readiness."
      />
      {providerNotice && <div className="success-banner module-feedback floating-workflow-toast" role="status">{providerNotice}</div>}
      <div className="job-postings-workspace">
        <section className="panel posting-queue-panel" id="posting-queue" data-action-target="posting-queue" tabIndex={-1}>
          <div className="panel-heading">
            <div>
              <span>Publishing queue</span>
              <h2>Channel postings</h2>
            </div>
            <StatusPill value={loading ? "Pending" : `${postings.length} postings`} />
          </div>
          {postings.length === 0 ? (
            <EmptyModule
              icon={Megaphone}
              title="No job postings yet"
              copy="Approved requisitions will create draft postings for career site, internal jobs, LinkedIn, Bayt, and agency channels."
            />
          ) : (
            <div className="posting-queue-list">
              {postings.map((posting) => (
                <PostingQueueCard
                  key={posting.id}
                  posting={posting}
                  selected={selectedPosting?.id === posting.id}
                  onSelect={setSelectedPostingId}
                  onPublish={onPublish}
                  onAction={runPostingAction}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          )}
        </section>
        {selectedPosting && (
          <OperationalRecordPanel
            title={selectedPosting.requisition_title}
            subtitle={`${selectedPosting.req_code} - ${selectedPosting.channel}`}
            status={selectedPosting.status}
            metrics={[
              { label: "Locale", value: selectedPosting.locale },
              { label: "City", value: selectedPosting.city },
              { label: "Country", value: selectedPosting.country },
              { label: "Published", value: formatDate(selectedPosting.posted_at) }
            ]}
            sections={[
              { title: "Posting metadata", rows: [
                { label: "Source tag", value: selectedPosting.source_tag },
                { label: "Posting URL", value: selectedPosting.url || "Not published yet" },
                { label: "Department", value: selectedPosting.department },
                { label: "Channel", value: selectedPosting.channel }
              ] },
              {
                title: "Linked requisition",
                copy: "This posting inherits title, location, hiring ownership, budget rules, and approval state from the linked requisition. Update the requisition first when the business requirement changes.",
                rows: [
                  { label: "Requisition code", value: selectedPosting.req_code },
                  { label: "Requisition title", value: selectedPosting.requisition_title },
                  { label: "Status", value: selectedPosting.requisition_status || "Open" },
                  { label: "Target start", value: formatDate(selectedPosting.target_start_date) }
                ]
              },
              { title: "Provider posting page", rows: [
                { label: "Resolved page", value: providerPostingUrl(selectedPosting) },
                { label: "Destination", value: selectedPosting.url ? "Configured provider URL" : `${selectedPosting.channel} search/handoff until the live provider URL is wired` },
                { label: "Behavior", value: "Opens in a new tab so HR can verify the live posting without leaving RMM" }
              ] },
              ...(lastProviderAction?.posting_id === selectedPosting.id ? [{
                id: "provider-sync",
                title: "Provider sync result",
                rows: [
                  { label: "Action", value: lastProviderAction.action?.replaceAll("_", " ") || "Sync" },
                  { label: "Mode", value: lastProviderAction.provider_mode || "Local adapter/outbox" },
                  { label: "Checked", value: formatDate(lastProviderAction.checked_at) },
                  { label: "Outcome", value: lastProviderAction.summary || "Provider refresh request was recorded." }
                ]
              }] : []),
              { title: "Publishing guidance", copy: selectedPosting.status === "Published" ? "This posting is live. Sync to refresh provider state or withdraw if the role should stop accepting applications." : "This posting is draft/queued. Publish when approval and content review are ready." }
            ]}
            actions={[
              ...(selectedPosting.channel === "Career Site" && selectedPosting.status !== "Published" ? [{ label: "Publish", onClick: () => onPublish(selectedPosting) }] : []),
              { label: busyAction === `sync-${selectedPosting.id}` ? "Syncing" : "Sync provider", onClick: () => runPostingAction(selectedPosting, "sync"), disabled: Boolean(busyAction) },
              { label: "Edit requisition", ghost: true, onClick: () => onEditRequisition?.(selectedPosting.requisition_id) },
              { label: "Repost requisition", ghost: true, onClick: () => onRepostRequisition?.(selectedPosting.requisition_id) },
              { label: "Open posting page", ghost: true, onClick: () => openProviderPosting(selectedPosting, onNavigate) },
              ...(selectedPosting.status === "Published" ? [{ label: "Withdraw", ghost: true, disabled: Boolean(busyAction), onClick: () => runPostingAction(selectedPosting, "withdraw") }] : [])
            ]}
            className="posting-detail-panel"
          />
        )}
      </div>
      <section className="panel module-note posting-policy-panel">
        <h2>Publishing policy</h2>
        <p>Posting requests are routed through the backend outbox and require approved requisitions, localized content review, and provider-specific adapter configuration.</p>
      </section>
    </>
  );
}
