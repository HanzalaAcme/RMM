import { History } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export default function HiringActivityTimeline({ items = [], onNavigate }) {
  return (
    <section className="panel planner-card planner-timeline">
      <div className="panel-heading">
        <div>
          <span>Task timeline</span>
          <h2>Planning activity</h2>
        </div>
        <StatusPill value={`${items.length} events`} />
      </div>
      {items.length === 0 ? (
        <EmptyModule icon={History} title="No hiring activity" copy="Timeline events appear from requisitions, applications, interviews, offers, tasks, and meetings." />
      ) : (
        <div className="planner-scroll-list">
          {items.map((item) => (
            <button className="planner-timeline-row" type="button" key={item.id} onClick={() => item.route && onNavigate(item.route)}>
              <span className="timeline-dot" />
              <span className="planner-row-main">
                <strong>{item.label}</strong>
                <small>{formatDate(item.occurred_at)} - {item.description || item.actor || item.entity_type}</small>
              </span>
              <StatusPill value={item.status} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
