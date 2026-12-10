import { CalendarDays, ExternalLink } from "lucide-react";
import StatusPill from "../../components/Common/StatusPill.jsx";

function formatDateTime(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function sourceLabel(sourceType) {
  if (sourceType === "task") return "Planner task bookmark";
  if (sourceType === "interview") return "Interview bookmark";
  if (sourceType === "requisition_target") return "Requisition target bookmark";
  if (sourceType === "offer_expiry") return "Offer expiry bookmark";
  if (sourceType === "preboarding") return "Pre-boarding bookmark";
  if (sourceType === "meeting") return "Meeting bookmark";
  if (sourceType === "agency_sla") return "Agency SLA bookmark";
  if (sourceType === "service_assignment") return "Service assignment bookmark";
  if (sourceType === "manual") return "Manual planner event";
  return sourceType || "Workflow bookmark";
}

export default function CalendarEventDrawer({ event, onEdit, onNavigate }) {
  if (!event) {
    return (
      <aside className="panel planner-detail-panel planner-selection-empty">
        <span className="planner-selection-icon" aria-hidden="true"><CalendarDays size={25} /></span>
        <div className="planner-selection-copy">
          <span>Selected calendar event</span>
          <h2>No event selected</h2>
          <p className="muted-copy">Select an event to see source, timing, owner, and related recruitment record.</p>
        </div>
      </aside>
    );
  }
  return (
    <aside className="panel planner-detail-panel">
      <div className="detail-title">
        <div>
          <span>Selected calendar event</span>
          <h2>{event.title}</h2>
          <p>{event.description || event.location || "Planner event"}</p>
        </div>
        <StatusPill value={event.status} />
      </div>
      <div className="detail-grid candidate-detail-grid">
        <div><span>Type</span><strong>{event.event_type}</strong></div>
        <div><span>Source</span><strong>{sourceLabel(event.source_type)}</strong></div>
        <div><span>Starts</span><strong>{formatDateTime(event.start_at)}</strong></div>
        <div><span>Ends</span><strong>{formatDateTime(event.end_at)}</strong></div>
      </div>
      <section className="mini-section">
        <div className="mini-heading"><h3>Event context</h3><span>{event.timezone}</span></div>
        <p className="muted-copy">{event.location || "No location set."}</p>
        {event.source_type !== "manual" && (
          <p className="muted-copy">This event is synced into the planning calendar from its source record, so changes in the original workflow are reflected here as a bookmark.</p>
        )}
        {event.meeting_url && <a className="small-action ghost-action inline-link" href={event.meeting_url} target="_blank" rel="noreferrer">Open meeting</a>}
      </section>
      <div className="segment-actions">
        {event.source_type === "manual" && <button className="small-action ghost-action" type="button" onClick={() => onEdit(event)}>Edit</button>}
        {event.route && <button className="small-action" type="button" onClick={() => onNavigate(event.route)}><ExternalLink size={15} /> Open related record</button>}
      </div>
    </aside>
  );
}
