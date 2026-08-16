import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardList, Loader2, ShieldCheck } from "lucide-react";
import { api } from "../../services/api.js";
import "./screening-test.css";

function parseAssessmentId() {
  const match = window.location.pathname.match(/\/candidate\/ai-screening\/(\d+)/);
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

export default function CandidateAiScreening() {
  const assessmentId = useMemo(() => parseAssessmentId(), []);
  const capability = useMemo(capabilityFromLocation, []);
  const screeningApi = (suffix = "") => `/api/candidate/ai-screening/${assessmentId}${suffix}`;
  const capabilityHeaders = { "X-RMM-Capability": capability };
  const [session, setSession] = useState(null);
  const [answers, setAnswers] = useState({});
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function loadSession() {
      if (!assessmentId || !capability) {
        setError("AI screening link is invalid.");
        setLoading(false);
        return;
      }
      try {
        const payload = await api(screeningApi(), { headers: capabilityHeaders });
        if (!cancelled) {
          setSession(payload);
          setAnswers(Object.fromEntries((payload.questions || []).map((question) => [question.id, ""])));
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Unable to load AI screening test.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadSession();
    return () => {
      cancelled = true;
    };
  }, [assessmentId, capability]);

  async function submitScreening(event) {
    event.preventDefault();
    if (!accepted || !session?.questions?.length) return;
    setSubmitting(true);
    setError("");
    try {
      setResult(await api(screeningApi("/submit"), {
        method: "POST",
        headers: capabilityHeaders,
        body: JSON.stringify({
          consent_confirmed: accepted,
          answers: session.questions.map((question) => ({
            question_id: question.id,
            question_bank_id: question.question_bank_id,
            question: question.prompt,
            answer: answers[question.id] || ""
          }))
        })
      }));
    } catch (err) {
      setError(err.message || "Unable to submit AI screening test.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="candidate-ai-page candidate-screening-page"><div className="page-loading"><Loader2 className="spin" /> Loading AI screening test</div></div>;
  }

  if (error && !session) {
    return (
      <div className="candidate-ai-page candidate-screening-page">
        <section className="candidate-ai-card">
          <h1>AI screening unavailable</h1>
          <p>{error}</p>
        </section>
      </div>
    );
  }

  if (result || session?.assessment?.completed) {
    return (
      <div className="candidate-ai-page candidate-screening-page">
        <section className="candidate-ai-card candidate-ai-complete">
          <CheckCircle2 size={34} />
          <span>ACME Global Hub AI screening</span>
          <h1>Screening submitted</h1>
          <p>{result?.message || "Your screening test has already been submitted to ACME Global Hub for human review."}</p>
          {result?.assessment?.score && <strong>{result.assessment.score}% preliminary screening score</strong>}
          {result?.assessment?.recommendation && <p>{result.assessment.recommendation}</p>}
          {result?.assessment?.summary && <p>{result.assessment.summary}</p>}
          {result?.assessment && (
            <div className="candidate-ai-meta">
              <div><span>Evaluator</span><strong>{result.assessment.ai_used ? "AI system" : "Local fallback"}</strong></div>
              <div><span>Model</span><strong>{result.assessment.model || result.assessment.provider || "Rubric"}</strong></div>
              <div><span>Questions scored</span><strong>{result.assessment.evaluated_answers?.length || 0}</strong></div>
            </div>
          )}
          <p>No automatic decision is made by the AI system.</p>
        </section>
      </div>
    );
  }

  return (
    <div className="candidate-ai-page candidate-screening-page">
      <main className="candidate-ai-shell candidate-screening-shell">
        <section className="candidate-ai-card candidate-screening-hero">
          <div className="candidate-screening-title">
            <span>ACME Global Hub AI screening</span>
            <h1>{session.requisition.title}</h1>
            <p>{session.requisition.req_code} - {session.candidate.name}</p>
          </div>
          <div className="candidate-screening-meta">
            <div><span>Assessment</span><strong>{session.assessment.type.replaceAll("_", " ")}</strong></div>
            <div><span>Duration</span><strong>{session.assessment.duration_minutes} min</strong></div>
            <div><span>Questions</span><strong>{session.questions.length}</strong></div>
          </div>
        </section>

        <form className="candidate-ai-card candidate-screening-sheet" onSubmit={submitScreening}>
          <div className="candidate-screening-sheet-head">
            <div>
              <span>Test sheet</span>
              <h2>Answer every question with role-specific evidence</h2>
            </div>
            <ClipboardList size={24} />
          </div>

          <div className="candidate-screening-disclosure">
            <ShieldCheck size={22} />
            <div>
              <strong>Fairness and review disclosure</strong>
              <p>This screening supports recruiter review only. ACME Global Hub does not use it for automatic rejection, and protected attributes must not be included in your answers.</p>
            </div>
          </div>
          <label className="candidate-screening-consent">
            <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
            I understand this AI screening test will be reviewed by ACME Global Hub staff before any decision.
          </label>

          <div className="candidate-screening-question-list">
            {session.questions.map((question, index) => (
              <label className="candidate-screening-question" key={question.id}>
                <span className="candidate-screening-question-number">{index + 1}</span>
                <span className="candidate-screening-question-body">
                  <strong>{question.prompt}</strong>
                  {question.helper && <small>{question.helper}</small>}
                  {question.type === "multiple_choice" ? (
                    <select value={answers[question.id] || ""} onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })} required={question.required}>
                      <option value="">Choose an answer</option>
                      {(question.options || []).map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  ) : (
                    <textarea
                      value={answers[question.id] || ""}
                      onChange={(event) => setAnswers({ ...answers, [question.id]: event.target.value })}
                      rows={5}
                      maxLength={4000}
                      required={question.required}
                      placeholder="Write a clear answer with examples, tools used, decisions taken, and measurable outcomes."
                    />
                  )}
                </span>
              </label>
            ))}
          </div>

          {error && <div className="error-banner">{error}</div>}
          <div className="candidate-screening-submit-bar">
            <span>{accepted ? "Ready for submission once all required answers are complete." : "Accept the review disclosure before submitting."}</span>
            <button className="primary-button" type="submit" disabled={!accepted || submitting}>
              {submitting ? <Loader2 className="spin" size={16} /> : null}
              Submit screening test
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
