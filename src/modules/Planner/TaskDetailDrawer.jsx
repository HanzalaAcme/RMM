import { CheckCircle2, ClipboardList, ExternalLink, RotateCcw } from "lucide-react";
import StatusPill from "../../components/Common/StatusPill.jsx";

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export default function TaskDetailDrawer({ task, onComplete, onReopen, onEdit, onDelete, onNavigate }) {
  if (!task) {
    return (
      <aside className="panel planner-detail-panel planner-selection-empty">
        <span className="planner-selection-icon" aria-hidden="true"><ClipboardList size={25} /></span>
        <div className="planner-selection-copy">
          <span>Selected task</span>
          <h2>No task selected</h2>
          <p className="muted-copy">Choose a task to view ownership, due date, related record, and action history.</p>
        </div>
      </aside>
    );
  }
  const done = ["Completed", "Done"].includes(task.status);
  return (
    <aside className="panel planner-detail-panel">
      <div className="detail-title">
        <div>
          <span>Selected task</span>
          <h2>{task.title}</h2>
          <p>{task.description || "No description added."}</p>
        </div>
        <StatusPill value={task.status} />
      </div>
      <div className="detail-grid candidate-detail-grid">
        <div><span>Priority</span><strong>{task.priority}</strong></div>
        <div><span>Type</span><strong>{task.task_type}</strong></div>
        <div><span>Owner</span><strong>{task.assigned_to || "Unassigned"}</strong></div>
        <div><span>Due</span><strong>{formatDate(task.due_at)}</strong></div>
      </div>
      <section className="mini-section">
        <div className="mini-heading"><h3>Related record</h3><span>{task.related_entity_type || "None"}</span></div>
        <p className="muted-copy">{task.related_entity_id ? `${task.related_entity_type} #${task.related_entity_id}` : "This task is not linked to a record."}</p>
      </section>
      <div className="segment-actions">
        <button className="small-action ghost-action" type="button" onClick={() => onEdit(task)}>Edit</button>
        {done ? (
          <button className="small-action" type="button" onClick={() => onReopen(task)}><RotateCcw size={15} /> Reopen</button>
        ) : (
          <button className="small-action" type="button" onClick={() => onComplete(task)}><CheckCircle2 size={15} /> Mark completed</button>
        )}
        <button className="small-action ghost-action" type="button" onClick={() => onDelete(task)}>Cancel task</button>
        {task.route && <button className="small-action ghost-action" type="button" onClick={() => onNavigate(task.route)}><ExternalLink size={15} /> Open record</button>}
      </div>
    </aside>
  );
}
