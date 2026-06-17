import { X } from "lucide-react";
import { useEffect, useState } from "react";

function localDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export default function MeetingSchedulerDialog({ open, meeting = null, users = [], candidates = [], requisitions = [], recommended = [], onClose, onSubmit }) {
  const firstRecommendation = recommended[0] || {};
  const [form, setForm] = useState({
    title: firstRecommendation.candidate_name ? `Interview planning: ${firstRecommendation.candidate_name}` : "Recruitment planning meeting",
    meeting_type: "Interview planning",
    start_at: "",
    duration_minutes: 45,
    organizer_user_id: "",
    candidate_id: firstRecommendation.candidate_id || "",
    requisition_id: firstRecommendation.requisition_id || "",
    application_id: firstRecommendation.application_id || "",
    location: "Teams",
    agenda: firstRecommendation.candidate_name ? `Review ${firstRecommendation.candidate_name} for ${firstRecommendation.req_code}.` : ""
  });
  useEffect(() => {
    if (!open) return;
    const seed = firstRecommendation || {};
    setForm({
      title: meeting?.title || (seed.candidate_name ? `Interview planning: ${seed.candidate_name}` : "Recruitment planning meeting"),
      meeting_type: meeting?.meeting_type || "Interview planning",
      start_at: localDateTime(meeting?.start_at),
      duration_minutes: meeting?.start_at && meeting?.end_at ? Math.max(15, Math.round((new Date(meeting.end_at) - new Date(meeting.start_at)) / 60000)) : 45,
      organizer_user_id: meeting?.organizer_user_id || "",
      candidate_id: meeting?.candidate_id || seed.candidate_id || "",
      requisition_id: meeting?.requisition_id || seed.requisition_id || "",
      application_id: meeting?.application_id || seed.application_id || "",
      location: meeting?.location || "Teams",
      agenda: meeting?.agenda || (seed.candidate_name ? `Review ${seed.candidate_name} for ${seed.req_code}.` : "")
    });
  }, [open, meeting, firstRecommendation?.application_id]);
  if (!open) return null;
  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }
  async function submit(event) {
    event.preventDefault();
    await onSubmit({
      ...form,
      start_at: new Date(form.start_at).toISOString(),
      duration_minutes: Number(form.duration_minutes),
      organizer_user_id: form.organizer_user_id ? Number(form.organizer_user_id) : null,
      candidate_id: form.candidate_id ? Number(form.candidate_id) : null,
      requisition_id: form.requisition_id ? Number(form.requisition_id) : null,
      application_id: form.application_id ? Number(form.application_id) : null
    });
  }
  return (
    <div className="modal-backdrop">
      <form className="modal planner-dialog" onSubmit={submit}>
        <div className="modal-heading">
          <div><span>Planning module</span><h2>{meeting ? "Reschedule meeting" : "Schedule meeting"}</h2></div>
          <button type="button" onClick={onClose} aria-label="Close meeting form"><X size={18} /></button>
        </div>
        <div className="form-grid">
          <label>Title<input required value={form.title} onChange={(event) => update("title", event.target.value)} /></label>
          <label>Type<input value={form.meeting_type} onChange={(event) => update("meeting_type", event.target.value)} /></label>
          <label>Start<input required type="datetime-local" value={form.start_at} onChange={(event) => update("start_at", event.target.value)} /></label>
          <label>Duration<input type="number" min="15" max="240" value={form.duration_minutes} onChange={(event) => update("duration_minutes", event.target.value)} /></label>
          <label>Organizer<select value={form.organizer_user_id} onChange={(event) => update("organizer_user_id", event.target.value)}><option value="">Current user</option>{users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}</select></label>
          <label>Candidate<select value={form.candidate_id} onChange={(event) => update("candidate_id", event.target.value)}><option value="">None</option>{candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.full_name}</option>)}</select></label>
          <label>Requisition<select value={form.requisition_id} onChange={(event) => update("requisition_id", event.target.value)}><option value="">None</option>{requisitions.map((req) => <option key={req.id} value={req.id}>{req.req_code} - {req.title}</option>)}</select></label>
          <label>Location<input value={form.location} onChange={(event) => update("location", event.target.value)} /></label>
          <label className="span-2">Agenda<textarea value={form.agenda} onChange={(event) => update("agenda", event.target.value)} /></label>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit">{meeting ? "Save schedule" : "Schedule meeting"}</button>
        </div>
      </form>
    </div>
  );
}
