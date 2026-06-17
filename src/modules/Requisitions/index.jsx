import { useEffect, useState } from "react";
import { ArrowRight, BriefcaseBusiness, CalendarClock, Check, ClipboardList, FileSignature, Filter, ListChecks, Loader2, Pencil, Plus, Send, Sparkles, WalletCards, XCircle } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api } from "../../services/api.js";

const stageOrder = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];

function formatMoney(value, currency = "AED") {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value || 0);
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function StageStack({ counts }) {
  const max = Math.max(1, ...Object.values(counts || {}));
  return (
    <div className="stage-stack" aria-label="Pipeline stages">
      {stageOrder.slice(0, 6).map((stage) => (
        <div className="stage-stack-bar" key={stage} title={`${stage}: ${counts?.[stage] || 0}`}>
          <span className="stage-stack-track">
            <i style={{ height: `${Math.max(10, ((counts?.[stage] || 0) / max) * 32)}px` }} />
          </span>
          <small>{stage.replace("Pre-boarding", "Pre").replace("HM Review", "HM").replace("Screening", "Screen")}</small>
          <strong>{counts?.[stage] || 0}</strong>
        </div>
      ))}
    </div>
  );
}

function RequisitionApprovalQueue({ requisitions, selectedId, setSelectedId, setFilter, onNavigate, onApprovalDecision, busyApprovalId }) {
  const queued = requisitions
    .filter((req) => req.status === "Pending Approval" || Number(req.pending_approvals || 0) > 0)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  const oldest = queued[0];
  function showPendingOnly() {
    setFilter("Pending Approval");
    if (oldest?.id) setSelectedId(oldest.id);
    onNavigate?.("/app/requisitions?filter=Pending%20Approval");
    window.requestAnimationFrame(() => {
      document.getElementById("requisition-workbench")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
  return (
    <section className="panel requisition-queue-panel" id="requisition-approval-queue" data-action-target="requisition-approval-queue" tabIndex={-1}>
      <div className="panel-heading">
        <div>
          <span>Approval-routed demand</span>
          <h2>Requisitions queue</h2>
        </div>
        <button className="small-action" type="button" onClick={showPendingOnly} aria-label={`Show ${queued.length} pending approval requisitions`}>
          <Filter size={14} />
          Pending only
        </button>
      </div>
      <div className="requisition-queue-summary">
        <div>
          <span>Waiting</span>
          <strong>{queued.length}</strong>
        </div>
        <div>
          <span>Oldest routed</span>
          <strong>{oldest ? formatDate(oldest.created_at) : "None"}</strong>
        </div>
        <div>
          <span>Next owner</span>
          <strong>{oldest?.hiring_manager || "No approval hold"}</strong>
        </div>
      </div>
      {queued.length ? (
        <div className="requisition-queue-list" role="list" aria-label="Requisitions waiting for approval">
          {queued.map((req) => (
            <article
              className={cx("requisition-queue-row", selectedId === req.id && "selected")}
              key={req.id}
              role="listitem"
            >
              <button
                className="queue-row-open"
                type="button"
                onClick={() => {
                  setSelectedId(req.id);
                  onNavigate?.(`/app/requisitions/${req.id}`);
                }}
              >
                <span className="queue-icon"><ClipboardList size={17} /></span>
                <span className="queue-main">
                  <strong>{req.req_code} - {req.title}</strong>
                  <small>{req.department} - {req.city}, {req.country}</small>
                </span>
                <span className="queue-owner">
                  <small>Approval owner</small>
                  <strong>{req.hiring_manager}</strong>
                </span>
              </button>
              <div className="queue-meta">
                <StatusPill value={req.sla_health || "Approval Hold"} />
                <small>{req.pending_approvals || 0}/{(req.approval_route || []).length || 3} pending steps</small>
              </div>
              <div className="queue-actions" aria-label={`Approval actions for ${req.req_code}`}>
                <button className="small-action approve-action" type="button" onClick={() => onApprovalDecision(req.id, "Approved")} disabled={busyApprovalId === req.id}>
                  {busyApprovalId === req.id ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
                  Approve
                </button>
                <button className="small-action ghost-action" type="button" onClick={() => onApprovalDecision(req.id, "Rejected")} disabled={busyApprovalId === req.id}>
                  <XCircle size={14} />
                  Send back
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="muted-copy queue-empty">No requisitions are waiting for approval. New routed requisitions will appear here immediately.</p>
      )}
    </section>
  );
}

function RequisitionTable({ requisitions, selectedId, setSelectedId, search, filter, setFilter, onNavigate }) {
  const filtered = requisitions.filter((req) => {
    const haystack = `${req.req_code} ${req.title} ${req.department} ${req.country} ${req.required_skills?.join(" ")}`.toLowerCase();
    const searchMatch = haystack.includes(search.toLowerCase());
    const filterMatch = filter === "All" || req.status === filter || req.sla_health === filter;
    return searchMatch && filterMatch;
  });
  return (
    <section className="panel requisition-panel" id="requisition-workbench" data-action-target="requisition-workbench" tabIndex={-1}>
      <div className="panel-heading">
        <div>
          <span>Hiring demand</span>
          <h2>Requisition workbench</h2>
        </div>
        <label className="filter-control">
          <Filter size={15} />
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            {["All", "Open", "Pending Approval", "At Risk", "Approval Hold"].map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="table-wrap">
        <table className="requisition-workbench-table">
          <thead>
            <tr>
              <th>Req</th>
              <th>Role</th>
              <th>Location</th>
              <th>HM</th>
              <th>Pipeline</th>
              <th>Budget</th>
              <th>SLA</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((req) => (
              <tr key={req.id} className={selectedId === req.id ? "selected" : ""} onClick={() => setSelectedId(req.id)}>
                <td><strong>{req.req_code}</strong><span>{req.openings - req.filled_openings} open</span></td>
                <td><strong>{req.title}</strong><span>{req.department} - {req.grade}</span></td>
                <td>{req.city}<span>{req.country}</span></td>
                <td>{req.hiring_manager}<span>{req.recruiter}</span></td>
                <td><StageStack counts={req.stage_counts} /></td>
                <td>{formatMoney(req.budget_max, req.currency)}<span>{req.currency}</span></td>
                <td><StatusPill value={req.sla_health} /><span>{req.days_open} days open</span></td>
                <td><StatusPill value={req.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ApprovalRoute({ approvals }) {
  return (
    <div className="approval-route">
      {approvals?.map((approval) => (
        <div key={approval.id} className="approval-step">
          <span className={cx("step-dot", approval.status.toLowerCase().replace(" ", "-"))}>{approval.step_order}</span>
          <div>
            <strong>{approval.approver_role}</strong>
            <small>{approval.approver_name || "Matrix assignment"} - {approval.status}</small>
          </div>
        </div>
      ))}
    </div>
  );
}

function CandidateRow({ app, interviews = [], offers = [], onAdvance, onSchedule, onOffer, onNavigate, actionBusy }) {
  const transitions = app.allowed_transitions || [];
  const currentStageIndex = stageOrder.indexOf(app.stage);
  const forwardTransition = transitions
    .filter((transition) => stageOrder.indexOf(transition.target_stage) > currentStageIndex)
    .sort((left, right) => stageOrder.indexOf(left.target_stage) - stageOrder.indexOf(right.target_stage))[0] || null;
  const canSchedule = app.stage === "Interview" || transitions.some((transition) => transition.target_stage === "Interview");
  const canOffer = app.stage === "Interview" || app.stage === "Offer" || transitions.some((transition) => transition.target_stage === "Offer");
  const relatedInterview = interviews.find((interview) => Number(interview.application_id) === Number(app.id));
  const relatedOffer = offers.find((offer) => Number(offer.application_id) === Number(app.id));
  const busyAdvance = actionBusy === `advance-${app.id}`;
  const busySchedule = actionBusy === `schedule-${app.id}`;
  const busyOffer = actionBusy === `offer-${app.id}`;
  return (
    <div className="candidate-row">
      <div className="candidate-score">{app.score}</div>
      <div className="candidate-main">
        <strong>{app.candidate.full_name}</strong>
        <span>{app.candidate.location} - {app.candidate.work_auth}</span>
        <div className="tag-row">
          {app.matched_skills.slice(0, 3).map((skill) => <em key={skill}>{skill}</em>)}
        </div>
      </div>
      <div className="candidate-actions">
        <StatusPill value={app.stage} />
        <button
          type="button"
          onClick={() => (forwardTransition ? onAdvance(app, forwardTransition) : onNavigate?.(`/app/pipeline/applications/${app.id}`))}
          title={forwardTransition?.label || "Open application detail"}
          disabled={Boolean(actionBusy)}
        >
          {busyAdvance ? <Loader2 className="spin" size={15} /> : <ArrowRight size={15} />}
        </button>
        <button
          type="button"
          onClick={() => (canSchedule ? onSchedule(app) : relatedInterview ? onNavigate?.(`/app/interviews/${relatedInterview.id}`) : onNavigate?.("interviews"))}
          title={canSchedule ? "Schedule interview" : relatedInterview ? "Open scheduled interview" : "Open interview workspace"}
          disabled={Boolean(actionBusy)}
        >
          {busySchedule ? <Loader2 className="spin" size={15} /> : <CalendarClock size={15} />}
        </button>
        <button
          type="button"
          onClick={() => (canOffer ? onOffer(app) : relatedOffer ? onNavigate?.(`/app/offers/${relatedOffer.id}`) : onNavigate?.("offers"))}
          title={canOffer ? "Create offer" : relatedOffer ? "Open existing offer" : "Open offers workspace"}
          disabled={Boolean(actionBusy)}
        >
          {busyOffer ? <Loader2 className="spin" size={15} /> : <FileSignature size={15} />}
        </button>
      </div>
    </div>
  );
}

function DetailPanel({ detail, loading, role, refreshDetail, onNavigate, onEdit, onRepost }) {
  const [recommendations, setRecommendations] = useState(null);
  const [ranking, setRanking] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState("");
  const [actionBusy, setActionBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function loadRecommendations() {
      if (!detail?.id) return;
      try {
        const data = await api(`/api/requisitions/${detail.id}/recommendations`);
        if (!cancelled) setRecommendations(data);
      } catch {
        if (!cancelled) setRecommendations(null);
      }
    }
    loadRecommendations();
    return () => {
      cancelled = true;
    };
  }, [detail?.id, role]);

  useEffect(() => {
    setActionError("");
    setActionNotice("");
  }, [detail?.id]);

  async function rankCandidates() {
    if (!detail?.id) return;
    setActionError("");
    setActionNotice("");
    setRanking(true);
    try {
      setRecommendations(await api(`/api/requisitions/${detail.id}/recommendations/rank`, {
        method: "POST",
        headers: { "Idempotency-Key": `rank-${detail.id}-${Date.now()}` },
        body: JSON.stringify({})
      }));
    } finally {
      setRanking(false);
    }
  }

  async function advance(app, transition) {
    if (!transition) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`advance-${app.id}`);
    try {
      if (transition.target_stage === "Interview") {
        await schedule(app);
        return;
      }
      if (transition.target_stage === "Offer") {
        await createOffer(app);
        return;
      }
      const updated = await api(`/api/applications/${app.id}/stage`, {
        method: "POST",
        body: JSON.stringify({
          stage: transition.target_stage,
          status: transition.status || "Active",
          confirmed: transition.confirmation_required ? true : undefined,
          reason: transition.reason_required ? `Moved from requisition workspace to ${transition.target_stage}.` : undefined,
          notes: `Advanced from workspace to ${transition.target_stage}.`
        })
      });
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "This application could not be moved from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function schedule(app) {
    setActionError("");
    setActionNotice("");
    setActionBusy(`schedule-${app.id}`);
    try {
      const date = new Date();
      date.setDate(date.getDate() + 3);
      date.setHours(9, 0, 0, 0);
      const updated = await api(`/api/interviews`, {
        method: "POST",
        body: JSON.stringify({
          application_id: app.id,
          type: "Structured panel",
          scheduled_start: date.toISOString(),
          duration_minutes: 60,
          mode: "Teams",
          timezone: detail?.timezone || "Asia/Dubai",
          panelist_user_ids: []
        })
      });
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Interview scheduling could not be completed from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function createOffer(app) {
    setActionError("");
    setActionNotice("");
    setActionBusy(`offer-${app.id}`);
    try {
      const existingOffer = detail.offers.find((offer) => Number(offer.application_id) === Number(app.id) && offer.status !== "Rejected");
      if (existingOffer) {
        setActionError(`${app.candidate.full_name} already has an active offer workflow in this requisition.`);
        return;
      }
      const updated = await api(`/api/offers`, {
        method: "POST",
        body: JSON.stringify({
          application_id: app.id,
          grade: detail.grade,
          base_amount: detail.budget_max,
          currency: detail.currency,
          variable_pay: Math.round(detail.budget_max * 0.15),
          allowances: { housing: Math.round(detail.budget_max * 0.15), transport: 2500 },
          benefits: { medical: "Family", leave_days: 25 }
        })
      });
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Offer creation could not be completed from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function approveOffer(offer) {
    const pendingApprovals = offer.approvals.filter((approval) => approval.status === "Pending");
    if (!pendingApprovals.length) return;
    setActionError("");
    setActionNotice("");
    setActionBusy(`offer-approval-${offer.id}`);
    try {
      let updated = null;
      for (const pending of pendingApprovals) {
        updated = await api(`/api/offers/${offer.id}/approve`, {
          method: "POST",
          body: JSON.stringify({ approval_id: pending.id, decision: "Approved", comments: "Approved from requisition workspace." })
        });
      }
      if (updated) refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Offer approval could not be completed from the requisition workspace.");
    } finally {
      setActionBusy("");
    }
  }

  async function decideRequisitionApproval(decision) {
    if (!detail?.id) return;
    setActionError("");
    setActionNotice("");
    setApprovalBusy(decision);
    try {
      const updated = await api(`/api/requisitions/${detail.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          comments: decision === "Approved"
            ? "Approved from HR requisition workspace."
            : "Sent back from HR requisition workspace for changes."
        })
      });
      const pendingCount = updated.approvals?.filter((approval) => approval.status === "Pending").length || 0;
      if (decision === "Approved") {
        setActionNotice(
          pendingCount
            ? `${detail.req_code} moved to the next approval owner. ${pendingCount} approval step${pendingCount === 1 ? "" : "s"} remaining.`
            : `${detail.req_code} is fully approved and now open.`
        );
      } else {
        setActionNotice(`${detail.req_code} was sent back for changes.`);
      }
      refreshDetail(updated);
    } catch (error) {
      setActionError(error.message || "Approval could not be completed for this requisition.");
    } finally {
      setApprovalBusy("");
    }
  }

  async function toggleTask(task) {
    const updated = await api(`/api/preboarding/${task.id}/toggle`, { method: "POST" });
    refreshDetail(updated);
  }

  if (loading || !detail) {
    return (
      <aside className="detail-panel loading">
        <Loader2 className="spin" size={22} />
        <span>Loading requisition workspace</span>
      </aside>
    );
  }

  return (
    <aside className="detail-panel">
      {actionError ? <div className="form-error-summary">{actionError}</div> : null}
      {actionNotice ? <div className="success-banner module-feedback">{actionNotice}</div> : null}
      <div className="detail-title">
        <div>
          <span>{detail.req_code}</span>
          <h2>{detail.title}</h2>
          <p>{detail.jd_summary}</p>
        </div>
        <StatusPill value={detail.status} />
      </div>

      <div className="detail-grid">
        <div><span>Budget</span><strong>{formatMoney(detail.budget_min, detail.currency)}-{formatMoney(detail.budget_max, detail.currency)}</strong></div>
        <div><span>Target start</span><strong>{formatDate(detail.target_start_date)}</strong></div>
        <div><span>Work mode</span><strong>{detail.work_mode}</strong></div>
        <div><span>Openings</span><strong>{detail.openings - detail.filled_openings}/{detail.openings}</strong></div>
      </div>

      <div className="segment-actions requisition-detail-actions">
        <button className="small-action ghost-action" type="button" onClick={() => onEdit?.(detail)}>
          <Pencil size={14} />
          Edit requisition
        </button>
        <button className="small-action" type="button" onClick={() => onRepost?.(detail)} disabled={Boolean(approvalBusy)}>
          <Send size={14} />
          Repost for approval
        </button>
      </div>

      <section className="mini-section">
        <div className="mini-heading">
          <h3>Approval route</h3>
          <StatusPill value={detail.sla_health} />
        </div>
        <ApprovalRoute approvals={detail.approvals} />
        {detail.approvals?.some((approval) => approval.status === "Pending") && (
          <div className="approval-action-bar">
            <button className="small-action approve-action" type="button" onClick={() => decideRequisitionApproval("Approved")} disabled={Boolean(approvalBusy)}>
              {approvalBusy === "Approved" ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
              Approve current step
            </button>
            <button className="small-action ghost-action" type="button" onClick={() => decideRequisitionApproval("Rejected")} disabled={Boolean(approvalBusy)}>
              {approvalBusy === "Rejected" ? <Loader2 className="spin" size={14} /> : <XCircle size={14} />}
              Send back
            </button>
          </div>
        )}
      </section>

      <section className="mini-section">
        <div className="mini-heading">
          <h3>AI recommendations</h3>
          <button className="small-action" type="button" onClick={rankCandidates} disabled={ranking}>
            {ranking ? <Loader2 className="spin" size={14} /> : <Sparkles size={14} />}
            Rank
          </button>
        </div>
        {!recommendations?.results?.length && <p className="muted-copy">Run the rules ranker to generate explainable, recruiter-overridable recommendations.</p>}
        {recommendations?.results?.slice(0, 3).map((item) => (
          <div className="recommendation-row" key={item.application?.id || item.application_id}>
            <div className="candidate-score">{Math.round(item.score)}</div>
            <div>
              <strong>{item.candidate?.full_name || item.application?.candidate?.full_name}</strong>
              <span>{item.eligibility_status} - {item.explanation?.top_factors?.[0]?.factor?.replaceAll("_", " ")} {item.explanation?.top_factors?.[0]?.value}</span>
            </div>
          </div>
        ))}
      </section>

      <section className="mini-section">
        <div className="mini-heading">
          <h3>Top candidates</h3>
          <span>{detail.applications.length} active</span>
        </div>
        <div className="candidate-list">
          {detail.applications.map((candidateApp) => (
            <CandidateRow
              app={candidateApp}
              key={candidateApp.id}
              onAdvance={advance}
              onSchedule={schedule}
              onOffer={createOffer}
              interviews={detail.interviews}
              offers={detail.offers}
              onNavigate={onNavigate}
              actionBusy={actionBusy}
            />
          ))}
        </div>
      </section>

      <section className="mini-section split-list">
        <div>
          <div className="mini-heading">
            <h3>Interviews</h3>
            <span>{detail.interviews.length}</span>
          </div>
          {detail.interviews.map((interview) => (
            <div className="compact-row" key={interview.id}>
              <CalendarClock size={15} />
              <div>
                <strong>{interview.candidate_name}</strong>
                <span>{interview.type} - {formatDate(interview.scheduled_start)}</span>
              </div>
            </div>
          ))}
        </div>
        <div>
          <div className="mini-heading">
            <h3>Pre-boarding</h3>
            <span>{detail.preboarding.filter((task) => task.status !== "Completed").length} open</span>
          </div>
          {detail.preboarding.length === 0 && <p className="muted-copy">Tasks appear after offer acceptance or recruiter setup.</p>}
          {detail.preboarding.slice(0, 5).map((task) => (
            <button className="task-row compact-task-row" key={task.id} type="button" onClick={() => toggleTask(task)}>
              <span><ListChecks size={15} /> {task.title}</span>
              <StatusPill value={task.status} />
            </button>
          ))}
        </div>
      </section>

      <section className="mini-section">
        <div className="mini-heading">
          <h3>Offers</h3>
          <span>{detail.offers.length}</span>
        </div>
        {detail.offers.map((offer) => (
          <div className="compact-row" key={offer.id}>
            <WalletCards size={15} />
            <div>
              <strong>{offer.candidate_name}</strong>
              <span>{formatMoney(offer.base_amount, offer.currency)} - variance {offer.variance_percent}%</span>
            </div>
            <button
              type="button"
              onClick={() => approveOffer(offer)}
              disabled={!offer.approvals.some((approval) => approval.status === "Pending") || Boolean(actionBusy)}
              title="Approve remaining offer steps"
            >
              {actionBusy === `offer-approval-${offer.id}` ? <Loader2 className="spin" size={14} /> : <Check size={14} />}
            </button>
          </div>
        ))}
      </section>
    </aside>
  );
}


export default function RequisitionsModule({ bootstrap, detail, detailLoading, selectedId, setSelectedId, search, filter, setFilter, role, onCreate, onEdit, onRepost, refreshDetail, onNavigate }) {
  const [busyApprovalId, setBusyApprovalId] = useState(null);

  async function decideQueueApproval(reqId, decision) {
    setBusyApprovalId(reqId);
    try {
      const updated = await api(`/api/requisitions/${reqId}/approve`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          comments: decision === "Approved"
            ? "Approved from requisition approval queue."
            : "Sent back from requisition approval queue for changes."
        })
      });
      setSelectedId(updated.id);
      refreshDetail(updated);
    } finally {
      setBusyApprovalId(null);
    }
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Demand planning"
        title="Requisition Management"
        description="Create approval-routed hiring requests, monitor open demand, publish jobs, and manage budget/SLA health."
        action={<button className="primary-button" type="button" onClick={onCreate}><Plus size={17} /> New requisition</button>}
      />
      {bootstrap.requisitions.length === 0 ? (
        <EmptyModule
          icon={BriefcaseBusiness}
          title="No requisitions yet"
          copy="Start by creating a real requisition after your departments, locations, and staff users are configured. No sample requisitions are installed."
          action={<button className="primary-button inline-action" type="button" onClick={onCreate}><Plus size={16} /> Create requisition</button>}
          framed
        />
      ) : (
        <div className="workspace-grid">
          <div className="workspace-main">
            <RequisitionApprovalQueue
              requisitions={bootstrap.requisitions}
              selectedId={selectedId}
              setSelectedId={setSelectedId}
              setFilter={setFilter}
              onNavigate={onNavigate}
              onApprovalDecision={decideQueueApproval}
              busyApprovalId={busyApprovalId}
            />
            <RequisitionTable requisitions={bootstrap.requisitions} selectedId={selectedId} setSelectedId={setSelectedId} search={search} filter={filter} setFilter={setFilter} onNavigate={onNavigate} />
          </div>
          <DetailPanel detail={detail} loading={detailLoading} role={role} refreshDetail={refreshDetail} onNavigate={onNavigate} onEdit={onEdit} onRepost={onRepost} />
        </div>
      )}
    </>
  );
}

