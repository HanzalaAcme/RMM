import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ClipboardList, Loader2, MessageCircle, RefreshCcw, Search, ShieldCheck } from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api } from "../../services/api.js";

function queueTime(item) {
  const value = item?.queue_activity_at || item?.updated_at || item?.interview_scheduled_start || item?.created_at || item?.submitted_at;
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

function orderQueueItems(items = []) {
  return [...items].sort((a, b) => queueTime(b) - queueTime(a) || Number(b.application_id || b.id || 0) - Number(a.application_id || a.id || 0));
}

export default function AiScreeningModule({ data, onNavigate, onRefresh }) {
  const candidates = useMemo(() => orderQueueItems(data?.ai_screening_automation?.candidates || []), [data]);
  const screeningAssessments = useMemo(() => orderQueueItems(data?.ai_screening_automation?.screening_assessments || []), [data]);
  const setupRef = useRef(null);
  const [applicationId, setApplicationId] = useState("");
  const [candidateSearch, setCandidateSearch] = useState("");
  const [directoryCandidates, setDirectoryCandidates] = useState([]);
  const [testType, setTestType] = useState("technical");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [result, setResult] = useState(null);
  const [whatsappResult, setWhatsappResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const candidateOptions = useMemo(() => {
    const options = [];
    const knownApplications = new Set();
    directoryCandidates.forEach((candidate) => {
      const applications = candidate.applications || [];
      if (!applications.length) {
        options.push({
          candidate_id: candidate.id,
          candidate_name: candidate.full_name,
          candidate_email: candidate.email,
          application_id: null,
          req_code: "No application",
          title: "Candidate must be attached to a requisition first",
          stage: "Not attached",
          consent_granted: Boolean(candidate.consent_flag),
          disabled: true
        });
        return;
      }
      applications.forEach((application) => {
        knownApplications.add(String(application.id));
        options.push({
          ...application,
          candidate_id: candidate.id,
          candidate_name: candidate.full_name,
          candidate_email: candidate.email,
          application_id: application.id,
          req_code: application.req_code || `REQ-${application.requisition_id || application.id}`,
          title: application.requisition_title || application.title || "Active requisition",
          stage: application.stage || "Applied",
          consent_granted: Boolean(candidate.consent_flag),
          assessment_status: application.assessment_status || "Not assigned",
          interview_status: application.interview_status || "Not scheduled"
        });
      });
    });
    candidates.forEach((candidate) => {
      if (!knownApplications.has(String(candidate.application_id))) options.push(candidate);
    });
    return options;
  }, [candidates, directoryCandidates]);
  const filteredCandidateOptions = useMemo(() => {
    const query = candidateSearch.trim().toLowerCase();
    if (!query) return candidateOptions;
    return candidateOptions.filter((candidate) => `${candidate.candidate_name} ${candidate.candidate_email || ""} ${candidate.req_code} ${candidate.title} ${candidate.stage}`.toLowerCase().includes(query));
  }, [candidateOptions, candidateSearch]);
  const selectedCandidate = candidateOptions.find((item) => String(item.application_id) === String(applicationId)) || candidateOptions.find((item) => item.application_id) || null;

  useEffect(() => {
    if (!applicationId && candidateOptions.find((candidate) => candidate.application_id)) {
      setApplicationId(String(candidateOptions.find((candidate) => candidate.application_id).application_id));
    }
  }, [candidateOptions, applicationId]);

  useEffect(() => {
    let cancelled = false;
    api("/api/candidates")
      .then((payload) => {
        if (!cancelled) setDirectoryCandidates(payload?.candidates || []);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || "The complete candidate directory could not be loaded.");
      });
    return () => { cancelled = true; };
  }, []);

  function resetFeedback() {
    setError("");
    setNotice("");
  }

  function scrollToSetup() {
    window.requestAnimationFrame(() => {
      setupRef.current?.scrollIntoView({ behavior: "smooth", block: "start", inline: "nearest" });
    });
  }

  function selectCandidate(candidate, { scroll = true } = {}) {
    setApplicationId(String(candidate.application_id));
    setNotice(`${candidate.candidate_name} loaded into the screening setup panel.`);
    setError("");
    if (scroll) scrollToSetup();
  }

  async function runAction(candidateOverride = null) {
    const candidate = candidateOverride || selectedCandidate;
    const selectedApplicationId = candidateOverride?.application_id || applicationId;
    if (!candidate || !selectedApplicationId) return;
    if (candidateOverride) setApplicationId(String(candidateOverride.application_id));
    setBusy("assign");
    setError("");
    setNotice("");
    try {
      const payload = await api("/api/ai-insights/screening-tests/assign", {
        method: "POST",
        body: JSON.stringify({
          application_id: Number(selectedApplicationId),
          test_type: testType,
          duration_minutes: Number(durationMinutes)
        })
      });
      setResult(payload);
      await onRefresh?.();
      setNotice(`Screening test queued for ${candidate.candidate_name}.`);
      if (candidateOverride) scrollToSetup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function sendWhatsAppScreening(candidateOverride = null) {
    const candidate = candidateOverride || selectedCandidate;
    const selectedApplicationId = candidateOverride?.application_id || applicationId;
    if (!candidate || !selectedApplicationId) return;
    if (candidateOverride) setApplicationId(String(candidateOverride.application_id));
    setBusy("whatsapp");
    setError("");
    setNotice("");
    try {
      const payload = await api("/api/ai-insights/agents/whatsapp-screening/start", {
        method: "POST",
        body: JSON.stringify({
          application_id: Number(selectedApplicationId),
          language: "English",
          include_jd_pdf: true
        })
      });
      setWhatsappResult(payload);
      await onRefresh?.();
      setNotice(`WhatsApp screening sent for ${candidate.candidate_name}. Delivery: ${payload.delivery?.status || "queued"}.`);
      if (candidateOverride) scrollToSetup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <ModuleHeader
        eyebrow="AI screening engine"
        title="AI Screening Tests"
        description="Create consent-aware screening tests for assigned applications. Human review remains required before any stage change."
      />

      {notice && (
        <div className="success-banner ai-module-feedback">
          <Check size={16} />
          {notice}
        </div>
      )}
      {error && <div className="error-banner ai-module-feedback">{error}</div>}
      {result?.assessment?.candidate_link && (
        <div className="success-banner ai-module-feedback" role="status">
          <Check size={16} />
          <div>
            <strong>Candidate screening test is ready</strong>
            <span>{result.assessment.candidate_link}</span>
          </div>
          <button className="small-action inline-action" type="button" onClick={() => window.open(result.assessment.candidate_link, "_blank", "noopener,noreferrer")}>
            Open candidate screening test
          </button>
        </div>
      )}

      <section className="panel ai-screening-setup-panel" data-ai-screening-setup ref={setupRef}>
        <div className="panel-heading">
          <div>
            <span>Automated screening</span>
            <h2>Assign structured AI test</h2>
          </div>
          <StatusPill value={data?.ai_screening_automation?.provider_mode || "Local governed workflow"} />
        </div>
        <div className="ai-screening-layout">
          <div className="ai-automation-layout">
            <div className="ai-stack-form">
              <label className="ai-candidate-search">
                Search candidates
                <span className="ai-candidate-search-field">
                  <Search size={16} />
                  <input
                    type="search"
                    value={candidateSearch}
                    onChange={(event) => setCandidateSearch(event.target.value)}
                    placeholder="Search name, email, requisition, role, or stage"
                  />
                </span>
              </label>
              <label>
                Candidate / application
                <select value={applicationId} onChange={(event) => setApplicationId(event.target.value)}>
                  {!filteredCandidateOptions.length && <option value="">No candidates match this search</option>}
                  {filteredCandidateOptions.map((candidate, index) => (
                    <option disabled={candidate.disabled} key={`${candidate.candidate_id || "candidate"}-${candidate.application_id || `none-${index}`}`} value={candidate.application_id || ""}>
                      {candidate.candidate_name} - {candidate.req_code} - {candidate.title} ({candidate.stage})
                    </option>
                  ))}
                </select>
                <small>{directoryCandidates.length} candidates loaded from the tenant directory. Candidates without an application are listed but cannot receive a test until attached to a requisition.</small>
              </label>
              <div className="ai-test-controls">
                <label>
                  Screening type
                  <select value={testType} onChange={(event) => setTestType(event.target.value)}>
                    <option value="technical">Technical</option>
                    <option value="case_study">Case study</option>
                    <option value="role_fit">Role fit</option>
                    <option value="language">Language</option>
                  </select>
                </label>
                <label>
                  Duration (minutes)
                  <input type="number" min={10} max={180} value={durationMinutes} onChange={(event) => setDurationMinutes(event.target.value)} />
                </label>
              </div>
              <div className="tag-row ai-control-tags">
                {(data?.ai_screening_automation?.controls || []).map((control) => <em key={control}>{control}</em>)}
              </div>
              <div className="modal-actions">
                <button className="primary-button secondary-primary" type="button" disabled={busy === "whatsapp" || !selectedCandidate} onClick={() => { resetFeedback(); sendWhatsAppScreening(); }}>
                  {busy === "whatsapp" ? <Loader2 className="spin" size={16} /> : <MessageCircle size={16} />}
                  Send WhatsApp screening
                </button>
                <button className="primary-button" type="button" disabled={busy === "assign" || !selectedCandidate} onClick={() => { resetFeedback(); runAction(); }}>
                  {busy === "assign" ? <Loader2 className="spin" size={16} /> : <ClipboardList size={16} />}
                  Queue screening test
                </button>
              </div>
            </div>
            <aside className="ai-status-box">
              {selectedCandidate ? (
                <>
                  <strong>{selectedCandidate.candidate_name}</strong>
                  <span>{selectedCandidate.req_code} - {selectedCandidate.title}</span>
                  <div className="prediction-row">
                    <StatusPill value={selectedCandidate.consent_granted ? "Consent granted" : "Consent missing"} />
                    <span>AI actions cannot be pushed forward without consent.</span>
                  </div>
                  <div className="prediction-row">
                    <StatusPill value={selectedCandidate.assessment_status} />
                    <span>Current assessment status</span>
                  </div>
                  <div className="prediction-row">
                    <StatusPill value={selectedCandidate.interview_status} />
                    <span>Latest AI interview state</span>
                  </div>
                </>
              ) : (
                <p className="muted-copy">No active applications available for AI screening yet.</p>
              )}
            </aside>
          </div>
          <div className="ai-test-result-row">
            <div className="ai-output">
              <strong>Candidate-facing preview</strong>
              <span>WhatsApp: Hi {selectedCandidate?.candidate_name || "Candidate"}, ACME Global Hub is reaching out about {selectedCandidate?.title || "this role"}. Reply Interested, Not interested, Need more details, or STOP.</span>
              <span>Screening test: {testType.replaceAll("_", " ")} assessment, {durationMinutes} minutes, human review required before movement.</span>
              <span>Candidate: {selectedCandidate ? `${selectedCandidate.req_code} - ${selectedCandidate.candidate_name}` : "Select a candidate"}</span>
            </div>
            {result && (
              <div className="ai-output">
                <strong>Screening task created</strong>
                <span>Assessment: {result.assessment?.provider_ref}</span>
                {result.assessment?.candidate_link && <span>Candidate test link: {result.assessment.candidate_link}</span>}
                <span>Question bank used: governed role bank for {selectedCandidate?.title || "this requisition"}</span>
                <span>Task: {result.task?.id || "Pending task sync"}</span>
                <span>Current gate: {result.workflow?.current_gate}</span>
                <span>Next gate: {result.workflow?.next_gate}</span>
                <span>After submission: AI scorecard, reasoning, and recruiter override are captured before workflow movement.</span>
                {result.assessment?.candidate_link && (
                  <button className="small-action inline-action" type="button" onClick={() => window.open(result.assessment.candidate_link, "_blank", "noopener,noreferrer")}>
                    Open candidate screening test
                  </button>
                )}
              </div>
            )}
            {whatsappResult && (
              <div className="ai-output">
                <strong>WhatsApp screening started</strong>
                <span>Run #{whatsappResult.run?.id}: {whatsappResult.run?.status}</span>
                <span>Delivery: {whatsappResult.delivery?.channel || "WhatsApp"} - {whatsappResult.delivery?.status || "queued"}</span>
                {whatsappResult.delivery?.recipient && <span>Recipient: {whatsappResult.delivery.recipient}</span>}
                {whatsappResult.message && <span>Candidate message: {whatsappResult.message}</span>}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span>Live assessments</span><h2>Assigned AI screening tests</h2></div>
          <StatusPill value={`${screeningAssessments.length} tests`} />
        </div>
        <div className="ai-queue-table ai-screening-queue">
          {screeningAssessments.length ? (
            screeningAssessments.map((assessment) => {
              const linkedCandidate = candidates.find((candidate) => String(candidate.application_id) === String(assessment.application_id));
              return (
                <div className="prediction-row ai-screening-queue-row selected" key={assessment.assessment_id}>
                  <StatusPill value={assessment.assessment_status} />
                  <div className="ai-screening-queue-person">
                    <strong>{assessment.req_code} - {assessment.candidate_name}</strong>
                    <span>{assessment.title}</span>
                  </div>
                  <span className="ai-screening-queue-state">
                    {assessment.type?.replaceAll("_", " ") || "technical"} - score {assessment.assessment_score ?? "pending"} - {assessment.completed_at ? "submitted" : "awaiting candidate"}
                    {assessment.candidate_link ? " - candidate link ready" : ""}
                  </span>
                  <div className="tag-row ai-screening-queue-actions">
                    <button className="small-action inline-action" type="button" onClick={() => window.open(assessment.candidate_link, "_blank", "noopener,noreferrer")}>
                      Open test link
                    </button>
                    <button className="small-action inline-action" type="button" onClick={() => linkedCandidate ? selectCandidate(linkedCandidate) : setApplicationId(String(assessment.application_id))}>
                      Open setup
                    </button>
                    {assessment.review_task_id ? <StatusPill value={`Review task #${assessment.review_task_id}`} /> : null}
                  </div>
                </div>
              );
            })
          ) : (
            <p className="muted-copy">No screening tests have been assigned yet. Queue one from Candidate Management or the eligible list below.</p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span>Candidate readiness list</span><h2>Eligible candidates for AI screening</h2></div>
          <StatusPill value={`${candidates.length} ready`} />
        </div>
        <div className="ai-queue-table ai-screening-queue">
          {candidates.length ? (
            candidates.map((candidate) => {
              const isRowBusy = String(candidate.application_id) === String(applicationId) && Boolean(busy);
              const isSelected = String(candidate.application_id) === String(applicationId);
              return (
                <div className={`prediction-row ai-screening-queue-row${isSelected ? " selected" : ""}`} key={candidate.application_id}>
                  <StatusPill value={candidate.stage} />
                  <div className="ai-screening-queue-person">
                    <strong>{candidate.req_code} - {candidate.candidate_name}</strong>
                    <span>{candidate.title}</span>
                  </div>
                  <span className="ai-screening-queue-state">{candidate.consent_granted ? "Consent: Yes" : "Consent: No"} - {candidate.interview_status}</span>
                  <div className="tag-row ai-screening-queue-actions">
                    <button className="small-action inline-action" type="button" disabled={busy === "whatsapp" && isRowBusy} onClick={() => sendWhatsAppScreening(candidate)}>
                      {busy === "whatsapp" && isRowBusy ? "Sending" : "Send WhatsApp"}
                    </button>
                    <button className="small-action inline-action" type="button" disabled={busy === "assign" && isRowBusy} onClick={() => runAction(candidate)}>
                      {busy === "assign" && isRowBusy ? "Queuing" : "Queue test"}
                    </button>
                    <button className="small-action inline-action" type="button" onClick={() => selectCandidate(candidate)}>
                      Open setup
                    </button>
                  </div>
                </div>
              );
            })
          ) : (
            <p className="muted-copy">No candidates are in an AI-ready screening state.</p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span>Operations</span><h2>Useful links</h2></div>
        </div>
        <div className="tag-row">
          <button className="small-action inline-action" type="button" onClick={() => onNavigate?.("/app/ai-insights#ai-screening-calls")}>
            <RefreshCcw size={13} />
            Open combined AI workbench
          </button>
          <button className="small-action inline-action" type="button" onClick={() => onNavigate?.("/app/candidates")}>
            <ShieldCheck size={13} />
            Open candidates
          </button>
        </div>
      </section>
    </>
  );
}
