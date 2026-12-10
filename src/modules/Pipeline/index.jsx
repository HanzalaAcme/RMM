import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, KanbanSquare, Loader2 } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { getRecordDetail, scheduleInterview } from "../../services/staffApi.js";

const stageOrder = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];
const stageLabels = {
  Screening: "AI Screening Test",
  "HM Review": "HR Review",
  Interview: "L1 Interview"
};

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

export default function PipelineModule({ data, loading, role, search, onAdvance, onNavigate, onScheduled }) {
  const boardScrollRef = useRef(null);
  const [selectedCardId, setSelectedCardId] = useState(null);
  const [detailCard, setDetailCard] = useState(null);
  const [detailData, setDetailData] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [scheduleCard, setScheduleCard] = useState(null);
  const [notice, setNotice] = useState("");
  const [filters, setFilters] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      stage: params.get("stage") || "All",
      source: params.get("source") || "All",
      minScore: params.get("minScore") || "0"
    };
  });

  function updateFilter(key, value) {
    const next = { ...filters, [key]: value };
    setFilters(next);
    const params = new URLSearchParams(window.location.search);
    Object.entries(next).forEach(([name, entry]) => {
      if (!entry || entry === "All" || entry === "0") params.delete(name);
      else params.set(name, entry);
    });
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }

  const normalizedSearch = search.toLowerCase();
  const availableSources = Array.from(new Set((data?.columns || []).flatMap((column) => column.cards.map((card) => card.source)).filter(Boolean)));
  const columns = (data?.columns || []).map((column) => ({
    ...column,
    cards: column.cards.filter((card) => {
      const haystack = `${card.candidate.full_name} ${card.requisition.req_code} ${card.requisition.title} ${card.source} ${card.screening_status || ""} ${card.matched_skills.join(" ")}`.toLowerCase();
      const stageOk = filters.stage === "All" || column.stage === filters.stage;
      const sourceOk = filters.source === "All" || card.source === filters.source;
      const scoreOk = Number(card.score || 0) >= Number(filters.minScore || 0);
      return stageOk && sourceOk && scoreOk && haystack.includes(normalizedSearch);
    })
  }));
  const cardCount = columns.reduce((sum, column) => sum + column.cards.length, 0);
  const allCards = columns.flatMap((column) => column.cards);
  const selectedCard = allCards.find((card) => card.id === selectedCardId) || allCards[0] || null;

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!detailCard?.id) {
      setDetailData(null);
      setDetailLoading(false);
      setDetailError("");
      return undefined;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError("");
    getRecordDetail("application", detailCard.id)
      .then((response) => {
        if (!cancelled) setDetailData(response);
      })
      .catch((error) => {
        if (!cancelled) {
          setDetailError(error.message || "Could not load live application detail.");
          setDetailData(null);
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detailCard?.id]);

  async function scheduleFromPipeline(payload) {
    const result = await scheduleInterview(payload);
    setScheduleCard(null);
    setNotice(`Interview scheduled for ${scheduleCard?.candidate?.full_name || "candidate"} and added to the interview calendar.`);
    await onScheduled?.(result?.created_interview_id);
  }

  function moveBoardFromWheel(event, board) {
    if (!board) return false;
    const horizontalIntent = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
    const leftBefore = board.scrollLeft;
    const topBefore = board.scrollTop;

    if (horizontalIntent) {
      board.scrollLeft += event.deltaX || event.deltaY;
    } else {
      board.scrollTop += event.deltaY;
    }

    if (board.scrollLeft !== leftBefore || board.scrollTop !== topBefore) {
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    return false;
  }

  function handleBoardWheel(event) {
    moveBoardFromWheel(event, event.currentTarget);
  }

  function handleCardWheel(event) {
    moveBoardFromWheel(event, boardScrollRef.current);
  }

  useEffect(() => {
    const board = boardScrollRef.current;
    if (!board) return undefined;

    const handleNativeWheel = (event) => {
      moveBoardFromWheel(event, board);
    };

    board.addEventListener("wheel", handleNativeWheel, { passive: false, capture: true });
    return () => board.removeEventListener("wheel", handleNativeWheel, { capture: true });
  }, []);

  useEffect(() => {
    const handleDocumentWheel = (event) => {
      const board = boardScrollRef.current;
      if (!board) return;

      const bounds = board.getBoundingClientRect();
      const pointerInsideBoard =
        event.clientX >= bounds.left &&
        event.clientX <= bounds.right &&
        event.clientY >= bounds.top &&
        event.clientY <= bounds.bottom;

      const targetInsideBoard = event.target instanceof Element && board.contains(event.target);
      if (!pointerInsideBoard && !targetInsideBoard) return;

      moveBoardFromWheel(event, board);
    };

    document.addEventListener("wheel", handleDocumentWheel, { passive: false, capture: true });
    return () => document.removeEventListener("wheel", handleDocumentWheel, { capture: true });
  }, []);

  return (
    <>
      <ModuleHeader
        eyebrow="Application state machine"
        title="Hiring Pipeline"
        description="A Kanban-style pipeline with backend-owned stages, AI fit visibility, source traceability, and recruiter-controlled movement."
      />
      <div className="candidate-workspace">
        <section className="panel" id="pipeline-board" data-action-target="pipeline-board" tabIndex={-1}>
          <div className="panel-heading">
            <div>
              <span>Stage board</span>
              <h2>Pipeline Kanban</h2>
            </div>
            <StatusPill value={loading ? "Pending" : `${cardCount} applications`} />
          </div>
          <div className="pipeline-stage-filters" role="group" aria-label="Pipeline filters">
            <label>
              <span>Stage</span>
              <select value={filters.stage} onChange={(event) => updateFilter("stage", event.target.value)}>
                <option>All</option>
                {(data?.stage_order || stageOrder).map((stage) => <option key={stage} value={stage}>{stageLabels[stage] || stage}</option>)}
              </select>
            </label>
            <label>
              <span>Source</span>
              <select value={filters.source} onChange={(event) => updateFilter("source", event.target.value)}>
                <option>All</option>
                {availableSources.map((source) => <option key={source}>{source}</option>)}
              </select>
            </label>
            <label>
              <span>Minimum AI match</span>
              <select value={filters.minScore} onChange={(event) => updateFilter("minScore", event.target.value)}>
                <option value="0">Any</option>
                <option value="60">60%+</option>
                <option value="75">75%+</option>
                <option value="85">85%+</option>
              </select>
            </label>
          </div>
          {role === "Recruiter" && (
            <div className="recruiter-scope-filter">
              <span>Recruiter filter</span>
              <strong>My assigned pipeline only</strong>
            </div>
          )}
          {cardCount === 0 ? (
            <EmptyModule
              icon={KanbanSquare}
              title="No applications in pipeline"
              copy="Applications will appear here after candidates apply, agencies submit profiles, or recruiters add candidates to real requisitions."
            />
          ) : (
            <div
              className="pipeline-board-scroll"
              ref={boardScrollRef}
              tabIndex={0}
              aria-label="Scrollable hiring pipeline stages"
              onWheel={handleBoardWheel}
              onKeyDown={(event) => {
                if (event.key === "Home") event.currentTarget.scrollTo({ left: 0, behavior: "smooth" });
                if (event.key === "End") event.currentTarget.scrollTo({ left: event.currentTarget.scrollWidth, behavior: "smooth" });
              }}
            >
              <div className="pipeline-board kanban-board">
                {columns.map((column) => (
                  <div className="kanban-column" key={column.stage}>
                    <div className="kanban-heading">
                      <strong>{stageLabels[column.stage] || column.stage_label || column.stage}</strong>
                      <span>{column.application_count ?? column.cards.length}</span>
                      <small>{column.average_days_in_stage || 0}d avg - {column.overdue_count || 0} overdue</small>
                    </div>
                    {column.cards.map((card) => {
                      const transitions = card.allowed_transitions || [];
                      return (
                        <article
                          className={cx("kanban-card", selectedCard?.id === card.id && "selected")}
                          key={card.id}
                          onClick={() => {
                            if (role === "Recruiter" && column.stage === "HM Review") {
                              onNavigate(`/app/pipeline/applications/${card.id}`);
                              return;
                            }
                            setSelectedCardId(card.id);
                          }}
                          onWheelCapture={handleCardWheel}
                        >
                          <div className="kanban-score">{Number.isFinite(Number(card.score)) ? `${card.score}% Match` : "Not scored"}</div>
                          {card.screening_status && <StatusPill value={card.screening_status} />}
                          <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/candidates/${card.candidate.id}`); }}>{card.candidate.full_name}</button>
                          <button className="record-link secondary-record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/requisitions/${card.requisition.id}`); }}>{card.requisition.req_code} - {card.requisition.title}</button>
                          <div className="tag-row">{card.matched_skills.slice(0, 3).map((skill) => <em key={skill}>{skill}</em>)}</div>
                          <small>{card.source} - updated {formatDate(card.updated_at)}</small>
                          <div className="transition-actions" onWheelCapture={handleCardWheel}>
                            <button className="small-action" type="button" onClick={(event) => { event.stopPropagation(); setDetailCard(card); }}>Details</button>
                            <button className="small-action ghost-action" type="button" onClick={(event) => { event.stopPropagation(); setScheduleCard(card); }}>Schedule L1 interview</button>
                            {transitions.length ? (
                              <select aria-label={`Move ${card.candidate.full_name}`} defaultValue="" onWheelCapture={handleCardWheel} onClick={(event) => event.stopPropagation()} onChange={(event) => { event.stopPropagation(); if (event.target.value) onAdvance(card, event.target.value); event.target.value = ""; }}>
                                <option value="">Move stage...</option>
                                {transitions.map((transition) => <option key={transition.label} value={transition.target_stage}>{transition.label}</option>)}
                              </select>
                            ) : (
                              <button className="small-action ghost-action no-move-action" type="button" disabled title="This record has no valid next transition from the current backend state.">
                                No moves
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                    {!column.cards.length && <div className="kanban-empty-state">No applications in this stage</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
      {notice && <div className="success-banner module-feedback floating-workflow-toast" role="status">{notice}</div>}
      <PipelineDetailModal
        card={detailCard}
        detailData={detailData}
        detailLoading={detailLoading}
        detailError={detailError}
        onClose={() => setDetailCard(null)}
        onNavigate={onNavigate}
        onAdvance={onAdvance}
        onSchedule={() => {
          setScheduleCard(detailCard);
          setDetailCard(null);
        }}
      />
      <PipelineScheduleDialog
        card={scheduleCard}
        onClose={() => setScheduleCard(null)}
        onSubmit={scheduleFromPipeline}
      />
    </>
  );
}

function PipelineDetailModal({ card, detailData, detailLoading, detailError, onClose, onNavigate, onAdvance, onSchedule }) {
  if (!card) return null;
  const application = detailData?.record || card;
  const candidate = application.candidate || card.candidate || {};
  const requisition = application.requisition || card.requisition || {};
  const matchedSkills = application.matched_skills || [];
  const missingSkills = application.missing_skills || [];
  const interviews = application.interviews || [];
  const offers = application.offers || [];
  const preboarding = application.preboarding || [];
  const transitions = application.allowed_transitions || [];
  const recruiterSummary = useMemo(() => {
    if (detailLoading) return "Loading live application detail from the workflow record.";
    if (detailError) return "The panel is using the last board snapshot because live detail could not be loaded.";
    if ((application.score || 0) >= 85) {
      return `${candidate.full_name || "This candidate"} is a strong fit for ${requisition.title || "the selected requisition"}. Focus the next decision on stage movement and interview readiness instead of sourcing quality.`;
    }
    if ((application.score || 0) >= 70) {
      return `${candidate.full_name || "This candidate"} is a workable match for ${requisition.title || "the selected requisition"}, but recruiter validation is still needed before the next irreversible workflow step.`;
    }
    return `${candidate.full_name || "This candidate"} needs deeper review before progression. Confirm evidence quality, missing skills, and role fit before moving this application forward.`;
  }, [application.score, candidate.full_name, detailError, detailLoading, requisition.title]);
  return (
    <div className="modal-backdrop workflow-modal-backdrop" role="presentation">
      <div className="workflow-detail-modal" role="dialog" aria-modal="true" aria-label={`${card.candidate.full_name} pipeline detail`}>
        {detailLoading ? (
          <section className="panel pipeline-modal-loader">
            <Loader2 size={18} className="spin" />
            <div>
              <strong>Loading live application detail</strong>
              <p>Pulling candidate, requisition, interview, offer, and pre-boarding data for this application.</p>
            </div>
          </section>
        ) : (
          <OperationalRecordPanel
            title={candidate.full_name || card.candidate.full_name}
            subtitle={`${requisition.req_code || card.requisition.req_code} - ${requisition.title || card.requisition.title}`}
            status={application.stage || card.stage}
            metrics={[
              { label: "AI match", value: `${application.score || 0}%` },
              { label: "Source", value: application.source || card.source },
              { label: "Last updated", value: formatDate(application.updated_at || card.updated_at) },
              { label: "Allowed actions", value: transitions.length }
            ]}
            sections={[
              { title: "Recruiter summary", copy: recruiterSummary },
              { title: "Matched skills", tags: matchedSkills.length ? matchedSkills : ["No matched skills stored"] },
              { title: "Gaps to verify", tags: missingSkills.length ? missingSkills : ["No mandatory skill gap flagged"] },
              {
                title: "Candidate context",
                rows: [
                  { label: "Location", value: candidate.location || "Not set" },
                  { label: "Work authorization", value: candidate.work_auth || "Not set" },
                  { label: "Email", value: candidate.email || "Not set" },
                  { label: "Phone", value: candidate.phone || "Not set" }
                ]
              },
              {
                title: "Live workflow activity",
                rows: [
                  { label: "Interviews", value: interviews.length ? `${interviews.length} attached record${interviews.length > 1 ? "s" : ""}` : "No interview record yet" },
                  { label: "Offers", value: offers.length ? `${offers.length} linked offer record${offers.length > 1 ? "s" : ""}` : "No offer record yet" },
                  { label: "Pre-boarding", value: preboarding.length ? `${preboarding.length} onboarding task${preboarding.length > 1 ? "s" : ""}` : "No pre-boarding task yet" },
                  { label: "Stage guidance", value: (application.score || 0) >= 75 ? "Ready for recruiter-controlled movement" : "Review evidence before progression" }
                ]
              }
            ]}
            actions={[
              { label: "Open full application", onClick: () => onNavigate(`/app/pipeline/applications/${application.id || card.id}`) },
              { label: "Open candidate profile", onClick: () => onNavigate(`/app/candidates/${candidate.id || card.candidate.id}`) },
              { label: "Schedule interview", onClick: onSchedule },
              ...transitions.map((transition) => ({
                label: transition.label,
                onClick: () => onAdvance(application, transition.target_stage)
              })),
              { label: "Close", ghost: true, onClick: onClose }
            ]}
            className="pipeline-detail-panel workflow-modal-panel"
          >
            {detailError && <div className="warning-banner pipeline-detail-warning">{detailError}</div>}
          </OperationalRecordPanel>
        )}
      </div>
    </div>
  );
}

function PipelineScheduleDialog({ card, onClose, onSubmit }) {
  const [form, setForm] = useState({
    type: "L1 Interview",
    scheduled_start: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
    duration_minutes: 60,
    mode: "Teams",
    timezone: "Asia/Dubai"
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!card) return null;
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit({
        application_id: card.id,
        ...form,
        scheduled_start: new Date(form.scheduled_start).toISOString()
      });
    } catch (err) {
      setError(err.message || "Could not schedule interview");
    } finally {
      setBusy(false);
    }
  }
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  return (
    <div className="modal-backdrop workflow-modal-backdrop" role="presentation">
      <form className="modal workflow-form-modal" role="dialog" aria-modal="true" aria-labelledby="pipeline-schedule-title" onSubmit={submit}>
        <div className="modal-heading">
          <div>
            <span>Scheduling workflow</span>
            <h2 id="pipeline-schedule-title">Schedule L1 interview</h2>
            <p>{card.candidate.full_name} - {card.requisition.req_code} - {card.requisition.title}</p>
          </div>
          <button type="button" className="small-action ghost-action" onClick={onClose}>Close</button>
        </div>
        {error && <div className="form-error-summary">{error}</div>}
        <div className="form-grid">
          <label>Interview type<input value={form.type} onChange={set("type")} /></label>
          <label>Start time<input type="datetime-local" value={form.scheduled_start} onChange={set("scheduled_start")} /></label>
          <label>Duration minutes<input type="number" min="15" max="240" value={form.duration_minutes} onChange={set("duration_minutes")} /></label>
          <label>Mode<select value={form.mode} onChange={set("mode")}><option>Teams</option><option>Office</option><option>Phone</option></select></label>
          <label>Timezone<input value={form.timezone} onChange={set("timezone")} /></label>
        </div>
        <p className="muted-copy">This creates the L1 interview record, moves the application into the L1 Interview stage, and makes the booking visible in Interview Management and the planning calendar.</p>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit" disabled={busy}>
            <CalendarClock size={16} />
            {busy ? "Scheduling" : "Create L1 interview"}
          </button>
        </div>
      </form>
    </div>
  );
}
