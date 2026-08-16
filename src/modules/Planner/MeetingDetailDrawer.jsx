import { CalendarClock, ExternalLink } from "lucide-react";
import StatusPill from "../../components/Common/StatusPill.jsx";

function formatDateTime(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export default function MeetingDetailDrawer({ meeting, onReschedule, onNavigate }) {
  if (!meeting) {
    return (
      <aside className="panel planner-detail-panel planner-selection-empty">
        <span className="planner-selection-icon" aria-hidden="true"><CalendarClock size={25} /></span>
        <div className="planner-selection-copy">
          <span>Selected meeting</span>
          <h2>No meeting selected</h2>
          <p className="muted-copy">Choose a meeting to review participants, candidate context, and provider status.</p>
        </div>
      </aside>
    );
  }
  return (
    <aside className="panel planner-detail-panel">
      <div className="detail-title">
        <div>
          <span>Selected meeting</span>
          <h2>{meeting.title}</h2>
          <p>{meeting.candidate_name || meeting.req_code || meeting.meeting_type}</p>
        </div>
        <StatusPill value={meeting.status} />
      </div>
      <div className="detail-grid candidate-detail-grid">
        <div><span>Starts</span><strong>{formatDateTime(meeting.start_at)}</strong></div>
        <div><span>Ends</span><strong>{formatDateTime(meeting.end_at)}</strong></div>
        <div><span>Organizer</span><strong>{meeting.organizer_name || "Not set"}</strong></div>
        <div><span>Provider</span><strong>{meeting.provider_mode}</strong></div>
      </div>
      <section className="mini-section">
        <div className="mini-heading"><h3>Participants</h3><span>{meeting.participants?.length || 0}</span></div>
        <div className="planner-participant-list">
          {(meeting.participants || []).map((participant) => (
            <div key={participant.id}>
              <strong>{participant.participant_name}</strong>
              <span>{participant.role} - {participant.status}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="mini-section">
        <div className="mini-heading"><h3>Agenda</h3><span>{meeting.timezone}</span></div>
        <p className="muted-copy">{meeting.agenda || "No agenda added."}</p>
      </section>
      <div className="segment-actions">
        <button className="small-action ghost-action" type="button" onClick={() => onReschedule(meeting)}>Reschedule</button>
        {meeting.meeting_url && <a className="small-action ghost-action inline-link" href={meeting.meeting_url} target="_blank" rel="noreferrer">Open meeting</a>}
        {meeting.route && <button className="small-action" type="button" onClick={() => onNavigate(meeting.route)}><ExternalLink size={15} /> Open record</button>}
      </div>
    </aside>
  );
}
