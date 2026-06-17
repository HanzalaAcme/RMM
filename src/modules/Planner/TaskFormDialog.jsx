import { X } from "lucide-react";
import { useEffect, useState } from "react";

function localDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function defaultDateTime(value, hour = "09:00") {
  if (!value) return "";
  return `${value}T${hour}`;
}

export default function TaskFormDialog({ open, task = null, users = [], requisitions = [], defaultDate = "", onClose, onSubmit }) {
  const [form, setForm] = useState({
    title: "",
    description: "",
    task_type: "Candidate follow-up",
    priority: "Normal",
    assigned_user_id: "",
    due_at: "",
    related_entity_type: "requisition",
    related_entity_id: ""
  });
  useEffect(() => {
    if (!open) return;
    setForm({
      title: task?.title || "",
      description: task?.description || "",
      task_type: task?.task_type || "Candidate follow-up",
      priority: task?.priority === "Medium" ? "Normal" : task?.priority || "Normal",
      assigned_user_id: task?.assigned_user_id || "",
      due_at: localDateTime(task?.due_at) || defaultDateTime(defaultDate),
      related_entity_type: task?.related_entity_type || "requisition",
      related_entity_id: task?.related_entity_type === "requisition" ? task?.related_entity_id || "" : ""
    });
  }, [defaultDate, open, task]);
  if (!open) return null;
  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }
  async function submit(event) {
    event.preventDefault();
    await onSubmit({
      ...form,
      assigned_user_id: form.assigned_user_id ? Number(form.assigned_user_id) : null,
      related_entity_id: form.related_entity_id ? Number(form.related_entity_id) : null,
      due_at: form.due_at ? new Date(form.due_at).toISOString() : null
    });
    setForm((current) => ({ ...current, title: "", description: "" }));
  }
  return (
    <div className="modal-backdrop">
      <form className="modal planner-dialog" onSubmit={submit}>
        <div className="modal-heading">
          <div><span>Planning module</span><h2>{task ? "Edit task" : "Create task"}</h2></div>
          <button type="button" onClick={onClose} aria-label="Close task form"><X size={18} /></button>
        </div>
        <div className="form-grid">
          <label>Title<input required value={form.title} onChange={(event) => update("title", event.target.value)} /></label>
          <label>Type<input value={form.task_type} onChange={(event) => update("task_type", event.target.value)} /></label>
          <label>Priority<select value={form.priority} onChange={(event) => update("priority", event.target.value)}><option>Critical</option><option>High</option><option>Normal</option><option>Low</option></select></label>
          <label>Owner<select value={form.assigned_user_id} onChange={(event) => update("assigned_user_id", event.target.value)}><option value="">Unassigned</option>{users.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}</select></label>
          <label>Due date<input type="datetime-local" value={form.due_at} onChange={(event) => update("due_at", event.target.value)} /></label>
          <label>Related requisition<select value={form.related_entity_id} onChange={(event) => update("related_entity_id", event.target.value)}><option value="">None</option>{requisitions.map((req) => <option key={req.id} value={req.id}>{req.req_code} - {req.title}</option>)}</select></label>
          <label className="span-2">Description<textarea value={form.description} onChange={(event) => update("description", event.target.value)} /></label>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit">{task ? "Save task" : "Create task"}</button>
        </div>
      </form>
    </div>
  );
}
