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

function postingQueueTime(posting) {
  const value = posting?.updated_at || posting?.posted_at || posting?.created_at || posting?.expires_at;
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

function lines(value) {
  return String(value || "").split("\n").map((item) => item.trim()).filter(Boolean);
}

function PostingPlanner({ data, onPlan, onSaveDraft, onPublish }) {
  const requisitions = data?.eligible_requisitions || [];
  const [requisitionId, setRequisitionId] = useState("");
  const [channels, setChannels] = useState([]);
  const [locale, setLocale] = useState("en");
  const [planTitle, setPlanTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [editingId, setEditingId] = useState("");
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const requisition = requisitions.find((item) => String(item.id) === String(requisitionId));
  const editablePostings = (data?.postings || []).filter((item) => String(item.requisition_id) === String(requisitionId) && item.status !== "Published");
  const editing = editablePostings.find((item) => String(item.id) === String(editingId));

  useEffect(() => {
    if (!requisition) { setChannels([]); setPlanTitle(""); setJobDescription(""); return; }
    setChannels(requisition.channel_recommendations.filter((item) => item.recommended).map((item) => item.channel));
    setPlanTitle(requisition.title || "");
    setJobDescription(requisition.jd_summary || "");
  }, [requisitionId]);

  useEffect(() => {
    if (!editing) { setDraft(null); return; }
    const content = editing.content || {};
    setDraft({
      locale: editing.locale || "en",
      expires_at: editing.expires_at ? new Date(editing.expires_at).toISOString().slice(0, 10) : "",
      title: content.title || "", summary: content.summary || "", location: content.location || "",
      responsibilities: (content.responsibilities || []).join("\n"), requirements: (content.requirements || []).join("\n"),
      preferred_qualifications: (content.preferred_qualifications || []).join("\n"), benefits: (content.benefits || []).join("\n"),
      show_salary: Boolean(content.show_salary)
    });
  }, [editingId, editing?.content_json]);

  async function createPlan() {
    if (!requisitionId || channels.length === 0) return;
    setBusy(true);
    try {
      const result = await onPlan({ requisition_id: Number(requisitionId), channels, locale, title: planTitle, job_description: jobDescription });
      const first = (result?.postings || []).find((item) => String(item.requisition_id) === String(requisitionId) && channels.includes(item.channel));
      if (first) setEditingId(first.id);
    } finally { setBusy(false); }
  }

  async function saveDraft() {
    if (!editing || !draft) return;
    const original = editing.content || {};
    setBusy(true);
    try {
      await onSaveDraft(editing, {
        locale: draft.locale,
        expires_at: draft.expires_at ? new Date(`${draft.expires_at}T23:59:59.000Z`).toISOString() : null,
        content: { ...original, title: draft.title, summary: draft.summary, location: draft.location,
          responsibilities: lines(draft.responsibilities), requirements: lines(draft.requirements),
          preferred_qualifications: lines(draft.preferred_qualifications), benefits: lines(draft.benefits), show_salary: draft.show_salary }
      });
    } finally { setBusy(false); }
  }

  return <section className="panel posting-planner-panel">
    <div className="panel-heading"><div><span>Publishing planner</span><h2>Choose destinations and prepare the job</h2></div><StatusPill value="Approval controlled" /></div>
    <div className="posting-plan-controls">
      <label>Approved requisition<select value={requisitionId} onChange={(event) => { setRequisitionId(event.target.value); setEditingId(""); }}><option value="">Select an open requisition</option>{requisitions.map((item) => <option key={item.id} value={item.id}>{item.req_code} — {item.title}</option>)}</select></label>
      <label>Primary language<select value={locale} onChange={(event) => setLocale(event.target.value)}><option value="en">English</option><option value="ar">Arabic</option></select></label>
    </div>
    {requisition && <div className="posting-plan-copy">
      <label>Public job title<input value={planTitle} onChange={(event) => setPlanTitle(event.target.value)} placeholder="Job title shown to candidates" /></label>
      <label>Job description<textarea rows="7" value={jobDescription} onChange={(event) => setJobDescription(event.target.value)} placeholder="Describe the role, responsibilities, team, and opportunity" /></label>
    </div>}
    {requisition && <><div className="posting-provider-heading"><span>Posting providers</span><h3>Select where this job should be prepared</h3><p>You can prepare copy for every provider. Providers without a live connection remain selectable, but publishing stays disabled until their adapter is configured.</p></div><div className="posting-channel-picker">{requisition.channel_recommendations.map((item) => <label key={item.channel} className={`posting-channel-option ${item.provider.status}`}>
      <input type="checkbox" checked={channels.includes(item.channel)} onChange={() => setChannels((current) => current.includes(item.channel) ? current.filter((value) => value !== item.channel) : [...current, item.channel])} />
      <span><strong>{item.channel}{item.recommended ? " · Recommended" : ""}</strong><small>{item.reason}</small><small>{item.provider.label}</small></span>
    </label>)}</div></>}
    <div className="posting-plan-actions"><button type="button" className="primary-action" disabled={busy || !requisitionId || channels.length === 0 || planTitle.trim().length < 3 || jobDescription.trim().length < 20} onClick={createPlan}>{busy ? "Preparing…" : "Create provider drafts"}</button></div>
    {editablePostings.length > 0 && <div className="posting-copy-editor">
      <label>Channel draft<select value={editingId} onChange={(event) => setEditingId(event.target.value)}><option value="">Choose a draft to edit</option>{editablePostings.map((item) => <option key={item.id} value={item.id}>{item.channel} · {item.locale}</option>)}</select></label>
      {editing && draft && <><div className="posting-provider-readiness"><StatusPill value={editing.provider_state?.status || "Draft"} /><span>{editing.provider_state?.label}</span></div>
        <div className="posting-editor-grid"><label>Public title<input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label><label>Location<input value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} /></label><label className="wide">Summary<textarea rows="4" value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} /></label><label>Requirements (one per line)<textarea rows="6" value={draft.requirements} onChange={(e) => setDraft({ ...draft, requirements: e.target.value })} /></label><label>Responsibilities (one per line)<textarea rows="6" value={draft.responsibilities} onChange={(e) => setDraft({ ...draft, responsibilities: e.target.value })} /></label><label>Preferred qualifications<textarea rows="4" value={draft.preferred_qualifications} onChange={(e) => setDraft({ ...draft, preferred_qualifications: e.target.value })} /></label><label>Benefits<textarea rows="4" value={draft.benefits} onChange={(e) => setDraft({ ...draft, benefits: e.target.value })} /></label><label>Expiry date<input type="date" value={draft.expires_at} onChange={(e) => setDraft({ ...draft, expires_at: e.target.value })} /></label><label className="posting-checkbox"><input type="checkbox" checked={draft.show_salary} onChange={(e) => setDraft({ ...draft, show_salary: e.target.checked })} /> Show approved salary range</label></div>
        <div className="posting-plan-actions"><button className="small-action" type="button" disabled={busy || draft.title.trim().length < 3 || draft.summary.trim().length < 20 || lines(draft.requirements).length === 0} onClick={saveDraft}>Save channel copy</button><button data-action-tone="approve" className="primary-action" type="button" disabled={busy || !editing.provider_state?.publishable} onClick={() => onPublish(editing)}>Publish {editing.channel}</button>{!editing.provider_state?.publishable && <small>{editing.provider_state?.label}. The draft is retained for handoff; RMM will not claim it is live.</small>}</div>
      </>}
    </div>}
  </section>;
}

function PostingQueueCard({ posting, selected, onOpen, onPublish, onAction, onNavigate }) {
  function removePosting() {
    if (!window.confirm(`Remove the ${posting.channel} posting for ${posting.requisition_title}? The requisition and candidate history will be preserved.`)) return;
    onAction(posting, "remove");
  }
  return (
    <article className={`posting-queue-card${selected ? " selected" : ""}`}>
      <button className="posting-queue-main" type="button" onClick={() => onOpen(posting)}>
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
          <button data-action-tone="approve" className="small-action" type="button" onClick={() => onPublish(posting)}>Publish</button>
        )}
        <button className="small-action" type="button" onClick={() => onAction(posting, "sync")}>Sync provider</button>
        <button className="small-action ghost-action" type="button" onClick={() => onOpen(posting)}>Details</button>
        {posting.status === "Published" && (
          <button className="small-action ghost-action" type="button" onClick={() => onAction(posting, "withdraw")}>Withdraw</button>
        )}
        <button data-action-tone="reject" className="small-action danger-action" type="button" onClick={removePosting}>Remove posting</button>
      </div>
    </article>
  );
}

function PostingDetailPanel({ posting, lastProviderAction, busyAction, onPublish, onAction, onEditRequisition, onRepostRequisition, onNavigate }) {
  if (!posting) return null;
  const actionBusy = Boolean(busyAction);
  return (
    <OperationalRecordPanel
      className="posting-detail-panel posting-record-panel posting-detail-page-panel"
      title={posting.requisition_title}
      subtitle={`${posting.req_code} - ${posting.channel}`}
      status={posting.status}
      metrics={[
        { label: "Locale", value: posting.locale },
        { label: "City", value: posting.city },
        { label: "Country", value: posting.country },
        { label: "Published", value: formatDate(posting.posted_at) }
      ]}
      sections={[
        {
          title: "Overview",
          copy: `${posting.requisition_title} is prepared for ${posting.channel} as part of the approved sourcing plan for ${posting.city}, ${posting.country}. This posting should stay linked to ${posting.req_code} so applications, source tags, provider syncs, and candidate attribution remain traceable through the recruitment workflow.`
        },
        { title: "Posting metadata", variant: "stackedFacts", rows: [
          { label: "Source tag", value: posting.source_tag },
          { label: "Posting URL", value: posting.url || "Not published yet" },
          { label: "Department", value: posting.department },
          { label: "Channel", value: posting.channel }
        ] },
        {
          title: "Linked requisition",
          variant: "stackedFacts",
          copy: "This posting inherits title, location, hiring ownership, budget rules, and approval state from the linked requisition. Update the requisition first when the business requirement changes.",
          rows: [
            { label: "Requisition code", value: posting.req_code },
            { label: "Requisition title", value: posting.requisition_title },
            { label: "Status", value: posting.requisition_status || "Open" },
            { label: "Target start", value: formatDate(posting.target_start_date) }
          ]
        },
        { title: "Provider posting page", variant: "stackedFacts", rows: [
          { label: "Resolved page", value: providerPostingUrl(posting) },
          { label: "Destination", value: posting.url ? "Configured provider URL" : `${posting.channel} search/handoff until the live provider URL is wired` },
          { label: "Behavior", value: "Opens in a new tab so HR can verify the live posting without leaving RMM" }
        ] },
        ...(lastProviderAction?.posting_id === posting.id ? [{
          id: "provider-sync",
          title: "Provider sync result",
          variant: "stackedFacts",
          rows: [
            { label: "Action", value: lastProviderAction.action?.replaceAll("_", " ") || "Sync" },
            { label: "Mode", value: lastProviderAction.provider_mode || "Local adapter/outbox" },
            { label: "Checked", value: formatDate(lastProviderAction.checked_at) },
            { label: "Outcome", value: lastProviderAction.summary || "Provider refresh request was recorded." }
          ]
        }] : []),
        {
          title: "AI recommendation",
          copy: posting.status === "Published"
            ? "Keep the posting live while candidate flow is healthy. If applications slow down, refresh the provider sync and compare source quality against the requisition pipeline before reposting."
            : "Review the linked requisition and publish this posting once the role content, location, language, and source tag are ready for candidate acquisition."
        }
      ]}
      actions={[
        ...(posting.channel === "Career Site" && posting.status !== "Published" ? [{ label: "Publish", onClick: () => onPublish(posting) }] : []),
        { label: busyAction === `sync-${posting.id}` ? "Syncing" : "Sync provider", onClick: () => onAction(posting, "sync"), disabled: actionBusy },
        { label: "Edit requisition", ghost: true, onClick: () => onEditRequisition?.(posting.requisition_id) },
        { label: "Repost requisition", ghost: true, onClick: () => onRepostRequisition?.(posting.requisition_id) },
        { label: "Open posting page", ghost: true, onClick: () => openProviderPosting(posting, onNavigate) },
        ...(posting.status === "Published" ? [{ label: "Withdraw", ghost: true, disabled: actionBusy, onClick: () => onAction(posting, "withdraw") }] : [])
      ]}
    />
  );
}

export default function JobPostingsModule({ data, loading, search, onPublish, onAction, onPlan, onSaveDraft, onEditRequisition, onRepostRequisition, onNavigate, detailId = null }) {
  const [selectedPostingId, setSelectedPostingId] = useState(null);
  const [busyAction, setBusyAction] = useState("");
  const [lastProviderAction, setLastProviderAction] = useState(data?.last_action || null);
  const [providerNotice, setProviderNotice] = useState("");
  const postings = (data?.postings || []).filter((posting) => {
    const haystack = `${posting.req_code} ${posting.requisition_title} ${posting.channel} ${posting.status} ${posting.department} ${posting.country}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  }).sort((a, b) => postingQueueTime(b) - postingQueueTime(a) || Number(b.id || 0) - Number(a.id || 0));
  const selectedPosting = postings.find((posting) => posting.id === selectedPostingId) || postings[0] || null;
  const routePosting = (data?.postings || []).find((posting) => Number(posting.id) === Number(detailId)) || null;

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

  function openPosting(posting) {
    setSelectedPostingId(posting.id);
    onNavigate?.(`/app/job-postings/${posting.id}`);
  }

  if (detailId) {
    return (
      <>
        <ModuleHeader
          eyebrow="Sourcing record"
          title="Job Posting Detail"
          description="Review the complete channel posting, source attribution, linked requisition context, provider sync state, and publishing actions."
          action={<button className="small-action ghost-action" type="button" onClick={() => onNavigate?.("/app/job-postings")}>Back to postings</button>}
        />
        {providerNotice && <div className="success-banner module-feedback floating-workflow-toast" role="status">{providerNotice}</div>}
        {routePosting ? (
          <div className="job-posting-detail-page">
            <PostingDetailPanel
              posting={routePosting}
              lastProviderAction={lastProviderAction}
              busyAction={busyAction}
              onPublish={onPublish}
              onAction={runPostingAction}
              onEditRequisition={onEditRequisition}
              onRepostRequisition={onRepostRequisition}
              onNavigate={onNavigate}
            />
          </div>
        ) : (
          <section className="panel">
            <EmptyModule icon={Megaphone} title="Posting not found" copy="This posting may have been withdrawn or filtered out of the current workspace data." />
          </section>
        )}
      </>
    );
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Sourcing channels"
        title="Job Postings"
        description="Manage channel publishing, posting localization, source tags, expiry status, and job-board adapter readiness."
      />
      {providerNotice && <div className="success-banner module-feedback floating-workflow-toast" role="status">{providerNotice}</div>}
      <PostingPlanner data={data} onPlan={onPlan} onSaveDraft={onSaveDraft} onPublish={onPublish} />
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
                  onOpen={openPosting}
                  onPublish={onPublish}
                  onAction={runPostingAction}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          )}
        </section>
      </div>
      <section className="panel module-note posting-policy-panel">
        <h2>Publishing movement</h2>
        <p>Approved requisitions create draft channel postings here. Publish sends the career-site record live, while provider sync records the latest adapter response for LinkedIn, Bayt, internal jobs, and agency channels. Withdraw closes the posting without deleting the requisition or its candidate history.</p>
      </section>
    </>
  );
}
