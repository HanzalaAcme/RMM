import { X } from "lucide-react";
import { useEffect, useState } from "react";

function localDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function defaultDateTime(value, hour = "10:00") {
  if (!value) return "";
  return `${value}T${hour}`;
}

export default function CalendarEventDialog({ open, event = null, users = [], requisitions = [], defaultDate = "", onClose, onSubmit }) {
  const [form, setForm] = useState({
    title: "",
    description: "",
    event_type: "General recruitment event",
    start_at: "",
    end_at: "",
    all_day: false,
    assigned_user_id: "",
    related_entity_type: "requisition",
    related_entity_id: "",
    status: "Scheduled",
    location: "",
    meeting_url: ""
  });
  useEffect(() => {
    if (!open) return;
    setForm({
      title: event?.title || "",
      description: event?.description || "",
      event_type: event?.event_type || "General recruitment event",
      start_at: localDateTime(event?.start_at) || defaultDateTime(defaultDate),
      end_at: localDateTime(event?.end_at) || defaultDateTime(defaultDate, "10:30"),
      all_day: Boolean(event?.all_day),
      assigned_user_id: event?.assigned_user_id || "",
      related_entity_type: event?.related_entity_type || "requisition",
      related_entity_id: event?.related_entity_type === "requisition" ? event?.related_entity_id || "" : "",
      status: event?.status || "Scheduled",
      location: event?.location || "",
      meeting_url: event?.meeting_url || ""
    });
  }, [defaultDate, open, event]);
  if (!open) return null;
  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }
  async function submit(nextEvent) {
    nextEvent.preventDefault();
    await onSubmit({
      ...form,
      assigned_user_id: form.assigned_user_id ? Number(form.assigned_user_id) : null,
      related_entity_id: form.related_entity_id ? Number(form.related_entity_id) : null,
      start_at: new Date(form.start_at).toISOString(),
      end_at: form.end_at ? new Date(form.end_at).toISOString() : null
    });
  }
  return (
    <div className="modal-backdrop">
      <form className="modal planner-dialog" onSubmit={submit}>
        <div className="modal-heading">
          <div><span>Planning module</span><h2>{event ? "Edit event" : "Create calendar event"}</h2></div>
          <button type="button" onClick={onClose} aria-label="Close event form"><X size={18} /></button>
        </div>
        <div className="form-grid">
          <label>Title<input required value={form.title} onChange={(input) => update("title", input.target.value)} /></label>
          <label>Event type<select value={form.event_type} onChange={(input) => update("event_type", input.target.value)}>
            <option>Interview</option>
            <option>Recruiter task</option>
            <option>Approval deadline</option>
            <option>Offer expiry</option>
            <option>Candidate follow-up</option>
            <option>Requisition target date</option>
            <option>Preboarding milestone</option>
            <option>Agency SLA deadline</option>
            <option>Assessment deadline</option>
            <option>Background-check follow-up</option>
            <option>General recruitment event</option>
          </select></label>
          <label>Start<input required type="datetime-local" value={form.start_at} onChange={(input) => update("start_at", input.target.value)} /></label>
          <label>End<input type="datetime-local" value={form.end_at} onChange={(input) => update("end_at", input.target.value)} /></label>
          <label>Owner<select value={form.assigned_user_id} onChange={(input) => update("assigned_user_id", input.target.value)}><option value="">Unassigned</option>{users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}</select></label>
          <label>Related requisition<select value={form.related_entity_id} onChange={(input) => update("related_entity_id", input.target.value)}><option value="">None</option>{requisitions.map((req) => <option key={req.id} value={req.id}>{req.req_code} - {req.title}</option>)}</select></label>
          <label>Status<input value={form.status} onChange={(input) => update("status", input.target.value)} /></label>
          <label>Location<input value={form.location} onChange={(input) => update("location", input.target.value)} /></label>
          <label className="span-2">Description<textarea value={form.description} onChange={(input) => update("description", input.target.value)} /></label>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit">{event ? "Save event" : "Create event"}</button>
        </div>
      </form>
    </div>
  );
}
