import { useEffect, useState } from "react";
import { BrainCircuit, Check, FileUp, Loader2, Search, Send, ShieldCheck, Sparkles } from "lucide-react";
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

export default function AiInsightsModule({ data, requisitions = [], onNavigate }) {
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
    channel: "email",
    purpose: "interview_reminder",
    context: "Panel interview reminder for a shortlisted candidate."
  });
  const [commResult, setCommResult] = useState(null);
  const [copilotQuestion, setCopilotQuestion] = useState("Which requisitions are at SLA risk?");
  const [copilotResult, setCopilotResult] = useState(null);
  const [parseQueue, setParseQueue] = useState(null);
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
        description="Enterprise AI workbench for resume parsing, semantic search, explainable scoring, fraud controls, scheduling, communications, compliance, and analytics copilot."
      />
      {aiError && <div className="error-banner ai-module-feedback">{aiError}</div>}
      {aiNotice && <div className="success-banner ai-module-feedback"><Check size={16} /> {aiNotice}</div>}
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
      <div className="module-grid">
        <section className="panel">
          <div className="panel-heading"><div><span>Model governance</span><h2>Recommendation controls</h2></div></div>
          <div className="health-list">
            <div><BrainCircuit size={15} /><span>Active model</span><strong>{data?.model_governance?.active_model?.model_name || "rules-ranker"}</strong></div>
            <div><Sparkles size={15} /><span>Semantic provider</span><strong>{data?.model_governance?.semantic_provider_status || "Rules ranker active"}</strong></div>
            <div><ShieldCheck size={15} /><span>Auto rejection</span><strong>Disabled</strong></div>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><span>AI foundation</span><h2>Provider readiness</h2></div></div>
          <div className="health-list">
            <div><FileUp size={15} /><span>Resume parsing</span><strong>{readiness.resume_parsing?.status || "Feature gated"}</strong></div>
            <div><Search size={15} /><span>Semantic search</span><strong>{readiness.semantic_search?.status || "Rules fallback active"}</strong></div>
            <div><ShieldCheck size={15} /><span>PII redaction</span><strong>{readiness.governance?.pii_redaction || "Enabled"}</strong></div>
          </div>
        </section>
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
      <div className="ai-workbench-grid">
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

      <div className="ai-workbench-grid">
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
              runAction("comm", async () => {
                setCommResult(await api("/api/ai-insights/communication-draft", { method: "POST", body: JSON.stringify(commForm) }));
              });
            }}
          >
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
            <button className="primary-button" type="submit" disabled={busyAction === "comm"}>{busyAction === "comm" ? <Loader2 className="spin" size={16} /> : <Send size={16} />} Draft</button>
          </form>
          {commResult && (
            <div className="ai-output">
              <strong>{commResult.subject}</strong>
              <p>{commResult.message}</p>
              {(commResult.compliance_checks || []).map((check) => <span key={check}>{check}</span>)}
            </div>
          )}
        </section>
      </div>
      <section className="panel">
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

      <section className="panel">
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

