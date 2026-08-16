import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Loader2, Pause, Play, ShieldCheck } from "lucide-react";
import { api } from "../../services/api.js";

function parseRunId() {
  const match = window.location.pathname.match(/\/candidate\/ai-interview\/(\d+)/);
  return match ? Number(match[1]) : null;
}

function capabilityFromLocation() {
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const capability = fragment.get("token") || query.get("token") || "";
  if (capability) {
    query.delete("token");
    const cleanQuery = query.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ""}`);
  }
  return capability;
}

function formatTime(totalSeconds) {
  const safe = Math.max(0, Number(totalSeconds) || 0);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export default function CandidateAiInterview() {
  const runId = useMemo(() => parseRunId(), []);
  const capability = useMemo(capabilityFromLocation, []);
  const interviewApi = (suffix = "") => `/api/candidate/ai-interview/${runId}${suffix}`;
  const capabilityHeaders = { "X-RMM-Capability": capability };
  const [session, setSession] = useState(null);
  const [answers, setAnswers] = useState({});
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [feedback, setFeedback] = useState({ rating: 5, feedback: "", follow_up_ok: false });
  const [feedbackResult, setFeedbackResult] = useState(null);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [pauseCount, setPauseCount] = useState(0);
  const [pausedSeconds, setPausedSeconds] = useState(0);
  const [expired, setExpired] = useState(false);
  const [questionTiming, setQuestionTiming] = useState({});
  const [pasteCounts, setPasteCounts] = useState({});
  const [focusLossCounts, setFocusLossCounts] = useState({});
  const startedAtRef = useRef(new Date().toISOString());
  const startedAtMsRef = useRef(Date.now());
  const pauseStartedAtRef = useRef(null);
  const questionStartedAtRef = useRef(Date.now());

  const questions = session?.questions || [];
  const currentQuestion = questions[currentIndex] || null;
  const progressPercent = questions.length ? Math.round(((currentIndex + 1) / questions.length) * 100) : 0;

  useEffect(() => {
    let cancelled = false;
    async function loadSession() {
      if (!runId || !capability) {
        setError("AI interview link is invalid.");
        setLoading(false);
        return;
      }
      try {
        const next = await api(interviewApi(), { headers: capabilityHeaders });
        if (!cancelled) {
          const durationSeconds = Math.max(60, Number(next?.run?.duration_minutes || 30) * 60);
          setSession(next);
          setRemainingSeconds(durationSeconds);
          setAnswers(Object.fromEntries((next.questions || []).map((question) => [question.id, ""])));
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Unable to load AI interview.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadSession();
    return () => {
      cancelled = true;
    };
  }, [runId, capability]);

  useEffect(() => {
    if (!accepted || isPaused || result || expired || !session?.questions?.length) return undefined;
    const timer = window.setInterval(() => {
      setRemainingSeconds((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          setExpired(true);
          setError("This AI interview session has expired. Please ask ACME Global Hub to reschedule the interview.");
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [accepted, expired, isPaused, result, session?.questions?.length]);

  useEffect(() => {
    function handleWindowBlur() {
      if (!accepted || isPaused || expired || result || !currentQuestion?.id) return;
      setFocusLossCounts((current) => ({
        ...current,
        [currentQuestion.id]: (current[currentQuestion.id] || 0) + 1
      }));
    }
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, [accepted, currentQuestion?.id, expired, isPaused, result]);

  function recordQuestionTime(questionId = currentQuestion?.id) {
    if (!questionId) return;
    const elapsed = Math.max(1, Math.round((Date.now() - questionStartedAtRef.current) / 1000));
    setQuestionTiming((current) => ({
      ...current,
      [questionId]: Math.min(3600, (current[questionId] || 0) + elapsed)
    }));
    questionStartedAtRef.current = Date.now();
  }

  function moveQuestion(direction) {
    recordQuestionTime();
    setError("");
    setCurrentIndex((current) => {
      const next = Math.min(Math.max(current + direction, 0), Math.max(questions.length - 1, 0));
      return next;
    });
  }

  function togglePause() {
    if (expired || result) return;
    if (!isPaused) {
      pauseStartedAtRef.current = Date.now();
      setPauseCount((current) => current + 1);
      setIsPaused(true);
      return;
    }
    const pausedFor = pauseStartedAtRef.current ? Math.round((Date.now() - pauseStartedAtRef.current) / 1000) : 0;
    setPausedSeconds((current) => current + Math.max(0, pausedFor));
    pauseStartedAtRef.current = null;
    questionStartedAtRef.current = Date.now();
    setIsPaused(false);
  }

  function handlePaste(questionId) {
    setPasteCounts((current) => ({
      ...current,
      [questionId]: (current[questionId] || 0) + 1
    }));
  }

  async function submitInterview(event) {
    event.preventDefault();
    if (!session?.questions?.length || expired) return;
    recordQuestionTime();
    setSubmitting(true);
    setError("");
    try {
      const timingSnapshot = { ...questionTiming };
      if (currentQuestion?.id) {
        const currentElapsed = Math.max(1, Math.round((Date.now() - questionStartedAtRef.current) / 1000));
        timingSnapshot[currentQuestion.id] = Math.min(3600, (timingSnapshot[currentQuestion.id] || 0) + currentElapsed);
      }
      const elapsedSeconds = Math.max(1, Math.round((Date.now() - startedAtMsRef.current) / 1000) - pausedSeconds);
      const payload = {
        consent_confirmed: accepted,
        communication_score: 4,
        session: {
          started_at: startedAtRef.current,
          submitted_at: new Date().toISOString(),
          elapsed_seconds: elapsedSeconds,
          pause_count: pauseCount,
          paused_seconds: pausedSeconds,
          expired_client_side: expired
        },
        answers: session.questions.map((question) => ({
          question_id: question.id,
          question: question.question,
          answer: answers[question.id] || "",
          response_time_seconds: Math.max(1, timingSnapshot[question.id] || 1),
          paste_count: pasteCounts[question.id] || 0,
          focus_loss_count: focusLossCounts[question.id] || 0
        }))
      };
      setResult(await api(interviewApi("/submit"), {
        method: "POST",
        headers: capabilityHeaders,
        body: JSON.stringify(payload)
      }));
    } catch (err) {
      setError(err.message || "Unable to submit AI interview.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitFeedback(event) {
    event.preventDefault();
    if (!runId || feedbackResult) return;
    setFeedbackSubmitting(true);
    setError("");
    try {
      setFeedbackResult(await api(interviewApi("/feedback"), {
        method: "POST",
        headers: capabilityHeaders,
        body: JSON.stringify(feedback)
      }));
    } catch (err) {
      setError(err.message || "Unable to submit feedback.");
    } finally {
      setFeedbackSubmitting(false);
    }
  }

  if (loading) {
    return <div className="candidate-ai-page"><div className="page-loading"><Loader2 className="spin" /> Loading AI interview</div></div>;
  }

  if (error && !session) {
    return (
      <div className="candidate-ai-page">
        <section className="candidate-ai-card">
          <h1>AI interview unavailable</h1>
          <p>{error}</p>
        </section>
      </div>
    );
  }

  if (result || session?.run?.completed) {
    return (
      <div className="candidate-ai-page">
        <section className="candidate-ai-card candidate-ai-complete">
          <CheckCircle2 size={34} />
          <span>ACME Global Hub AI interview</span>
          <h1>Interview submitted</h1>
          <p>Your responses have been sent to ACME Global Hub for human review. No automatic decision is made by the AI system.</p>
          {result?.run?.score && <strong>{result.run.score}% preliminary technical score</strong>}
          {result?.run?.recommendation && <p>{result.run.recommendation}</p>}
          {result?.scorecard?.criteria?.report_summary?.ai_summary && <p>{result.scorecard.criteria.report_summary.ai_summary}</p>}
          {result?.scorecard?.criteria && (
            <div className="candidate-ai-meta">
              <div><span>Evaluator</span><strong>{result.scorecard.criteria.provider === "local-rubric" ? "Local fallback" : "AI system"}</strong></div>
              <div><span>Model</span><strong>{result.scorecard.criteria.model || "AI interview rubric"}</strong></div>
              <div><span>Answers scored</span><strong>{result.scorecard.criteria.answers?.length || 0}</strong></div>
            </div>
          )}
          {!feedbackResult ? (
            <form className="candidate-ai-feedback" onSubmit={submitFeedback}>
              <label>
                Rate the AI interview experience
                <select value={feedback.rating} onChange={(event) => setFeedback({ ...feedback, rating: Number(event.target.value) })}>
                  <option value={5}>5 - Clear and easy</option>
                  <option value={4}>4 - Good</option>
                  <option value={3}>3 - Okay</option>
                  <option value={2}>2 - Difficult</option>
                  <option value={1}>1 - Needs help</option>
                </select>
              </label>
              <label>
                Optional feedback
                <textarea
                  value={feedback.feedback}
                  onChange={(event) => setFeedback({ ...feedback, feedback: event.target.value })}
                  placeholder="Tell ACME Global Hub if anything was unclear or difficult."
                  rows={3}
                  maxLength={1200}
                />
              </label>
              <label className="candidate-ai-feedback-check">
                <input
                  type="checkbox"
                  checked={feedback.follow_up_ok}
                  onChange={(event) => setFeedback({ ...feedback, follow_up_ok: event.target.checked })}
                />
                ACME Global Hub may contact me about this interview experience.
              </label>
              <button className="primary-button" type="submit" disabled={feedbackSubmitting}>
                {feedbackSubmitting ? <Loader2 className="spin" size={16} /> : null}
                Send feedback
              </button>
            </form>
          ) : (
            <div className="candidate-ai-feedback-done">
              <CheckCircle2 size={18} />
              {feedbackResult.message || "Feedback received."}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="candidate-ai-page">
      <main className="candidate-ai-shell">
        <section className="candidate-ai-card candidate-ai-hero">
          <span>ACME Global Hub AI interview</span>
          <h1>{session.run.requisition_title}</h1>
          <p>{session.run.req_code} - {session.run.candidate_name}</p>
          <div className="candidate-ai-meta">
            <div><span>Duration</span><strong>{session.run.duration_minutes} min</strong></div>
            <div><span>Questions</span><strong>{questions.length}</strong></div>
            <div><span>Review</span><strong>Human controlled</strong></div>
          </div>
        </section>

        <form className="candidate-ai-card candidate-ai-form" onSubmit={submitInterview}>
          <div className="candidate-ai-timer-row">
            <div>
              <span>Question {currentIndex + 1} of {questions.length}</span>
              <strong><Clock3 size={18} /> {formatTime(remainingSeconds)}</strong>
            </div>
            <button className="ghost-button" type="button" onClick={togglePause} disabled={!accepted || expired}>
              {isPaused ? <Play size={16} /> : <Pause size={16} />}
              {isPaused ? "Resume" : "Pause"}
            </button>
          </div>
          <div className="candidate-ai-progress" aria-label={`${progressPercent}% complete`}>
            <span style={{ width: `${progressPercent}%` }} />
          </div>

          <div className="candidate-ai-consent">
            <ShieldCheck size={20} />
            <label>
              <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} disabled={expired} />
              I understand this AI interview is used only for structured screening support. ACME Global Hub will review the scorecard before any hiring decision.
            </label>
          </div>

          {isPaused && (
            <div className="candidate-ai-paused">
              <Pause size={18} />
              Interview paused. Resume when you are ready; pause activity is included in the review metadata.
            </div>
          )}

          {expired && (
            <div className="candidate-ai-expired">
              <AlertTriangle size={18} />
              This interview session expired before submission. Ask ACME Global Hub to reschedule the AI screening.
            </div>
          )}

          {currentQuestion && (
            <label className="candidate-ai-question" key={currentQuestion.id || currentQuestion.question}>
              <span>Question {currentIndex + 1} - {currentQuestion.theme || currentQuestion.skill_theme || "Role evidence"}</span>
              <strong>{currentQuestion.question}</strong>
              <textarea
                required
                minLength={10}
                disabled={!accepted || isPaused || expired || submitting}
                value={answers[currentQuestion.id] || ""}
                onChange={(event) => setAnswers((current) => ({ ...current, [currentQuestion.id]: event.target.value }))}
                onPaste={() => handlePaste(currentQuestion.id)}
                placeholder="Write your answer with examples, tools used, decisions taken, and measurable outcomes."
              />
            </label>
          )}

          {error && <div className="error-banner">{error}</div>}

          <div className="candidate-ai-controls">
            <button className="ghost-button" type="button" onClick={() => moveQuestion(-1)} disabled={currentIndex === 0 || submitting}>
              <ChevronLeft size={16} />
              Previous
            </button>
            {currentIndex < questions.length - 1 ? (
              <button className="primary-button" type="button" onClick={() => moveQuestion(1)} disabled={!accepted || isPaused || expired || submitting}>
                Next question
                <ChevronRight size={16} />
              </button>
            ) : (
              <button className="primary-button candidate-ai-submit" type="submit" disabled={submitting || !accepted || isPaused || expired}>
                {submitting ? <Loader2 className="spin" size={16} /> : <CheckCircle2 size={16} />}
                Submit interview for review
              </button>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
