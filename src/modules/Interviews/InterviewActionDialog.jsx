import { useEffect, useRef, useState } from "react";
import { api } from "../../services/api.js";

const titles = {
  schedule: "Schedule Interview",
  reschedule: "Reschedule interview",
  feedback: "Submit feedback",
  cancel: "Cancel interview"
};

function localDateTime(date) {
  if (!Number.isFinite(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export default function InterviewActionDialog({ kind, interview, onClose, onSubmit }) {
  const dialog = useRef(null);
  const rescheduling = kind === "reschedule";
  const scheduling = kind === "schedule" || rescheduling;
  const start = interview?.scheduled_start ? new Date(interview.scheduled_start) : new Date(Date.now() + 86_400_000);
  const duration = interview ? Math.round((Date.parse(interview.scheduled_end) - start.getTime()) / 60_000) : 60;
  const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [form, setForm] = useState(() => ({
    application_id: interview?.application_id || "",
    type: interview?.type || "Panel Interview",
    scheduled_start: localDateTime(start),
    duration_minutes: duration >= 15 && duration <= 240 ? duration : 60,
    mode: interview?.mode || "Teams",
    panelist_user_id: "",
    score: "",
    feedback_comments: ""
  }));
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (kind !== "schedule") return;
    const controller = new AbortController();
    setLoadError("");
    api("/api/interview-scheduling-options", { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setLoadError(failure.message || "Could not load applications."); });
    return () => controller.abort();
  }, [kind, attempt]);

  function set(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (scheduling) {
        const time = new Date(form.scheduled_start);
        if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) {
          throw new Error("Choose a future interview start time.");
        }
        if (form.type.trim().length < 3) throw new Error("Enter an interview round with at least three characters.");
        await onSubmit({
          application_id: Number(form.application_id),
          type: form.type.trim(),
          scheduled_start: time.toISOString(),
          duration_minutes: Number(form.duration_minutes),
          mode: form.mode,
          timezone: rescheduling ? interview.timezone || localTimezone : localTimezone,
          panelist_user_ids: form.panelist_user_id ? [Number(form.panelist_user_id)] : []
        });
      } else if (kind === "feedback") {
        if (!form.feedback_comments.trim()) throw new Error("Enter feedback notes before submitting.");
        await onSubmit({ score: Number(form.score), feedback_comments: form.feedback_comments.trim() });
      } else {
        await onSubmit({ outcome: "Cancelled" });
      }
    } catch (failure) {
      setError(failure.message || "The interview could not be updated. Try again.");
      setBusy(false);
    }
  }

  const modes = [...new Set(["Teams", "Office", "Phone", form.mode])];
  return (
    <dialog ref={dialog} className="interview-action-dialog" aria-labelledby="interview-action-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <form onSubmit={submit}>
        <header>
          <h2 id="interview-action-title">{titles[kind]}</h2>
          {interview && <p>{interview.candidate_name} · {interview.req_code}</p>}
        </header>
        {error && <p className="form-error-summary" role="alert">{error}</p>}
        {loadError && <div className="form-error-summary" role="alert">{loadError} <button type="button" className="record-link" onClick={() => setAttempt(attempt + 1)}>Retry</button></div>}
        {kind === "schedule" && !options && !loadError && <p role="status">Loading candidate applications…</p>}
        {kind === "schedule" && options?.applications.length === 0 && <p>No active candidate applications are available in your queue.</p>}
        {scheduling && (rescheduling || options?.applications.length > 0) && (
          <div className="form-grid">
            {!rescheduling && (
              <>
                <label className="wide">Candidate application
                  <select required value={form.application_id} onChange={(event) => set("application_id", event.target.value)}>
                    <option value="">Select a candidate and requisition</option>
                    {options.applications.map((application) => <option key={application.id} value={application.id}>{application.candidate_name} · {application.req_code} · {application.requisition_title}</option>)}
                  </select>
                </label>
                <label className="wide">Interviewer
                  <select value={form.panelist_user_id} onChange={(event) => set("panelist_user_id", event.target.value)}>
                    <option value="">Unassigned</option>
                    {options.interviewers.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
                  </select>
                </label>
              </>
            )}
            <label>Interview round<input required minLength={3} value={form.type} onChange={(event) => set("type", event.target.value)} /></label>
            <label>Interview mode<select value={form.mode} onChange={(event) => set("mode", event.target.value)}>{modes.map((mode) => <option key={mode}>{mode}</option>)}</select></label>
            <label>Date and time ({localTimezone})<input required type="datetime-local" value={form.scheduled_start} onChange={(event) => set("scheduled_start", event.target.value)} /></label>
            <label>Duration (minutes)<input required type="number" min="15" max="240" value={form.duration_minutes} onChange={(event) => set("duration_minutes", event.target.value)} /></label>
          </div>
        )}
        {kind === "feedback" && (
          <div className="form-grid">
            <label>Overall score (0–100)<input required type="number" min="0" max="100" value={form.score} onChange={(event) => set("score", event.target.value)} /></label>
            <label className="wide">Feedback notes<textarea required maxLength={2000} rows={4} value={form.feedback_comments} onChange={(event) => set("feedback_comments", event.target.value)} /></label>
          </div>
        )}
        {kind === "cancel" && <p>The interview will be marked as cancelled. The candidate’s application will stay in its current stage.</p>}
        <footer>
          <button type="button" className="secondary-button" onClick={onClose} disabled={busy}>{kind === "cancel" ? "Keep interview" : "Close"}</button>
          <button type="submit" className="primary-button" disabled={busy || (kind === "schedule" && !options?.applications.length)}>
            {busy ? "Saving…" : titles[kind]}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
