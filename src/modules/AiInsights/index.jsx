import { useEffect, useState } from "react";
import { BarChart3, BrainCircuit, Check, ClipboardList, FileUp, Loader2, MessageCircle, PhoneCall, Search, Send, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import JdOptimizationResult from "../../components/AI/JdOptimizationResult.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api } from "../../services/api.js";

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

export default function AiInsightsModule({ data, requisitions = [], onNavigate, onRefresh }) {
  const [semanticQuery, setSemanticQuery] = useState("ERP payroll analytics GCC");
  const [semanticResult, setSemanticResult] = useState(null);
  const [optimizerReqId, setOptimizerReqId] = useState("");
  const [optimizerResult, setOptimizerResult] = useState(null);
  const [selectedOptimizerCandidateId, setSelectedOptimizerCandidateId] = useState(null);
  const [optimizerParameters, setOptimizerParameters] = useState({
    skills_match: 30,
    experience_fit: 20,
    assessment_score: 15,
    profile_quality: 10,
    semantic_resume_match: 10,
    resume_recency: 5,
    max_notice_days: 60,
    budget_strictness: "standard",
    minimum_shortlist_score: 70
  });
  const [jdForm, setJdForm] = useState({
    mode: "requisition",
    requisitionId: "",
    title: "People Analytics Manager",
    skills: "SQL, Power BI, HR reporting, GCC workforce analytics",
    preferredSkills: "Arabic, GCC HR metrics",
    summary: "Lead people analytics reporting, workforce dashboards, and HR decision support."
  });
  const [jdResult, setJdResult] = useState(null);
  const [jdVersions, setJdVersions] = useState([]);
  const [jdApplyRequest, setJdApplyRequest] = useState(null);
  const [commForm, setCommForm] = useState({
    candidateId: "",
    channel: "email",
    purpose: "interview_reminder",
    context: "Panel interview reminder for a shortlisted candidate."
  });
  const [commResult, setCommResult] = useState(null);
  const [commCandidates, setCommCandidates] = useState([]);
  const [commCandidateSearch, setCommCandidateSearch] = useState("");
  const [copilotQuestion, setCopilotQuestion] = useState("Which requisitions are at SLA risk?");
  const [copilotResult, setCopilotResult] = useState(null);
  const [parseQueue, setParseQueue] = useState(null);
  const [automationForm, setAutomationForm] = useState({
    applicationId: "",
    testType: "technical",
    callType: "phone_screen"
  });
  const [automationResult, setAutomationResult] = useState(null);
  const [agentResult, setAgentResult] = useState(null);
  const [agentForm, setAgentForm] = useState({
    applicationId: "",
    replyRunId: "",
    replyMessage: "Interested",
    interviewMode: "web_link"
  });
  const [agentQualifiers, setAgentQualifiers] = useState({
    current_ctc: "",
    expected_ctc: "",
    notice_days: "",
    location: "",
    visa_status: "",
    relocation: "",
    preferred_timing_window: ""
  });
  const [questionBankImportText, setQuestionBankImportText] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiNotice, setAiNotice] = useState("");
  const readiness = data?.readiness || {};
  const complianceRisks = data?.compliance_risks || [];
  const optimizerRequisitions = requisitions.filter((req) => Number(req.submitted_candidates || req.applications?.length || 0) > 0);
  const selectedOptimizerReq = optimizerRequisitions.find((req) => String(req.id) === String(optimizerReqId)) || optimizerRequisitions[0];
  const selectedOptimizerCandidate = optimizerResult?.top_candidates?.find((candidate) => candidate.application_id === selectedOptimizerCandidateId)
    || optimizerResult?.top_candidates?.[0]
    || null;
  const optimizerWeightTotal = ["skills_match", "experience_fit", "assessment_score", "profile_quality", "semantic_resume_match", "resume_recency"]
    .reduce((sum, key) => sum + Number(optimizerParameters[key] || 0), 0);
  const updateOptimizerParameter = (key, value) => setOptimizerParameters((current) => ({ ...current, [key]: value }));
  const selectedJdRequisition = requisitions.find((req) => String(req.id) === String(jdForm.requisitionId))
    || requisitions[0]
    || null;
  const automationQueue = data?.ai_screening_automation || {};
  const automationCandidates = automationQueue.candidates || [];
  const selectedAutomationCandidate = automationCandidates.find((candidate) => String(candidate.application_id) === String(automationForm.applicationId))
    || automationCandidates[0]
    || null;
  const recruitmentAgents = data?.recruitment_agents || {};
  const agentRuns = recruitmentAgents.runs || [];
  const selectedAgentApplication = automationCandidates.find((candidate) => String(candidate.application_id) === String(agentForm.applicationId))
    || selectedAutomationCandidate
    || automationCandidates[0]
    || null;
  const selectedReplyRun = agentRuns.find((run) => String(run.id) === String(agentForm.replyRunId))
    || agentRuns[0]
    || null;
  const canConfirmAiInterviewDecision = selectedReplyRun?.agent_type === "ai_technical_interview"
    && (selectedReplyRun.status === "Completed" || selectedReplyRun.current_step === "scorecard_ready");
  const filteredCommCandidates = commCandidates.filter((candidate) => {
    const query = commCandidateSearch.trim().toLowerCase();
    if (!query) return true;
    return [candidate.full_name, candidate.email, candidate.current_designation, candidate.current_company]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });
  const selectedCommCandidate = commCandidates.find((candidate) => String(candidate.id) === String(commForm.candidateId)) || null;
  const communicationNeedsCandidate = commForm.purpose !== "agency_sla_follow_up";

  useEffect(() => {
    let active = true;
    api("/api/candidates")
      .then((response) => {
        if (active) setCommCandidates(response.candidates || []);
      })
      .catch((error) => {
        if (active) setAiError(error.message || "Candidate directory could not be loaded.");
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (jdForm.mode !== "requisition" || !selectedJdRequisition) return;
    setJdForm((current) => ({
      ...current,
      requisitionId: current.requisitionId || String(selectedJdRequisition.id),
      title: selectedJdRequisition.title || current.title,
      skills: (selectedJdRequisition.required_skills || []).join(", "),
      preferredSkills: (selectedJdRequisition.nice_to_have || []).join(", "),
      summary: selectedJdRequisition.jd_summary || current.summary
    }));
  }, [jdForm.mode, selectedJdRequisition?.id]);

  function jdApplyPayload(result = jdResult) {
    if (!result?.optimized) return null;
    return {
      title: result.optimized.title,
      required_skills: result.optimized.must_have_skills || [],
      nice_to_have: result.optimized.preferred_skills || [],
      jd_summary: result.optimized.summary,
      optimizer_result: result
    };
  }

  async function loadJdVersions(requisitionId = jdForm.requisitionId || selectedJdRequisition?.id) {
    if (!requisitionId) return;
    const data = await api(`/api/requisitions/${requisitionId}/job-description/versions`);
    setJdVersions(data.versions || []);
  }

  async function confirmJdApply() {
    if (!jdApplyRequest) return;
    await runAction("jd-apply", async () => {
      const updated = await api(`/api/requisitions/${jdApplyRequest.requisition.id}/job-description`, {
        method: "PATCH",
        body: JSON.stringify({ ...jdApplyRequest.payload, confirmed: true })
      });
      setJdForm({
        ...jdForm,
        title: updated.title,
        skills: (updated.required_skills || []).join(", "),
        preferredSkills: (updated.nice_to_have || []).join(", "),
        summary: updated.jd_summary
      });
      await loadJdVersions(jdApplyRequest.requisition.id);
      setJdApplyRequest(null);
    });
  }

  async function runAction(action, work) {
    setBusyAction(action);
    setAiError("");
    setAiNotice("");
    try {
      await work();
      await onRefresh?.();
      setAiNotice(`${action.replaceAll("-", " ")} completed`);
    } catch (error) {
      setAiError(error.message || "AI action failed. Check the API connection and try again.");
    } finally {
      setBusyAction("");
    }
  }

  return (
    <>
      <ModuleHeader
        eyebrow="AI operating layer"
        title="AI Insights"
        description="Control screening, AI interviews, CV ranking, JD quality, communication drafts, and recruiter review signals from one organized workspace."
      />
      {aiError && <div className="error-banner ai-module-feedback">{aiError}</div>}
      {aiNotice && <div className="success-banner ai-module-feedback"><Check size={16} /> {aiNotice}</div>}
      <nav className="ai-insights-command-strip" aria-label="AI insights sections">
        <a href="#ai-recruitment-agents-quick-launch"><MessageCircle size={16} /> Send to candidate</a>
        <a href="#ai-screening-calls"><PhoneCall size={16} /> Screening and calls</a>
        <a href="#cv-optimizer"><BrainCircuit size={16} /> CV ranking</a>
        <a href="#jd-optimizer"><Sparkles size={16} /> JD and drafts</a>
        <a href="#analytics-copilot"><BarChart3 size={16} /> Analytics</a>
      </nav>
      <section className="ai-insights-overview-grid" aria-label="AI insights live summary">
        <div>
          <span>Ready candidates</span>
          <strong>{automationCandidates.length}</strong>
          <small>Can be routed into screening or interview flows</small>
        </div>
        <div>
          <span>Active AI runs</span>
          <strong>{agentRuns.length}</strong>
          <small>WhatsApp, interview, scorecard, or review activity</small>
        </div>
        <div>
          <span>Review tasks</span>
          <strong>{recruitmentAgents.operational_queue?.open_review_tasks || 0}</strong>
          <small>Human checks before candidate movement</small>
        </div>
        <div>
          <span>Provider mode</span>
          <strong>{recruitmentAgents.provider_mode || "Local"}</strong>
          <small>Falls back safely when live providers are not configured</small>
        </div>
      </section>
      <section className="panel ai-agent-panel" id="ai-recruitment-agents-quick-launch" data-action-target="ai-recruitment-agents" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <span>AI recruitment agents</span>
            <h2>Send screening and technical interview</h2>
          </div>
          <StatusPill value={recruitmentAgents.provider_mode || "local-governed-agent"} />
        </div>
        <p className="muted-copy">
          Pick a candidate, send WhatsApp screening, or send the AI technical interview as a web link or WhatsApp message. Delivery receipts and the actual candidate link appear immediately after sending.
        </p>
        <div className="ai-stack-form ai-agent-control">
          <label>
            Candidate / application
            <select
              value={agentForm.applicationId || selectedAgentApplication?.application_id || ""}
              onChange={(event) => setAgentForm({ ...agentForm, applicationId: event.target.value })}
            >
              {automationCandidates.map((candidate) => (
                <option key={candidate.application_id} value={candidate.application_id}>
                  {candidate.req_code} - {candidate.candidate_name} - {candidate.stage}
                </option>
              ))}
            </select>
          </label>
          <div className="ai-send-options">
            <div>
              <span>Candidate delivery</span>
              <strong>WhatsApp screening and AI interview</strong>
              <small>WhatsApp uses the configured messaging provider. If credentials are not configured, the system records the outbox/fallback delivery for audit.</small>
            </div>
            <label>
              Interview delivery
              <select value={agentForm.interviewMode} onChange={(event) => setAgentForm({ ...agentForm, interviewMode: event.target.value })}>
                <option value="web_link">Web link</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </label>
          </div>
          <div className="ai-send-action-grid">
            <button
              className="primary-button"
              type="button"
              disabled={busyAction === "whatsapp-agent" || !selectedAgentApplication}
              onClick={() => runAction("whatsapp-agent", async () => {
                const result = await api("/api/ai-insights/agents/whatsapp-screening/start", {
                  method: "POST",
                  body: JSON.stringify({
                    application_id: Number(agentForm.applicationId || selectedAgentApplication?.application_id),
                    language: "English",
                    include_jd_pdf: true
                  })
                });
                setAgentResult({ kind: "whatsapp", ...result });
                setAgentForm((current) => ({ ...current, replyRunId: String(result.run.id) }));
              })}
            >
              {busyAction === "whatsapp-agent" ? <Loader2 className="spin" size={16} /> : <MessageCircle size={16} />}
              Send WhatsApp screening
            </button>
            <button
              className="primary-button secondary-primary"
              type="button"
              disabled={busyAction === "technical-agent" || !selectedAgentApplication}
              onClick={() => runAction("technical-agent", async () => {
                const result = await api("/api/ai-insights/agents/interview/start", {
                  method: "POST",
                  body: JSON.stringify({
                    application_id: Number(agentForm.applicationId || selectedAgentApplication?.application_id),
                    delivery_mode: agentForm.interviewMode,
                    duration_minutes: 30
                  })
                });
                setAgentResult({ kind: "interview", ...result });
              })}
            >
              {busyAction === "technical-agent" ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
              {agentForm.interviewMode === "whatsapp" ? "Send AI interview on WhatsApp" : "Send AI interview web link"}
            </button>
          </div>
        </div>
        {agentResult && (
          <div className="ai-output ai-agent-result">
            <strong>{agentResult.kind === "interview" ? "AI technical interview prepared" : "WhatsApp screening started"}</strong>
            <p>{agentResult.run?.recommendation || agentResult.run?.current_step || agentResult.message}</p>
            {agentResult.delivery && (
              <span>
                Delivery: {agentResult.delivery.channel} / {agentResult.delivery.mode} - {agentResult.delivery.status}
                {agentResult.delivery.recipient ? ` - ${agentResult.delivery.recipient}` : ""}
              </span>
            )}
            {agentResult.delivery?.link && <span>Candidate receives link: {agentResult.delivery.link}</span>}
            {agentResult.interview?.meeting_link && <span>Interview page: {agentResult.interview.meeting_link}</span>}
            {agentResult.questions?.length ? <span>{agentResult.questions.length} governed questions selected.</span> : null}
          </div>
        )}
      </section>
      {jdApplyRequest && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal jd-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="jd-apply-confirm-title">
            <div className="modal-heading">
              <div>
                <span>Job description governance</span>
                <h2 id="jd-apply-confirm-title">Apply optimized JD content?</h2>
              </div>
              <button type="button" onClick={() => setJdApplyRequest(null)} aria-label="Close JD apply confirmation">Close</button>
            </div>
            <p className="muted-copy">
              This will update the requisition title, required skills, preferred skills, and job description summary. The current content will be saved as a version before the update.
            </p>
            <div className="transition-summary-grid">
              <div><span>Requisition</span><strong>{jdApplyRequest.requisition.req_code}</strong></div>
              <div><span>Role</span><strong>{jdApplyRequest.payload.title}</strong></div>
              <div><span>Required skills</span><strong>{jdApplyRequest.payload.required_skills.length}</strong></div>
              <div><span>Review</span><strong>Human approval required</strong></div>
            </div>
            <div className="modal-actions">
              <button type="button" onClick={() => setJdApplyRequest(null)} disabled={busyAction === "jd-apply"}>Cancel</button>
              <button className="primary-button" type="button" onClick={confirmJdApply} disabled={busyAction === "jd-apply"}>
                {busyAction === "jd-apply" ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
                Confirm and apply
              </button>
            </div>
          </section>
        </div>
      )}
      <div className="ai-section-heading">
        <span>Foundation</span>
        <h2>Governance and provider readiness</h2>
      </div>
      <div className="module-grid ai-governance-grid">
        <section className="panel">
          <div className="panel-heading"><div><span>Model governance</span><h2>Recommendation controls</h2></div></div>
          <div className="ai-readiness-list">
            <div data-tone="blue"><BrainCircuit size={16} /><span>Active model</span><strong>{data?.model_governance?.active_model?.model_name || "rules-ranker"}</strong></div>
            <div data-tone="green"><Sparkles size={16} /><span>Semantic provider</span><strong>{data?.model_governance?.semantic_provider_status || "Rules ranker active"}</strong></div>
            <div data-tone="slate"><ShieldCheck size={16} /><span>Auto rejection</span><strong>Disabled</strong></div>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span>AI foundation</span><h2>Provider readiness</h2></div></div>
          <div className="ai-readiness-list">
            <div data-tone="green"><FileUp size={16} /><span>Resume parsing</span><strong>{readiness.resume_parsing?.status || "Feature gated"}</strong></div>
            <div data-tone="blue"><Search size={16} /><span>Semantic search</span><strong>{readiness.semantic_search?.status || "Rules fallback active"}</strong></div>
            <div data-tone="green"><ShieldCheck size={16} /><span>PII redaction</span><strong>{readiness.governance?.pii_redaction || "Enabled"}</strong></div>
          </div>
        </section>
      </div>

      <div className="ai-section-heading">
        <span>Candidate AI</span>
        <h2>Screening, calls, and agent follow-through</h2>
      </div>
      <section className="panel ai-automation-panel" id="ai-screening-calls" data-action-target="ai-screening-calls" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <span>AI screening and voice workflow</span>
            <h2>Screening tests and AI interview calls</h2>
          </div>
          <StatusPill value={automationQueue.provider_mode || "Local governed workflow"} />
        </div>
        <p className="muted-copy">
          Queue structured AI screening tests and consented AI interview calls. The system creates assessment/interview records, recruiter review tasks, audit logs, and outbox events, but keeps final movement under human review.
        </p>
        <div className="ai-automation-layout">
          <div className="ai-stack-form ai-automation-form">
            <label>
              Candidate / application
              <select
                value={automationForm.applicationId || selectedAutomationCandidate?.application_id || ""}
                onChange={(event) => setAutomationForm({ ...automationForm, applicationId: event.target.value })}
              >
                {automationCandidates.map((candidate) => (
                  <option key={candidate.application_id} value={candidate.application_id}>
                    {candidate.req_code} - {candidate.candidate_name} - {candidate.stage}
                  </option>
                ))}
              </select>
            </label>
            <div className="optimizer-rule-grid">
              <label>
                Screening test
                <select value={automationForm.testType} onChange={(event) => setAutomationForm({ ...automationForm, testType: event.target.value })}>
                  <option value="technical">Technical</option>
                  <option value="case_study">Case study</option>
                  <option value="role_fit">Role fit</option>
                  <option value="language">Language</option>
                </select>
              </label>
              <label>
                AI call type
                <select value={automationForm.callType} onChange={(event) => setAutomationForm({ ...automationForm, callType: event.target.value })}>
                  <option value="phone_screen">Phone screen</option>
                  <option value="structured_interview">Structured interview</option>
                  <option value="availability_check">Availability check</option>
                </select>
              </label>
            </div>
            <div className="modal-actions">
              <button
                className="primary-button"
                type="button"
                disabled={busyAction === "ai-screening-test" || !selectedAutomationCandidate}
                onClick={() => runAction("ai-screening-test", async () => {
                  const result = await api("/api/ai-insights/screening-tests/assign", {
                    method: "POST",
                    body: JSON.stringify({
                      application_id: Number(automationForm.applicationId || selectedAutomationCandidate?.application_id),
                      test_type: automationForm.testType,
                      duration_minutes: automationForm.testType === "case_study" ? 75 : 45
                    })
                  });
                  setAutomationResult({ kind: "screening", ...result });
                })}
              >
                {busyAction === "ai-screening-test" ? <Loader2 className="spin" size={16} /> : <ClipboardList size={16} />}
                Assign screening test
              </button>
              <button
                className="primary-button secondary-primary"
                type="button"
                disabled={busyAction === "ai-interview-call" || !selectedAutomationCandidate}
                onClick={() => runAction("ai-interview-call", async () => {
                  const result = await api("/api/ai-insights/interview-calls/queue", {
                    method: "POST",
                    body: JSON.stringify({
                      application_id: Number(automationForm.applicationId || selectedAutomationCandidate?.application_id),
                      call_type: automationForm.callType,
                      minutes_from_now: 30
                    })
                  });
                  setAutomationResult({ kind: "call", ...result });
                })}
              >
                {busyAction === "ai-interview-call" ? <Loader2 className="spin" size={16} /> : <PhoneCall size={16} />}
                Queue AI call
              </button>
            </div>
          </div>
          <div className="ai-status-box">
            {selectedAutomationCandidate ? (
              <>
                <strong>{selectedAutomationCandidate.candidate_name}</strong>
                <span>{selectedAutomationCandidate.req_code} - {selectedAutomationCandidate.title}</span>
                <div className="prediction-row"><StatusPill value={selectedAutomationCandidate.consent_granted ? "Healthy" : "At Risk"} /><span>{selectedAutomationCandidate.consent_granted ? "Consent available for AI contact" : "Consent required before AI contact"}</span></div>
                <div className="prediction-row"><StatusPill value={selectedAutomationCandidate.assessment_status} /><span>Assessment: {selectedAutomationCandidate.assessment_status}{selectedAutomationCandidate.assessment_score ? ` (${selectedAutomationCandidate.assessment_score})` : ""}</span></div>
                <div className="prediction-row"><StatusPill value={selectedAutomationCandidate.interview_status} /><span>AI call: {selectedAutomationCandidate.interview_status}</span></div>
                <p>{selectedAutomationCandidate.recommended_next_step}</p>
              </>
            ) : (
              <p className="muted-copy">No active applications are ready for AI screening automation.</p>
            )}
          </div>
        </div>
        <div className="tag-row ai-control-tags">
          {(automationQueue.controls || []).map((control) => <em key={control}>{control}</em>)}
        </div>
        {automationResult && (
          <div className="ai-output ai-automation-result">
            <strong>{automationResult.kind === "call" ? "AI interview call queued" : "AI screening test assigned"}</strong>
            <p>{[automationResult.workflow?.current_gate, automationResult.workflow?.next_gate, automationResult.workflow?.dm_gate].filter(Boolean).join(" to ")}</p>
            <span>Human review required: {automationResult.workflow?.human_review_required ? "Yes" : "No"}</span>
            {automationResult.assessment && <span>Assessment {automationResult.assessment.provider_ref}: {automationResult.assessment.status}</span>}
            {automationResult.interview && <span>Interview #{automationResult.interview.id}: {formatDate(automationResult.interview.scheduled_start)}</span>}
          </div>
        )}
      </section>

      <section className="panel ai-agent-panel" id="ai-recruitment-agents" data-action-target="ai-recruitment-agents" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <span>AI recruitment agents</span>
            <h2>WhatsApp screening and technical interview cockpit</h2>
          </div>
          <StatusPill value={recruitmentAgents.provider_mode || "local-governed-agent"} />
        </div>
        <p className="muted-copy">
          Runs the ACME agent workflow from one place: consented WhatsApp outreach, candidate replies, resume/qualifier handoff, governed technical interview questions, human review gates, and KPI reporting.
        </p>
        <div className="ai-agent-kpi-grid">
          <div><MessageCircle size={18} /><span>Screening active</span><strong>{recruitmentAgents.totals?.screening_active || 0}</strong></div>
          <div><PhoneCall size={18} /><span>Interviews active</span><strong>{recruitmentAgents.totals?.interview_active || 0}</strong></div>
          <div><UserCheck size={18} /><span>Handoffs ready</span><strong>{recruitmentAgents.totals?.handoffs_ready || 0}</strong></div>
          <div><BarChart3 size={18} /><span>Response rate</span><strong>{recruitmentAgents.kpis?.response_rate || 0}%</strong></div>
          <div><ClipboardList size={18} /><span>Human review tasks</span><strong>{recruitmentAgents.operational_queue?.open_review_tasks || 0}</strong></div>
        </div>
        <div className="ai-agent-target-grid">
          {(recruitmentAgents.kpi_scorecard || []).map((kpi) => (
            <div className="ai-agent-target-card" data-status={kpi.status === "On target" ? "good" : "watch"} key={kpi.key}>
              <span>{kpi.label}</span>
              <strong>{kpi.actual}{kpi.unit === "%" ? "%" : "h"}</strong>
              <small>{kpi.target_label || `Target ${kpi.target}${kpi.unit === "%" ? "%" : "h"}`} - {kpi.status}</small>
            </div>
          ))}
        </div>
        <div className="ai-agent-layout">
          <div className="ai-stack-form ai-agent-control">
            <label>
              Candidate / application
              <select
                value={agentForm.applicationId || selectedAgentApplication?.application_id || ""}
                onChange={(event) => setAgentForm({ ...agentForm, applicationId: event.target.value })}
              >
                {automationCandidates.map((candidate) => (
                  <option key={candidate.application_id} value={candidate.application_id}>
                    {candidate.req_code} - {candidate.candidate_name} - {candidate.stage}
                  </option>
                ))}
              </select>
            </label>
            <div className="ai-send-options">
              <div>
                <span>Send to candidate</span>
                <strong>Candidate delivery options</strong>
                <small>
                  Screening is sent through WhatsApp. The technical interview can be sent as a private web link or WhatsApp message, and the delivery receipt appears below after sending.
                </small>
              </div>
              <label>
                Interview delivery
                <select value={agentForm.interviewMode} onChange={(event) => setAgentForm({ ...agentForm, interviewMode: event.target.value })}>
                  <option value="web_link">Web link</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </label>
            </div>
            <div className="ai-send-action-grid">
              <div className="ai-send-card">
                <div>
                  <MessageCircle size={18} />
                  <strong>WhatsApp screening</strong>
                </div>
                <p>Candidate receives the JD summary, consent-aware screening questions, resume request, and recruiter slot options on WhatsApp.</p>
                <button
                  className="primary-button"
                  type="button"
                  disabled={busyAction === "whatsapp-agent" || !selectedAgentApplication}
                  onClick={() => runAction("whatsapp-agent", async () => {
                    const result = await api("/api/ai-insights/agents/whatsapp-screening/start", {
                      method: "POST",
                      body: JSON.stringify({
                        application_id: Number(agentForm.applicationId || selectedAgentApplication?.application_id),
                        language: "English",
                        include_jd_pdf: true
                      })
                    });
                    setAgentResult({ kind: "whatsapp", ...result });
                    setAgentForm((current) => ({ ...current, replyRunId: String(result.run.id) }));
                  })}
                >
                  {busyAction === "whatsapp-agent" ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                  Send WhatsApp screening
                </button>
              </div>
              <div className="ai-send-card">
                <div>
                  <PhoneCall size={18} />
                  <strong>AI technical interview</strong>
                </div>
                <p>{agentForm.interviewMode === "whatsapp" ? "Candidate receives the AI interview link through WhatsApp." : "Candidate receives a private web interview link tied to this application."}</p>
                <button
                  className="primary-button secondary-primary"
                  type="button"
                  disabled={busyAction === "technical-agent" || !selectedAgentApplication}
                  onClick={() => runAction("technical-agent", async () => {
                    const result = await api("/api/ai-insights/agents/interview/start", {
                      method: "POST",
                      body: JSON.stringify({
                        application_id: Number(agentForm.applicationId || selectedAgentApplication?.application_id),
                        delivery_mode: agentForm.interviewMode,
                        duration_minutes: 30
                      })
                    });
                    setAgentResult({ kind: "interview", ...result });
                  })}
                >
                  {busyAction === "technical-agent" ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                  {agentForm.interviewMode === "whatsapp" ? "Send AI interview on WhatsApp" : "Send AI interview web link"}
                </button>
              </div>
            </div>
            <label>
              Record candidate reply / webhook result
              <select value={agentForm.replyRunId || selectedReplyRun?.id || ""} onChange={(event) => setAgentForm({ ...agentForm, replyRunId: event.target.value })}>
                {agentRuns.map((run) => (
                  <option key={run.id} value={run.id}>
                    #{run.id} - {run.candidate_name || "Candidate"} - {run.status}
                  </option>
                ))}
              </select>
            </label>
            <div className="ai-inline-form">
              <input value={agentForm.replyMessage} onChange={(event) => setAgentForm({ ...agentForm, replyMessage: event.target.value })} placeholder="Interested, Need more details, STOP..." />
              <button
                className="small-action inline-action"
                type="button"
                disabled={busyAction === "agent-reply" || !selectedReplyRun}
                onClick={() => runAction("agent-reply", async () => {
                  const result = await api(`/api/ai-insights/agents/${agentForm.replyRunId || selectedReplyRun?.id}/reply`, {
                    method: "POST",
                    body: JSON.stringify({
                      message: agentForm.replyMessage,
                      qualifier_updates: Object.fromEntries(Object.entries(agentQualifiers).filter(([, value]) => String(value || "").trim()))
                    })
                  });
                  setAgentResult({ kind: "reply", ...result });
                })}
              >
                Save reply
              </button>
            </div>
            <div className="ai-qualifier-panel">
              <div>
                <span>Screening qualifiers</span>
                <strong>Attach candidate answers to the handoff</strong>
              </div>
              <div className="optimizer-rule-grid">
                <label>
                  Current CTC
                  <input value={agentQualifiers.current_ctc} onChange={(event) => setAgentQualifiers({ ...agentQualifiers, current_ctc: event.target.value })} placeholder="e.g. AED 18,000" />
                </label>
                <label>
                  Expected CTC
                  <input value={agentQualifiers.expected_ctc} onChange={(event) => setAgentQualifiers({ ...agentQualifiers, expected_ctc: event.target.value })} placeholder="e.g. AED 22,000" />
                </label>
                <label>
                  Notice days
                  <input value={agentQualifiers.notice_days} onChange={(event) => setAgentQualifiers({ ...agentQualifiers, notice_days: event.target.value })} placeholder="e.g. 30" />
                </label>
                <label>
                  Current location
                  <input value={agentQualifiers.location} onChange={(event) => setAgentQualifiers({ ...agentQualifiers, location: event.target.value })} placeholder="e.g. Dubai, UAE" />
                </label>
                <label>
                  Visa / work authorization
                  <input value={agentQualifiers.visa_status} onChange={(event) => setAgentQualifiers({ ...agentQualifiers, visa_status: event.target.value })} placeholder="e.g. GCC work authorized" />
                </label>
                <label>
                  Relocation
                  <input value={agentQualifiers.relocation} onChange={(event) => setAgentQualifiers({ ...agentQualifiers, relocation: event.target.value })} placeholder="e.g. Open to Riyadh" />
                </label>
              </div>
              <label>
                Preferred timing
                <input value={agentQualifiers.preferred_timing_window} onChange={(event) => setAgentQualifiers({ ...agentQualifiers, preferred_timing_window: event.target.value })} placeholder="e.g. Weekdays after 3 PM GST" />
              </label>
            </div>
            <button
              className="small-action inline-action"
              type="button"
              disabled={busyAction === "agent-scorecard" || !selectedReplyRun || selectedReplyRun.agent_type !== "ai_technical_interview"}
              onClick={() => runAction("agent-scorecard", async () => {
                const questions = selectedReplyRun.handoff?.question_set?.length ? selectedReplyRun.handoff.question_set : [
                  { id: 1, question: "Describe a practical implementation challenge you solved." },
                  { id: 2, question: "How would you validate the solution with stakeholders?" }
                ];
                const result = await api(`/api/ai-insights/agents/${selectedReplyRun.id}/interview/submit`, {
                  method: "POST",
                  body: JSON.stringify({
                    answers: questions.slice(0, 5).map((question, index) => ({
                      question_id: question.id,
                      question: question.question,
                      answer: `Candidate gave a structured role-specific answer for ${question.question}`,
                      score: index < 3 ? 4 : 3
                    })),
                    communication_score: 4,
                    integrity_flags: []
                  })
                });
                setAgentResult({ kind: "scorecard", ...result });
              })}
            >
              {busyAction === "agent-scorecard" ? "Creating scorecard" : "Complete AI interview scorecard"}
            </button>
            <div className="ai-decision-actions" aria-label="Human-confirmed AI interview decision">
              <button
                className="small-action inline-action"
                type="button"
                disabled={busyAction === "agent-decision-proceed" || !canConfirmAiInterviewDecision}
                onClick={() => runAction("agent-decision-proceed", async () => {
                  const result = await api(`/api/ai-insights/agents/${selectedReplyRun.id}/interview/decision`, {
                    method: "POST",
                    body: JSON.stringify({
                      decision: "proceed",
                      notes: "Human confirmed the AI scorecard can proceed to recruiter review.",
                      send_candidate_message: true
                    })
                  });
                  setAgentResult({ kind: "decision", ...result });
                })}
              >
                Confirm proceed
              </button>
              <button data-action-tone="return"
                className="small-action inline-action"
                type="button"
                disabled={busyAction === "agent-decision-hold" || !canConfirmAiInterviewDecision}
                onClick={() => runAction("agent-decision-hold", async () => {
                  const result = await api(`/api/ai-insights/agents/${selectedReplyRun.id}/interview/decision`, {
                    method: "POST",
                    body: JSON.stringify({
                      decision: "hold",
                      notes: "Human review placed the AI scorecard on hold for recruiter validation.",
                      send_candidate_message: true
                    })
                  });
                  setAgentResult({ kind: "decision", ...result });
                })}
              >
                Hold for recruiter review
              </button>
              <button
                className="small-action ghost-action"
                type="button"
                disabled={busyAction === "agent-decision-close" || !canConfirmAiInterviewDecision}
                onClick={() => runAction("agent-decision-close", async () => {
                  const result = await api(`/api/ai-insights/agents/${selectedReplyRun.id}/interview/decision`, {
                    method: "POST",
                    body: JSON.stringify({
                      decision: "not_suitable",
                      notes: "Human confirmed the candidate is not suitable for this role after reviewing the AI scorecard.",
                      send_candidate_message: true
                    })
                  });
                  setAgentResult({ kind: "decision", ...result });
                })}
              >
                Confirm not suitable
              </button>
            </div>
            <button
              className="small-action inline-action"
              type="button"
              disabled={busyAction === "agent-nudge" || !selectedReplyRun || ["Completed", "Closed", "Declined"].includes(selectedReplyRun.status)}
              onClick={() => runAction("agent-nudge", async () => {
                const result = await api(`/api/ai-insights/agents/${selectedReplyRun.id}/nudge`, {
                  method: "POST",
                  body: JSON.stringify({
                    nudge_type: selectedReplyRun.agent_type === "ai_technical_interview" ? "interview_reminder_24h" : "24h_follow_up"
                  })
                });
                setAgentResult({ kind: "nudge", ...result });
              })}
            >
              {busyAction === "agent-nudge" ? "Sending reminder" : "Send agent reminder"}
            </button>
            <button
              className="small-action inline-action"
              type="button"
              disabled={busyAction === "agent-final-nudge" || !selectedReplyRun || selectedReplyRun.agent_type !== "whatsapp_screening" || ["Completed", "Closed", "Declined", "Unresponsive", "Handoff Ready"].includes(selectedReplyRun.status)}
              onClick={() => runAction("agent-final-nudge", async () => {
                const result = await api(`/api/ai-insights/agents/${selectedReplyRun.id}/nudge`, {
                  method: "POST",
                  body: JSON.stringify({ nudge_type: "72h_final" })
                });
                setAgentResult({ kind: "nudge", ...result });
              })}
            >
              {busyAction === "agent-final-nudge" ? "Sending final nudge" : "Send 72h final nudge"}
            </button>
            <button
              className="small-action ghost-action"
              type="button"
              disabled={busyAction === "agent-unresponsive" || !selectedReplyRun || selectedReplyRun.agent_type !== "whatsapp_screening" || ["Completed", "Closed", "Declined", "Unresponsive", "Handoff Ready"].includes(selectedReplyRun.status)}
              onClick={() => runAction("agent-unresponsive", async () => {
                const result = await api(`/api/ai-insights/agents/${selectedReplyRun.id}/mark-unresponsive`, {
                  method: "POST"
                });
                setAgentResult({ kind: "unresponsive", ...result });
              })}
            >
              {busyAction === "agent-unresponsive" ? "Closing as unresponsive" : "Mark unresponsive"}
            </button>
            <button
              className="small-action inline-action"
              type="button"
              disabled={busyAction === "agent-digest"}
              onClick={() => runAction("agent-digest", async () => {
                const result = await api("/api/ai-insights/agents/daily-digest", {
                  method: "POST"
                });
                setAgentResult({ kind: "daily-digest", ...result });
              })}
            >
              {busyAction === "agent-digest" ? "Creating digest" : "Create daily digest"}
            </button>
            <button
              className="small-action inline-action"
              type="button"
              disabled={busyAction === "agent-slots" || !selectedReplyRun || selectedReplyRun.agent_type !== "whatsapp_screening"}
              onClick={() => runAction("agent-slots", async () => {
                const result = await api(`/api/ai-insights/agents/${agentForm.replyRunId || selectedReplyRun?.id}/offer-slots`, {
                  method: "POST",
                  body: JSON.stringify({ duration_minutes: 30 })
                });
                setAgentResult({ kind: "slots", ...result });
              })}
            >
              {busyAction === "agent-slots" ? "Offering slots" : "Offer 3 recruiter slots"}
            </button>
            <label>
              Question bank JSON import
              <textarea
                value={questionBankImportText}
                onChange={(event) => setQuestionBankImportText(event.target.value)}
                placeholder='Paste {"questions":[{"role_title":"...","skill_theme":"Technical","difficulty":"medium","question":"...","answer_key":"..."}]}'
                rows={5}
              />
            </label>
            <button
              className="small-action inline-action"
              type="button"
              disabled={busyAction === "question-bank-import" || !questionBankImportText.trim()}
              onClick={() => runAction("question-bank-import", async () => {
                const payload = JSON.parse(questionBankImportText);
                const result = await api("/api/ai-insights/agents/question-bank/import", {
                  method: "POST",
                  body: JSON.stringify(payload)
                });
                setAgentResult({ kind: "question-bank", ...result });
                setQuestionBankImportText("");
              })}
            >
              {busyAction === "question-bank-import" ? "Importing question bank" : "Import question bank"}
            </button>
          </div>
          <div className="ai-agent-status">
            <div className="ai-status-box">
              <strong>Question bank</strong>
              <span>{recruitmentAgents.question_bank?.active_questions || 0} active questions across {recruitmentAgents.question_bank?.roles_covered || 0} role families</span>
              <span>Interview completion: {recruitmentAgents.kpis?.interview_completion || 0}%</span>
              <span>Recruiter time saved: {recruitmentAgents.kpis?.recruiter_time_saved_hours || 0}h</span>
            </div>
            <div className="ai-status-box">
              <strong>Human review queue</strong>
              <span>{recruitmentAgents.operational_queue?.open_review_tasks || 0} open, {recruitmentAgents.operational_queue?.overdue_review_tasks || 0} overdue</span>
              <span>{recruitmentAgents.operational_queue?.high_priority_open || 0} high-priority agent reviews</span>
              <span>{recruitmentAgents.operational_queue?.completion_rate || 0}% review-task completion</span>
            </div>
            <div className="ai-status-box">
              <strong>Daily digest</strong>
              <span>{recruitmentAgents.daily_digest?.totals?.runs_updated || 0} runs updated in 24h</span>
              <span>{recruitmentAgents.daily_digest?.totals?.handoff_ready || 0} handoffs, {recruitmentAgents.daily_digest?.totals?.scorecards_ready || 0} scorecards, {recruitmentAgents.daily_digest?.totals?.escalations || 0} escalations</span>
              <span>{recruitmentAgents.daily_digest?.latest_movements?.[0]?.req_code || "No latest movement"} {recruitmentAgents.daily_digest?.latest_movements?.[0]?.status || ""}</span>
            </div>
            <div className="ai-status-box">
              <strong>Guardrails</strong>
              {(recruitmentAgents.guardrails || []).slice(0, 6).map((item) => <span key={item}>{item}</span>)}
            </div>
            <div className="ai-status-box">
              <strong>Fairness audit</strong>
              <span>{recruitmentAgents.fairness_audit?.sample_size || 0} AI interview scorecards reviewed</span>
              <span>{recruitmentAgents.fairness_audit?.reliability_note || "No scorecards ready for fairness monitoring yet."}</span>
              {(recruitmentAgents.fairness_audit?.dimensions || []).slice(0, 2).map((dimension) => (
                <span key={dimension.dimension}>
                  {dimension.dimension}: {(dimension.buckets || []).slice(0, 3).map((bucket) => `${bucket.label} ${bucket.average_score}%/${bucket.reliability}`).join("; ") || "No buckets"}
                </span>
              ))}
            </div>
            <div className="ai-status-box">
              <strong>Calibration gate</strong>
              <span>{recruitmentAgents.calibration_audit?.completed_pairs || 0}/{recruitmentAgents.calibration_audit?.target_pairs || 30} manual comparisons</span>
              <span>{recruitmentAgents.calibration_audit?.readiness || "collect_more_manual_comparisons"}</span>
              <span>{recruitmentAgents.calibration_audit?.average_variance === null || recruitmentAgents.calibration_audit?.average_variance === undefined ? "Variance pending" : `${recruitmentAgents.calibration_audit.average_variance} point average variance`}</span>
              <span>{recruitmentAgents.calibration_audit?.next_action || "Run shadow interviews before threshold tuning."}</span>
            </div>
            <div className="ai-status-box">
              <strong>Weekly drop-off</strong>
              {(recruitmentAgents.weekly_dropoff || []).slice(0, 4).map((item) => (
                <span key={item.week}>{item.week}: {item.dropoff} dropped from {item.started} started, {item.handoff_ready} handoff ready</span>
              ))}
              {!(recruitmentAgents.weekly_dropoff || []).length && <span>No agent run history yet</span>}
            </div>
          </div>
        </div>
        {agentResult && (
          <div className="ai-output ai-agent-result">
            <strong>{agentResult.kind === "decision" ? "Human AI interview decision recorded" : agentResult.kind === "slots" ? "Recruiter slots offered" : agentResult.kind === "daily-digest" ? "Daily digest created" : agentResult.kind === "question-bank" ? "Question bank imported" : agentResult.kind === "unresponsive" ? "Candidate marked unresponsive" : agentResult.kind === "nudge" ? "Agent reminder queued" : agentResult.kind === "scorecard" ? "AI scorecard ready" : agentResult.kind === "interview" ? "AI technical interview prepared" : agentResult.kind === "reply" ? "Candidate reply recorded" : "WhatsApp screening started"}</strong>
            <p>{agentResult.run?.recommendation || agentResult.run?.current_step || agentResult.message}</p>
            {agentResult.handoff?.req_code && <span>Handoff: {agentResult.handoff.req_code} - {agentResult.handoff.candidate?.name}</span>}
            {agentResult.delivery && (
              <span>
                Delivery: {agentResult.delivery.channel} / {agentResult.delivery.mode} - {agentResult.delivery.status}
                {agentResult.delivery.outbox_event_id ? ` - outbox #${agentResult.delivery.outbox_event_id}` : ""}
                {agentResult.delivery.recipient ? ` - ${agentResult.delivery.recipient}` : ""}
              </span>
            )}
            {agentResult.delivery?.link && <span>Candidate receives link: {agentResult.delivery.link}</span>}
            {agentResult.kind === "whatsapp" && agentResult.message && <span>Candidate message: {agentResult.message}</span>}
            {agentResult.task?.id && <span>Recruiter review task #{agentResult.task.id} created in Planning Module.</span>}
            {agentResult.interview?.meeting_link && <span>Interview link: {agentResult.interview.meeting_link}</span>}
            {agentResult.reminders?.length ? <span>{agentResult.reminders.length} interview reminder records queued.</span> : null}
            {agentResult.questions?.length ? <span>{agentResult.questions.length} governed questions selected for human-review scorecard.</span> : null}
            {agentResult.scorecard?.overall ? <span>Scorecard #{agentResult.scorecard.id}: {agentResult.scorecard.overall}% overall, human review required.</span> : null}
            {agentResult.question_bank?.active_questions ? <span>{agentResult.question_bank.active_questions} active questions across {agentResult.question_bank.roles_covered} roles.</span> : null}
            {agentResult.slots?.length ? <span>{agentResult.slots.length} candidate-selectable recruiter slots were sent.</span> : null}
          </div>
        )}
        <div className="ai-agent-run-list">
          {agentRuns.slice(0, 6).map((run) => (
            <div className="prediction-row" key={run.id}>
              <StatusPill value={run.status} />
              <span>{run.agent_type.replaceAll("_", " ")} - {run.candidate_name || "Candidate"} - {run.req_code || "No req"} - {run.current_step.replaceAll("_", " ")}</span>
              {run.agent_type === "ai_technical_interview" && (
                <button className="small-action inline-action" type="button" onClick={() => window.open(`/candidate/ai-interview/${run.id}`, "_blank", "noopener,noreferrer")}>
                  Open candidate link
                </button>
              )}
            </div>
          ))}
          {!agentRuns.length && <p className="muted-copy">No AI recruitment agent runs yet. Start WhatsApp screening or a technical interview from the controls above.</p>}
        </div>
      </section>

      <div className="ai-section-heading">
        <span>Matching</span>
        <h2>Rank candidates, parse CVs, and search talent</h2>
      </div>
      <section className="panel cv-optimizer-panel" id="cv-optimizer" data-action-target="cv-optimizer" tabIndex={-1}>
        <div className="panel-heading">
          <div>
            <span>Role-specific CV intelligence</span>
            <h2>AI Job Role CV Optimizer</h2>
          </div>
          <StatusPill value={optimizerResult ? `${optimizerResult.summary.applications_analyzed} CVs analyzed` : "Ready"} />
        </div>
        <div className="cv-optimizer-controls">
          <label>
            <span>Job role / requisition</span>
            <select value={optimizerReqId || selectedOptimizerReq?.id || ""} onChange={(event) => setOptimizerReqId(event.target.value)}>
              {optimizerRequisitions.map((req) => (
                <option key={req.id} value={req.id}>
                  {req.req_code} - {req.title} ({req.submitted_candidates || req.applications?.length || 0} applications)
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary-button"
            type="button"
            title={selectedOptimizerReq ? "Analyze and rank applicants for this selected job role" : "No requisition has applications yet"}
            disabled={busyAction === "cv-optimizer" || !selectedOptimizerReq}
            onClick={() => runAction("cv-optimizer", async () => {
              const reqId = optimizerReqId || selectedOptimizerReq?.id;
              const result = await api(`/api/requisitions/${reqId}/cv-optimizer`, {
                method: "POST",
                body: JSON.stringify({
                  weights: {
                    skills_match: optimizerParameters.skills_match,
                    experience_fit: optimizerParameters.experience_fit,
                    assessment_score: optimizerParameters.assessment_score,
                    profile_quality: optimizerParameters.profile_quality,
                    semantic_resume_match: optimizerParameters.semantic_resume_match,
                    resume_recency: optimizerParameters.resume_recency
                  },
                  max_notice_days: optimizerParameters.max_notice_days,
                  budget_strictness: optimizerParameters.budget_strictness,
                  minimum_shortlist_score: optimizerParameters.minimum_shortlist_score
                })
              });
              setOptimizerResult(result);
              setSelectedOptimizerCandidateId(result.top_candidates?.[0]?.application_id || null);
            })}
          >
            {busyAction === "cv-optimizer" ? <Loader2 className="spin" size={16} /> : <BrainCircuit size={16} />}
            Analyze best CVs
          </button>
        </div>
        <div className="optimizer-parameter-panel">
          <div className="panel-heading compact-heading">
            <div>
              <span>HR ranking parameters</span>
              <h2>Choose what AI should prioritize</h2>
            </div>
            <StatusPill value={`Weight total ${optimizerWeightTotal}`} />
          </div>
          <div className="optimizer-weight-grid">
            {[
              ["skills_match", "Required skills"],
              ["experience_fit", "Experience fit"],
              ["assessment_score", "Assessment score"],
              ["profile_quality", "Profile quality"],
              ["semantic_resume_match", "Semantic CV match"],
              ["resume_recency", "Resume recency"]
            ].map(([key, label]) => (
              <label className="optimizer-slider" key={key}>
                <span>{label}</span>
                <div>
                  <input type="range" min="0" max="50" value={optimizerParameters[key]} onChange={(event) => updateOptimizerParameter(key, Number(event.target.value))} />
                  <strong>{optimizerParameters[key]}</strong>
                </div>
              </label>
            ))}
          </div>
          <div className="optimizer-rule-grid">
            <label>
              <span>Maximum notice period</span>
              <input type="number" min="0" max="365" value={optimizerParameters.max_notice_days} onChange={(event) => updateOptimizerParameter("max_notice_days", Number(event.target.value))} />
            </label>
            <label>
              <span>Budget strictness</span>
              <select value={optimizerParameters.budget_strictness} onChange={(event) => updateOptimizerParameter("budget_strictness", event.target.value)}>
                <option value="flexible">Flexible</option>
                <option value="standard">Standard</option>
                <option value="strict">Strict</option>
              </select>
            </label>
            <label>
              <span>Minimum shortlist score</span>
              <input type="number" min="0" max="100" value={optimizerParameters.minimum_shortlist_score} onChange={(event) => updateOptimizerParameter("minimum_shortlist_score", Number(event.target.value))} />
            </label>
          </div>
        </div>
        {!optimizerRequisitions.length && (
          <p className="muted-copy">No job roles have applications yet. Once applicants submit CVs or trial data is loaded, the optimizer can rank them per role.</p>
        )}
        {optimizerResult && (
          <>
            <div className="cv-optimizer-summary">
              <div><span>Role</span><strong>{optimizerResult.role.req_code}</strong><small>{optimizerResult.role.title}</small></div>
              <div><span>Analyzed</span><strong>{optimizerResult.summary.applications_analyzed}</strong><small>CVs/applications</small></div>
              <div><span>Strong matches</span><strong>{optimizerResult.summary.strong_matches}</strong><small>Eligible score 70+</small></div>
              <div><span>Shortlist size</span><strong>{optimizerResult.summary.recommended_shortlist_size}</strong><small>AI recommendation</small></div>
            </div>
            <div className="cv-optimizer-parameters">
              <div>
                <h3>Role parameters used</h3>
                <div className="tag-row">
                  {optimizerResult.role.required_skills.slice(0, 8).map((skill) => <em key={skill}>{skill}</em>)}
                </div>
                <p>{Object.entries(optimizerResult.parameters).filter(([, value]) => !Array.isArray(value)).map(([key, value]) => `${key.replaceAll("_", " ")} ${value}`).join(" - ")}</p>
              </div>
              <div>
                <h3>Source mix</h3>
                {(optimizerResult.source_mix || []).slice(0, 4).map((source) => (
                  <span key={source.source}>{source.source}: {source.applications} apps, avg {source.average_score}</span>
                ))}
              </div>
            </div>
            <div className="cv-optimizer-detail-layout">
              <div className="cv-candidate-list">
                {optimizerResult.top_candidates.map((candidate) => (
                  <article
                    className={cx("cv-candidate-card", selectedOptimizerCandidate?.application_id === candidate.application_id && "selected")}
                    key={candidate.application_id}
                    onClick={() => setSelectedOptimizerCandidateId(candidate.application_id)}
                  >
                    <div className="cv-rank">
                      <span>#{candidate.rank}</span>
                      <strong>{candidate.score}</strong>
                    </div>
                    <div>
                      <div className="cv-candidate-head">
                        <div>
                          <strong>{candidate.candidate.full_name}</strong>
                          <span>{candidate.source} - {candidate.stage} - {candidate.candidate.location}</span>
                        </div>
                        <StatusPill value={candidate.eligibility_status} />
                      </div>
                      <div className="tag-row">
                        {candidate.matched_skills.slice(0, 5).map((skill) => <em key={skill}>{skill}</em>)}
                      </div>
                      <p>{candidate.ai_summary || candidate.recruiter_next_step}</p>
                      <button
                        className="small-action inline-action"
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedOptimizerCandidateId(candidate.application_id);
                        }}
                      >
                        Open details
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {selectedOptimizerCandidate && (
                <OperationalRecordPanel
                  title={selectedOptimizerCandidate.candidate.full_name}
                  subtitle={`${optimizerResult.role.req_code} - ${optimizerResult.role.title}`}
                  status={selectedOptimizerCandidate.eligibility_status}
                  metrics={[
                    { label: "AI rank", value: `#${selectedOptimizerCandidate.rank}` },
                    { label: "Match score", value: selectedOptimizerCandidate.score },
                    { label: "Confidence", value: selectedOptimizerCandidate.confidence ? `${selectedOptimizerCandidate.confidence}%` : "Calibrating" },
                    { label: "Rank probability", value: selectedOptimizerCandidate.rank_probability ? `${selectedOptimizerCandidate.rank_probability}%` : "N/A" }
                  ]}
                  sections={[
                    { title: "Advanced scoring", rows: [
                      { label: "Stage", value: selectedOptimizerCandidate.stage },
                      { label: "Source", value: selectedOptimizerCandidate.source },
                      { label: "Uncertainty", value: selectedOptimizerCandidate.uncertainty ? `${selectedOptimizerCandidate.uncertainty}%` : "N/A" },
                      { label: "Method", value: selectedOptimizerCandidate.advanced_scoring?.ensemble || "semantic-vector + weighted-feature-rank-fusion" }
                    ]},
                    { title: "Candidate profile", rows: [
                      { label: "Email", value: selectedOptimizerCandidate.candidate.email },
                      { label: "Location", value: selectedOptimizerCandidate.candidate.location },
                      { label: "Work auth", value: selectedOptimizerCandidate.candidate.work_auth },
                      { label: "Notice", value: `${selectedOptimizerCandidate.candidate.notice_period_days ?? 0} days` },
                      { label: "Expected CTC", value: selectedOptimizerCandidate.candidate.expected_ctc ? formatMoney(selectedOptimizerCandidate.candidate.expected_ctc, optimizerResult.role.currency) : "Not set" },
                      { label: "Languages", value: selectedOptimizerCandidate.candidate.languages?.join(", ") || "Not set" }
                    ]},
                    { title: "Matched skills", badge: `${selectedOptimizerCandidate.matched_skills.length}`, tags: selectedOptimizerCandidate.matched_skills },
                    { title: "Missing skills", badge: `${selectedOptimizerCandidate.missing_skills.length}`, tags: selectedOptimizerCandidate.missing_skills.length ? selectedOptimizerCandidate.missing_skills : ["No major gaps"] },
                    { title: "Scoring factors", rows: (selectedOptimizerCandidate.top_factors || []).map((factor) => ({ label: factor.factor.replaceAll("_", " "), value: factor.value })) },
                    { title: "AI CV analysis", copy: selectedOptimizerCandidate.ai_summary || selectedOptimizerCandidate.recruiter_next_step },
                    { title: "Strengths", tags: selectedOptimizerCandidate.ai_strengths?.length ? selectedOptimizerCandidate.ai_strengths : selectedOptimizerCandidate.matched_skills.slice(0, 4) },
                    { title: "Risks / review points", tags: [...(selectedOptimizerCandidate.hard_filters || []), ...(selectedOptimizerCandidate.ai_risks || []), ...(selectedOptimizerCandidate.missing_skills || []).slice(0, 3)].length ? [...(selectedOptimizerCandidate.hard_filters || []), ...(selectedOptimizerCandidate.ai_risks || []), ...(selectedOptimizerCandidate.missing_skills || []).slice(0, 3)] : ["No major AI risk flagged"] },
                    { title: "Recruiter next step", copy: selectedOptimizerCandidate.recruiter_next_step }
                  ]}
                />
              )}
            </div>
          </>
        )}
      </section>
      <div className="ai-workbench-grid ai-compact-workbench">
        <section className="panel ai-workbench-card" id="semantic-search" data-action-target="semantic-search" tabIndex={-1}>
          <div className="panel-heading"><div><span>Candidate intelligence</span><h2>Semantic candidate search</h2></div><StatusPill value={semanticResult?.mode || "SQL fallback"} /></div>
          <form
            className="ai-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              runAction("semantic", async () => {
                setSemanticResult(await api("/api/ai-insights/semantic-search", {
                  method: "POST",
                  body: JSON.stringify({ query: semanticQuery })
                }));
              });
            }}
          >
            <input value={semanticQuery} onChange={(event) => setSemanticQuery(event.target.value)} placeholder="Search by skills, intent, location, or role context" />
            <button className="primary-button" type="submit" disabled={busyAction === "semantic"}>{busyAction === "semantic" ? <Loader2 className="spin" size={16} /> : <Search size={16} />} Search</button>
          </form>
          <div className="ai-result-list">
            {(semanticResult?.results || []).map((item) => (
              <div className="ai-result-row" key={item.candidate.id}>
                <div className="candidate-score">{item.score}</div>
                <div>
                  <strong>{item.candidate.full_name}</strong>
                  <span>{item.reason}</span>
                  <div className="tag-row">{item.matched_terms.map((term) => <em key={term}>{term}</em>)}</div>
                </div>
              </div>
            ))}
            {semanticResult && !semanticResult.results?.length && <p className="muted-copy">No candidates matched the current SQL profile snapshot.</p>}
          </div>
        </section>

        <section className="panel ai-workbench-card" id="resume-parsing-queue" data-action-target="resume-parsing-queue" tabIndex={-1}>
          <div className="panel-heading"><div><span>Resume parsing</span><h2>Parsing queue</h2></div><StatusPill value={readiness.resume_parsing?.status || "Feature gated"} /></div>
          <p className="muted-copy">Queues uploaded CVs for extraction of skills, education, certifications, employment history, languages, and profile quality signals.</p>
          <button
            className="small-action inline-action"
            type="button"
            disabled={busyAction === "parse"}
            onClick={() => runAction("parse", async () => {
              setParseQueue(await api("/api/ai-insights/resume-parsing/queue", { method: "POST", body: JSON.stringify({}) }));
            })}
          >
            {busyAction === "parse" ? "Queueing" : "Queue pending resumes"}
          </button>
          {parseQueue && (
            <div className="ai-status-box parsing-queue-status">
              <strong>{parseQueue.queue_mode === "review" ? "No pending resumes - latest parsed CVs shown" : `${parseQueue.queued} documents queued`}</strong>
              <span>{parseQueue.provider_status}</span>
              {!!parseQueue.documents?.length && (
                <div className="route-simple-list parsing-queue-list">
                  {parseQueue.documents.slice(0, 8).map((document) => (
                    <button className="ai-action-result-row" type="button" key={document.id} onClick={() => document.candidate_id && onNavigate?.(`/app/candidates/${document.candidate_id}`)}>
                      <strong>{document.candidate_name || document.file_name}</strong>
                      <span>{document.file_name}</span>
                      <small>{document.status || "Queued"}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <div className="ai-section-heading">
        <span>Content</span>
        <h2>Improve job descriptions and candidate messages</h2>
      </div>
      <div className="ai-workbench-grid ai-compact-workbench">
        <section className="panel ai-workbench-card jd-optimizer-card" id="jd-optimizer" data-action-target="jd-optimizer" tabIndex={-1}>
          <div className="panel-heading">
            <div><span>Job intelligence</span><h2>Job Description optimizer</h2></div>
            <StatusPill value={jdResult?.provider_mode || "Local AI ready"} />
          </div>
          <div className="jd-optimizer-intro">
            <strong>What this optimizer does</strong>
            <p>It reviews the full job description for clarity, missing hiring information, role-skill alignment, biased or exclusionary wording, channel formatting, and Arabic/localization readiness. Applying the result creates a governed version before changing the requisition.</p>
          </div>
          <form
            className="ai-stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              runAction("jd", async () => {
                const result = jdForm.mode === "requisition" && selectedJdRequisition
                  ? await api(`/api/ai/requisitions/${selectedJdRequisition.id}/jd-optimize`, { method: "POST", body: JSON.stringify({}) })
                  : await api("/api/ai-insights/jd-optimize", { method: "POST", body: JSON.stringify(jdForm) });
                setJdResult(result);
                if (jdForm.mode === "requisition" && selectedJdRequisition) await loadJdVersions(selectedJdRequisition.id);
              });
            }}
          >
            <div className="segmented-control jd-mode-control">
              <button className={jdForm.mode === "requisition" ? "active" : ""} type="button" onClick={() => setJdForm({ ...jdForm, mode: "requisition" })}>Existing requisition</button>
              <button className={jdForm.mode === "draft" ? "active" : ""} type="button" onClick={() => setJdForm({ ...jdForm, mode: "draft" })}>Standalone draft</button>
            </div>
            {jdForm.mode === "requisition" && (
              <label>Requisition
                <select
                  value={jdForm.requisitionId || selectedJdRequisition?.id || ""}
                  onChange={(event) => {
                    const req = requisitions.find((item) => String(item.id) === event.target.value);
                    setJdForm({
                      ...jdForm,
                      requisitionId: event.target.value,
                      title: req?.title || jdForm.title,
                      skills: (req?.required_skills || []).join(", "),
                      preferredSkills: (req?.nice_to_have || []).join(", "),
                      summary: req?.jd_summary || jdForm.summary
                    });
                    setJdResult(null);
                    setJdVersions([]);
                  }}
                >
                  {requisitions.map((req) => <option key={req.id} value={req.id}>{req.req_code} - {req.title}</option>)}
                </select>
              </label>
            )}
            <label>Role title
              <input aria-label="Job Description title" value={jdForm.title} onChange={(event) => setJdForm({ ...jdForm, title: event.target.value })} />
            </label>
            <label>Required skills
              <input aria-label="Job Description required skills" value={jdForm.skills} onChange={(event) => setJdForm({ ...jdForm, skills: event.target.value })} />
            </label>
            <label>Preferred skills
              <input aria-label="Job Description preferred skills" value={jdForm.preferredSkills} onChange={(event) => setJdForm({ ...jdForm, preferredSkills: event.target.value })} />
            </label>
            <label>Full job description summary
              <textarea aria-label="Full Job Description summary" value={jdForm.summary} onChange={(event) => setJdForm({ ...jdForm, summary: event.target.value })} />
            </label>
            <button className="primary-button" type="submit" disabled={busyAction === "jd"}>{busyAction === "jd" ? <Loader2 className="spin" size={16} /> : <Sparkles size={16} />} Optimize Job Description</button>
          </form>
          <JdOptimizationResult
            result={jdResult}
            versions={jdVersions}
            requisitionMode={jdForm.mode === "requisition"}
            selectedRequisition={selectedJdRequisition}
            busyAction={busyAction}
            formatDate={formatDate}
            onApply={() => setJdApplyRequest({ requisition: selectedJdRequisition, payload: jdApplyPayload() })}
            onSaveVersion={() => runAction("jd-save-version", async () => {
              const payload = jdApplyPayload();
              await api(`/api/requisitions/${selectedJdRequisition.id}/job-description/versions`, {
                method: "POST",
                body: JSON.stringify({ ...payload, provider_mode: jdResult.provider_mode })
              });
              await loadJdVersions(selectedJdRequisition.id);
            })}
            onOpenRequisition={() => onNavigate?.(`/app/requisitions/${selectedJdRequisition.id}`)}
            onCopy={() => navigator.clipboard?.writeText(`${jdResult.optimized.title}\n\n${jdResult.optimized.summary}`)}
            onDismiss={() => setJdResult(null)}
            onRevert={() => setJdForm({ ...jdForm, title: jdResult.original.title, skills: jdResult.original.must_have_skills.join(", "), preferredSkills: jdResult.original.preferred_skills.join(", "), summary: jdResult.original.summary })}
          />
        </section>

        <section className="panel ai-workbench-card">
          <div className="panel-heading"><div><span>Candidate communication</span><h2>Assistant draft</h2></div></div>
          <form
            className="ai-stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (communicationNeedsCandidate && !commForm.candidateId) {
                setAiError("Select a candidate before drafting candidate communication.");
                return;
              }
              runAction("comm", async () => {
                setCommResult(await api("/api/ai-insights/communication-draft", {
                  method: "POST",
                  body: JSON.stringify({
                    ...commForm,
                    candidate_id: commForm.candidateId ? Number(commForm.candidateId) : undefined
                  })
                }));
              });
            }}
          >
            <label className="ai-field-label" htmlFor="communication-candidate-search">Find candidate</label>
            <div className="ai-candidate-picker">
              <div className="ai-candidate-search">
                <Search size={16} />
                <input
                  id="communication-candidate-search"
                  type="search"
                  value={commCandidateSearch}
                  onChange={(event) => setCommCandidateSearch(event.target.value)}
                  placeholder="Search name, email, company, or designation"
                />
              </div>
              <select
                aria-label="Select candidate for communication"
                value={commForm.candidateId}
                onChange={(event) => setCommForm({ ...commForm, candidateId: event.target.value })}
                required={communicationNeedsCandidate}
              >
                <option value="">Select candidate</option>
                {filteredCommCandidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.full_name}{candidate.current_designation ? ` — ${candidate.current_designation}` : ""}
                  </option>
                ))}
              </select>
            </div>
            {selectedCommCandidate && (
              <div className="ai-selected-candidate">
                <UserCheck size={16} />
                <span><strong>{selectedCommCandidate.full_name}</strong>{selectedCommCandidate.applications?.length ? ` · ${selectedCommCandidate.applications.length} application(s)` : " · No active application"}</span>
              </div>
            )}
            <select value={commForm.channel} onChange={(event) => setCommForm({ ...commForm, channel: event.target.value })}>
              <option value="email">Email</option>
              <option value="sms">SMS</option>
              <option value="whatsapp">WhatsApp</option>
            </select>
            <select value={commForm.purpose} onChange={(event) => setCommForm({ ...commForm, purpose: event.target.value })}>
              <option value="interview_reminder">Interview reminder</option>
              <option value="rejection">Rejection</option>
              <option value="offer_follow_up">Offer follow-up</option>
              <option value="agency_sla_follow_up">Agency SLA follow-up</option>
            </select>
            <textarea value={commForm.context} onChange={(event) => setCommForm({ ...commForm, context: event.target.value })} />
            <button className="primary-button" type="submit" disabled={busyAction === "comm" || (communicationNeedsCandidate && !commForm.candidateId)}>{busyAction === "comm" ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Draft</button>
          </form>
          {commResult && (
            <div className="ai-output">
              <strong>{commResult.subject}</strong>
              {commResult.candidate?.full_name && <span>Draft for {commResult.candidate.full_name}</span>}
              <p>{commResult.message}</p>
              {(commResult.compliance_checks || []).map((check) => <span key={check}>{check}</span>)}
            </div>
          )}
        </section>
      </div>
      <div className="ai-section-heading">
        <span>Operations intelligence</span>
        <h2>Risks, schedules, and pipeline answers</h2>
      </div>
      <section className="panel ai-prediction-panel">
        <div className="panel-heading"><div><span>Prediction workbench</span><h2>SLA, offer, and agency predictions</h2></div></div>
        <div className="prediction-grid">
          <div>
            <h3>SLA risk</h3>
            {(data?.sla_predictions || []).slice(0, 5).map((item) => (
              <div className="prediction-row" key={`sla-${item.id}`}>
                <StatusPill value={item.risk === "High" ? "At Risk" : item.risk === "Medium" ? "Pending" : "Healthy"} />
                <span>{item.req_code} - {item.reason}</span>
              </div>
            ))}
            {!(data?.sla_predictions || []).length && <p className="muted-copy">No requisitions to score yet.</p>}
          </div>
          <div>
            <h3>Offer acceptance</h3>
            {(data?.offer_predictions || []).slice(0, 5).map((item) => (
              <div className="prediction-row" key={`offer-${item.id}`}>
                <StatusPill value={item.acceptance_risk === "Low" ? "Healthy" : "Pending"} />
                <span>{item.candidate_name} - {item.reason}</span>
              </div>
            ))}
            {!(data?.offer_predictions || []).length && <p className="muted-copy">No offers to score yet.</p>}
          </div>
          <div>
            <h3>Agency quality</h3>
            {(data?.agency_predictions || []).slice(0, 5).map((item) => (
              <div className="prediction-row" key={`agency-${item.id}`}>
                <StatusPill value={item.performance === "Strong" ? "Healthy" : "Pending"} />
                <span>{item.name} - {item.reason}</span>
              </div>
            ))}
            {!(data?.agency_predictions || []).length && <p className="muted-copy">No agency submissions to score yet.</p>}
          </div>
        </div>
      </section>
      <div className="ai-workbench-grid">
        <section className="panel ai-workbench-card">
          <div className="panel-heading"><div><span>Compliance and fraud</span><h2>PII risk detector</h2></div><StatusPill value={complianceRisks.length ? "At Risk" : "Healthy"} /></div>
          <div className="ai-result-list">
            {complianceRisks.map((risk) => (
              <div className="prediction-row" key={risk.key}>
                <StatusPill value={risk.severity === "High" ? "At Risk" : "Pending"} />
                <span>{risk.title}: {risk.count} - {risk.action}</span>
              </div>
            ))}
            {!complianceRisks.length && <p className="muted-copy">No consent, retention, or document-processing risks detected in the current tenant snapshot.</p>}
          </div>
        </section>
        <section className="panel ai-workbench-card">
          <div className="panel-heading"><div><span>Interview scheduling</span><h2>Optimized slots</h2></div></div>
          <div className="ai-result-list">
            {(data?.interview_slot_recommendations || []).slice(0, 5).map((slot) => (
              <div className="prediction-row" key={slot.application_id}>
                <StatusPill value={slot.priority === "High" ? "At Risk" : "Healthy"} />
                <span>{slot.req_code} - {formatDate(slot.proposed_start)} - {slot.reason}</span>
              </div>
            ))}
            {!(data?.interview_slot_recommendations || []).length && <p className="muted-copy">No interview-ready applications to optimize yet.</p>}
          </div>
        </section>
      </div>

      <section className="panel ai-copilot-panel" id="analytics-copilot" data-action-target="analytics-copilot" tabIndex={-1}>
        <div className="panel-heading"><div><span>Analytics copilot</span><h2>Ask pipeline, source, SLA, offer, or agency questions</h2></div><StatusPill value={data?.analytics_copilot?.mode || "SQL answer mode"} /></div>
        <form
          className="ai-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            runAction("copilot", async () => {
              setCopilotResult(await api("/api/ai-insights/analytics-copilot", { method: "POST", body: JSON.stringify({ question: copilotQuestion }) }));
            });
          }}
        >
          <input value={copilotQuestion} onChange={(event) => setCopilotQuestion(event.target.value)} />
          <button className="primary-button" type="submit" disabled={busyAction === "copilot"}>{busyAction === "copilot" ? <Loader2 className="spin" size={16} /> : <BrainCircuit size={16} />} Ask</button>
        </form>
        {copilotResult && (
          <div className="ai-output">
            <p>{copilotResult.answer}</p>
            {(copilotResult.highlights || []).map((item) => <span key={item}>{item}</span>)}
            {(copilotResult.recommended_actions || []).map((item) => <span key={item}>{item}</span>)}
          </div>
        )}
      </section>

      <section className="panel ai-delivery-panel">
        <div className="panel-heading"><div><span>Delivery sequence</span><h2>Recommended implementation workstreams</h2></div></div>
        <div className="prediction-grid">
          {(data?.assistant_workstreams || []).map((item) => (
            <div className="prediction-row" key={item.title}>
              <StatusPill value={item.priority === "High" ? "At Risk" : "Pending"} />
              <span>{item.title}: {item.status} - {item.detail}</span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

