import { CalendarPlus, CheckCircle2, XCircle } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function formatTime(value) {
  if (!value) return "--:--";
  return new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export default function MeetingsPanel({ meetings = [], selectedMeeting, onSelect, onCreate, onCancel, onComplete }) {
  const upcoming = meetings.slice().sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
  const handleRowKeyDown = (event, meeting) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(meeting);
    }
  };

  return (
    <section className="panel planner-card planner-meetings">
      <div className="panel-heading">
        <div>
          <span>Today's meetings</span>
          <h2>Meeting planner</h2>
        </div>
        <button className="small-action" type="button" onClick={onCreate}><CalendarPlus size={15} /> Schedule</button>
      </div>
      {upcoming.length === 0 ? (
        <EmptyModule icon={CalendarPlus} title="No planner meetings" copy="Schedule recruiter, panel, offer, or onboarding meetings from this workspace." />
      ) : (
        <div className="planner-scroll-list planner-meeting-stack">
          {upcoming.map((meeting) => (
            <div
              className={cx("planner-meeting-row", "planner-meeting-card", selectedMeeting?.id === meeting.id && "selected")}
              key={meeting.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(meeting)}
              onKeyDown={(event) => handleRowKeyDown(event, meeting)}
            >
              <span className="planner-meeting-time">
                <strong>{formatTime(meeting.start_at)}</strong>
                <small>{new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(meeting.start_at))}</small>
              </span>
              <span className="planner-meeting-content">
                <span className="planner-row-main">
                  <strong>{meeting.title}</strong>
                  <small>{meeting.candidate_name || meeting.req_code || meeting.meeting_type}</small>
                </span>
                <span className="planner-meeting-subline">
                  <StatusPill value={meeting.status} />
                  <StatusPill value={meeting.meeting_type} />
                </span>
              </span>
              <span className="planner-row-actions">
                <button className="icon-mini" type="button" aria-label={`Complete ${meeting.title}`} onClick={(event) => { event.stopPropagation(); onComplete(meeting); }}><CheckCircle2 size={15} /></button>
                <button className="icon-mini danger" type="button" aria-label={`Cancel ${meeting.title}`} onClick={(event) => { event.stopPropagation(); onCancel(meeting); }}><XCircle size={15} /></button>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
