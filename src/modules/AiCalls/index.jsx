import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, Check, Loader2, PhoneCall, RefreshCcw, Send, ShieldCheck } from "lucide-react";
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

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

export default function AiCallsModule({ data, onNavigate, onRefresh }) {
  const candidates = useMemo(() => orderQueueItems(data?.ai_screening_automation?.candidates || []), [data]);
  const interviewCalls = useMemo(() => orderQueueItems(data?.ai_screening_automation?.interview_calls || []), [data]);
  const setupRef = useRef(null);
  const [applicationId, setApplicationId] = useState("");
  const [callType, setCallType] = useState("phone_screen");
  const [deliveryMode, setDeliveryMode] = useState("web_link");
  const [minutesFromNow, setMinutesFromNow] = useState(30);
  const [result, setResult] = useState(null);
  const [interviewResult, setInterviewResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selectedCandidate = candidates.find((item) => String(item.application_id) === String(applicationId)) || candidates[0] || null;

  useEffect(() => {
    if (!applicationId && candidates[0]) {
      setApplicationId(String(candidates[0].application_id));
    }
  }, [candidates, applicationId]);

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
    setNotice(`${candidate.candidate_name} loaded into the setup panel.`);
    setError("");
    if (scroll) scrollToSetup();
  }

  async function runAction(candidateOverride = null) {
    const candidate = candidateOverride || selectedCandidate;
    const selectedApplicationId = candidateOverride?.application_id || applicationId;
    if (!candidate || !selectedApplicationId) return;
    if (candidateOverride) setApplicationId(String(candidateOverride.application_id));
    setBusy("queue-call");
    setError("");
    setNotice("");
    try {
      const payload = await api("/api/ai-insights/interview-calls/queue", {
        method: "POST",
        body: JSON.stringify({
          application_id: Number(selectedApplicationId),
          call_type: callType,
          minutes_from_now: Number(minutesFromNow)
        })
      });
      setResult(payload);
      await onRefresh?.();
      setNotice(`AI interview call queued for ${candidate.candidate_name} and assigned for review.`);
      if (candidateOverride) scrollToSetup();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function sendAiInterview(candidateOverride = null) {
    const candidate = candidateOverride || selectedCandidate;
    const selectedApplicationId = candidateOverride?.application_id || applicationId;
    if (!candidate || !selectedApplicationId) return;
    if (candidateOverride) setApplicationId(String(candidateOverride.application_id));
    setBusy("send-interview");
    setError("");
    setNotice("");
    try {
      const payload = await api("/api/ai-insights/agents/interview/start", {
        method: "POST",
        body: JSON.stringify({
          application_id: Number(selectedApplicationId),
          delivery_mode: deliveryMode,
          duration_minutes: 30
        })
      });
      setInterviewResult(payload);
      await onRefresh?.();
      setNotice(`${deliveryMode === "whatsapp" ? "WhatsApp AI interview" : "AI interview web link"} sent for ${candidate.candidate_name}.`);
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
        eyebrow="AI interviewing"
        title="AI Interview Calls"
        description="Queue AI-assisted phone/voice screening calls with transcript-first human control and built-in consent checks."
      />

      {notice && (
        <div className="success-banner ai-module-feedback">
          <Check size={16} />
          {notice}
        </div>
      )}
      {error && <div className="error-banner ai-module-feedback">{error}</div>}

      <section className="panel ai-call-setup-panel" data-ai-call-setup ref={setupRef}>
        <div className="panel-heading">
          <div>
            <span>AI voice workflow</span>
            <h2>Queue AI interview call</h2>
          </div>
          <StatusPill value={selectedCandidate ? "Candidate selected" : "No candidate"} />
        </div>
        <div className="ai-screening-layout">
          <div className="ai-stack-form">
            <label>
              Candidate / application
              <select
                value={applicationId}
                onChange={(event) => setApplicationId(event.target.value)}
              >
                {candidates.map((candidate) => (
                  <option key={candidate.application_id} value={candidate.application_id}>
                    {candidate.req_code} - {candidate.candidate_name} ({candidate.stage})
                  </option>
                ))}
              </select>
            </label>
            <div className="ai-test-controls">
              <label>
                Call type
                <select value={callType} onChange={(event) => setCallType(event.target.value)}>
                  <option value="phone_screen">Phone screen</option>
                  <option value="structured_interview">Structured interview</option>
                  <option value="availability_check">Availability check</option>
                </select>
              </label>
              <label>
                Candidate interview delivery
                <select value={deliveryMode} onChange={(event) => setDeliveryMode(event.target.value)}>
                  <option value="web_link">Web link</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </label>
              <label>
                Schedule after (minutes)
                <input
                  type="number"
                  min={5}
                  max={10080}
                  value={minutesFromNow}
                  onChange={(event) => setMinutesFromNow(event.target.value)}
                />
              </label>
            </div>
            <div className="tag-row ai-control-tags">
              <em>AI voice call is gated by candidate consent.</em>
              <em>Resulting interview requires human review for movement.</em>
              <em>Transcript, score, and scheduling are logged in audit trail.</em>
            </div>
            <div className="modal-actions">
              <button
                className="primary-button secondary-primary"
                type="button"
                disabled={busy === "send-interview" || !selectedCandidate}
                onClick={() => {
                  resetFeedback();
                  sendAiInterview();
                }}
              >
                {busy === "send-interview" ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                {deliveryMode === "whatsapp" ? "Send AI interview on WhatsApp" : "Send AI interview web link"}
              </button>
              <button
                className="primary-button"
                type="button"
                disabled={busy === "queue-call" || !selectedCandidate}
                onClick={() => {
                  resetFeedback();
                  runAction();
                }}
              >
                {busy === "queue-call" ? <Loader2 className="spin" size={16} /> : <PhoneCall size={16} />}
                Queue AI call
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
                  <span>AI interviews cannot run without consent.</span>
                </div>
                <div className="prediction-row">
                  <StatusPill value={selectedCandidate.interview_status} />
                  <span>Last interview status</span>
                </div>
                <div className="prediction-row">
                  <StatusPill value={selectedCandidate.assessment_status} />
                  <span>Pre-screen status</span>
                </div>
              </>
            ) : (
              <p className="muted-copy">No candidate found for voice call queue.</p>
            )}
          </aside>
        </div>
        {result && (
          <div className="ai-output ai-automation-result">
            <strong>AI call queued</strong>
            <span>Interview ID: {result.interview?.id || "Processing"}</span>
            {result.run?.id && <span>AI run #{result.run.id}: {result.run.current_step}</span>}
            <span>Call type: {callType.replaceAll("_", " ")}</span>
            <span>Scheduled: {formatDate(result.interview?.scheduled_start)}</span>
            {result.run?.candidate_fallback_link && <span>Candidate fallback: {result.run.candidate_fallback_link}</span>}
            {result.run?.transcript_endpoint && <span>Transcript callback: {result.run.transcript_endpoint}</span>}
            <span>Traceability: transcript, scorecard, AI reasoning, and recruiter override are logged before stage movement.</span>
            {result.call_script?.length ? (
              <details className="ai-call-script-preview" open>
                <summary>Preview exact call script and questions</summary>
                <ol>
                  {result.call_script.map((line, index) => (
                    <li key={`${line}-${index}`}>{line}</li>
                  ))}
                </ol>
              </details>
            ) : null}
            <span>Gate: {result.workflow?.current_gate} → {result.workflow?.next_gate}</span>
          </div>
        )}
        {interviewResult && (
          <div className="ai-output ai-automation-result">
            <strong>AI technical interview prepared</strong>
            <span>Run #{interviewResult.run?.id}: {interviewResult.run?.status}</span>
            <span>Delivery: {interviewResult.delivery?.channel || deliveryMode} - {interviewResult.delivery?.status || "queued"}</span>
            {interviewResult.delivery?.link && <span>Candidate receives link: {interviewResult.delivery.link}</span>}
            {interviewResult.interview?.meeting_link && <span>Interview page: {interviewResult.interview.meeting_link}</span>}
            {interviewResult.questions?.length ? <span>{interviewResult.questions.length} governed questions selected.</span> : null}
            <span>Question bank used: governed role bank for {selectedCandidate?.title || "this requisition"}.</span>
            <span>After completion: scorecard, transcript, AI reasoning, and human override are visible in Interviews.</span>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span>Live AI interviews</span><h2>AI interview and call queue</h2></div>
          <StatusPill value={`${interviewCalls.length} records`} />
        </div>
        <div className="ai-queue-table ai-call-queue">
          {interviewCalls.length ? (
            interviewCalls.map((call) => {
              const linkedCandidate = candidates.find((candidate) => String(candidate.application_id) === String(call.application_id));
              return (
              <div className="prediction-row ai-call-queue-row selected" key={call.interview_id}>
                <StatusPill value={call.outcome || call.run_status} />
                <div className="ai-call-queue-person">
                  <strong>{call.req_code} - {call.candidate_name}</strong>
                  <span>{call.title}</span>
                </div>
                <span className="ai-call-queue-schedule">{call.scheduled_start ? `scheduled ${formatDate(call.scheduled_start)}` : "No schedule set"}</span>
                <span className="ai-call-queue-schedule">{call.meeting_link ? "Candidate link ready" : "Candidate link pending"} - human review gate</span>
                <div className="tag-row ai-call-queue-actions">
                  {call.meeting_link ? (
                    <button className="small-action inline-action" type="button" onClick={() => window.open(call.meeting_link, "_blank", "noopener,noreferrer")}>
                      Open AI interview
                    </button>
                  ) : null}
                  <button className="small-action inline-action" type="button" onClick={() => onNavigate?.(`/app/interviews/${call.interview_id}`)}>
                    Open RMM record
                  </button>
                  <button
                    className="small-action inline-action"
                    type="button"
                    onClick={() => linkedCandidate ? selectCandidate(linkedCandidate) : setApplicationId(String(call.application_id))}
                  >
                    Open setup
                  </button>
                </div>
              </div>
              );
            })
          ) : (
            <p className="muted-copy">No AI interview calls have been queued yet. Queue one from Candidate Management or the eligible list below.</p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span>Candidate readiness list</span><h2>Eligible candidates for AI calls</h2></div>
          <StatusPill value={`${candidates.length} ready`} />
        </div>
        <div className="ai-queue-table ai-call-queue">
          {candidates.length ? (
            candidates.map((candidate) => {
              const isRowBusy = String(candidate.application_id) === String(applicationId) && Boolean(busy);
              const isSelected = String(candidate.application_id) === String(applicationId);
              return (
                <div className={`prediction-row ai-call-queue-row${isSelected ? " selected" : ""}`} key={candidate.application_id}>
                  <StatusPill value={candidate.interview_status} />
                  <div className="ai-call-queue-person">
                    <strong>{candidate.req_code} - {candidate.candidate_name}</strong>
                    <span>{candidate.title}</span>
                  </div>
                  <span className="ai-call-queue-schedule">{candidate.interview_scheduled_start ? `scheduled ${formatDate(candidate.interview_scheduled_start)}` : "No call queued yet"}</span>
                  <div className="tag-row ai-call-queue-actions">
                    <button className="small-action inline-action" type="button" disabled={busy === "send-interview" && isRowBusy} onClick={() => sendAiInterview(candidate)}>
                      {busy === "send-interview" && isRowBusy ? "Sending" : "Send AI interview"}
                    </button>
                    <button className="small-action inline-action" type="button" disabled={busy === "queue-call" && isRowBusy} onClick={() => runAction(candidate)}>
                      {busy === "queue-call" && isRowBusy ? "Queuing" : "Queue call"}
                    </button>
                    <button className="small-action inline-action" type="button" onClick={() => selectCandidate(candidate)}>
                      Open setup
                    </button>
                  </div>
                </div>
              );
            })
          ) : (
            <p className="muted-copy">No candidates are currently eligible for AI calls.</p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span>Operations</span><h2>Useful links</h2></div>
        </div>
        <div className="tag-row">
          <button className="small-action inline-action" type="button" onClick={() => onNavigate?.("/app/ai-insights#interviews")}>
            <RefreshCcw size={13} />
            Open combined AI workbench
          </button>
          <button className="small-action inline-action" type="button" onClick={() => onNavigate?.("/app/interviews")}>
            <CalendarClock size={13} />
            Open interviews
          </button>
        </div>
      </section>
    </>
  );
}
